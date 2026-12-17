import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertPrediction, insertSection, insertStudent, insertTerm } from '../helpers/adviser.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';
import { createTestApp, insertUser, loggedInClient, newClient } from '../helpers/app.js';

describe.skipIf(!hasTestDb)('adviser: follow-up log', () => {
  let pool;
  let app;
  let adviser;
  let client;
  let termId;
  let sectionId;
  let student;

  const url = (id = student.id) => `/api/adviser/students/${id}/followups`;
  const add = (body, id) => client.post(url(id), body);
  const list = async () => (await client.get(url())).body.followups;
  const saved = async () => (await pool.query('SELECT * FROM interventions ORDER BY id')).rows;

  beforeAll(async () => {
    pool = await createTestPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await resetData(pool);
    app = createTestApp(pool, { loginRateLimit: { limit: 1000 } });
    adviser = await insertUser(pool, { role: 'adviser' });
    client = await loggedInClient(app, adviser);
    termId = await insertTerm(pool);
    sectionId = await insertSection(pool, { code: 'BSIT-3A', adviserId: adviser.id, termId });
    student = await insertStudent(pool, { sectionId, termId });
  });

  it('saves a note with its status and date, linked to the latest result', async () => {
    await insertPrediction(pool, student, {
      riskLevel: 'Average',
      createdAt: '2026-12-01T00:00:00Z',
    });
    await insertPrediction(pool, student, { riskLevel: 'At-Risk' });
    const newest = (await pool.query('SELECT max(id) AS id FROM predictions')).rows[0].id;

    const res = await add({
      notes: '  Talked about absences.  ',
      status: 'in progress',
      followUpDate: '2026-12-20',
    });

    expect(res.status).toBe(201);
    expect(res.body.followup).toMatchObject({
      notes: 'Talked about absences.',
      status: 'in progress',
      type: 'follow-up',
      followUpDate: '2026-12-20',
      author: 'Test User',
    });
    const [row] = await saved();
    expect(row).toMatchObject({
      student_id: student.id,
      adviser_id: adviser.id,
      prediction_id: newest,
      type: 'follow-up',
    });
  });

  it('defaults to open with no date, even for a student with no score', async () => {
    const res = await add({ notes: 'Called the student.', followUpDate: '' });
    expect(res.status).toBe(201);
    expect(res.body.followup).toMatchObject({ status: 'open', followUpDate: null });
    expect((await saved())[0].prediction_id).toBeNull();
  });

  it('keeps another type when one is sent', async () => {
    const res = await add({ notes: 'Set up tutoring.', type: 'tutoring' });
    expect(res.body.followup.type).toBe('tutoring');
  });

  it('lists the newest note first', async () => {
    await add({ notes: 'First.' });
    await add({ notes: 'Second.' });
    expect((await list()).map((f) => f.notes)).toEqual(['Second.', 'First.']);
  });

  it('changes the status later', async () => {
    const { id } = (await add({ notes: 'Meet on Friday.' })).body.followup;
    const res = await client.patch(`${url()}/${id}`, { status: 'done' });
    expect(res.status).toBe(200);
    expect(res.body.followup.status).toBe('done');
    const [row] = await saved();
    expect(row.status).toBe('done');
    expect(row.updated_at.getTime()).toBeGreaterThan(row.created_at.getTime());
  });

  it.each([
    [{ notes: '   ' }, 'notes'],
    [{ notes: 'x'.repeat(2001) }, 'notes'],
    [{ notes: 'bad\u0000byte' }, 'notes'],
    [{ notes: 'Ok.', status: 'closed' }, 'status'],
    [{ notes: 'Ok.', followUpDate: '2026-02-30' }, 'followUpDate'],
    [{ notes: 'Ok.', followUpDate: '0000-01-01' }, 'followUpDate'],
    [{ notes: 'Ok.', followUpDate: 'tomorrow' }, 'followUpDate'],
    [{ notes: 'Ok.', type: 'party' }, 'type'],
  ])('refuses %j and saves nothing', async (body, field) => {
    const res = await add(body);
    expect(res.status).toBe(400);
    expect(res.body.error.fields).toHaveProperty(field);
    expect(await saved()).toEqual([]);
  });

  it("answers 404 for another adviser's student", async () => {
    const other = await insertUser(pool, { role: 'adviser' });
    const theirs = await insertSection(pool, { code: 'BSCS-2A', adviserId: other.id, termId });
    const hidden = await insertStudent(pool, { sectionId: theirs, termId });

    expect((await client.get(url(hidden.id))).status).toBe(404);
    expect((await add({ notes: 'Hello.' }, hidden.id)).status).toBe(404);
    expect((await client.patch(`${url(hidden.id)}/1`, { status: 'done' })).status).toBe(404);
    expect(await saved()).toEqual([]);
  });

  it("will not change another student's note through this student's address", async () => {
    const second = await insertStudent(pool, { sectionId, termId });
    const { id } = (await add({ notes: 'About the second.' }, second.id)).body.followup;
    expect((await client.patch(`${url()}/${id}`, { status: 'done' })).status).toBe(404);
    expect((await client.patch(`${url()}/abc`, { status: 'done' })).status).toBe(404);
    expect((await saved())[0].status).toBe('open');
  });

  it("does not show another adviser's notes when a removed student is taken on by someone else", async () => {
    await add({ notes: 'First adviser note.' });
    const second = await insertUser(pool, { role: 'adviser' });
    const secondSection = await insertSection(pool, {
      code: 'BSIT-3B',
      adviserId: second.id,
      termId,
    });
    await pool.query('UPDATE students SET section_id = $1 WHERE id = $2', [
      secondSection,
      student.id,
    ]);
    const other = await loggedInClient(app, second);

    expect((await other.get(url())).body.followups).toEqual([]);
    await other.post(url(), { notes: 'Second adviser note.' });
    const seen = (await other.get(url())).body.followups.map((f) => f.notes);
    expect(seen).toEqual(['Second adviser note.']);
    // Both notes are still saved; each adviser only reads their own.
    expect((await saved()).map((r) => r.notes)).toEqual([
      'First adviser note.',
      'Second adviser note.',
    ]);
  });

  it("will not change another adviser's note", async () => {
    const { id } = (await add({ notes: 'Mine.' })).body.followup;
    const second = await insertUser(pool, { role: 'adviser' });
    const secondSection = await insertSection(pool, {
      code: 'BSIT-3B',
      adviserId: second.id,
      termId,
    });
    await pool.query('UPDATE students SET section_id = $1 WHERE id = $2', [
      secondSection,
      student.id,
    ]);
    const other = await loggedInClient(app, second);

    expect((await other.patch(`${url()}/${id}`, { status: 'done' })).status).toBe(404);
    expect((await saved())[0].status).toBe('open');
  });

  it('logs who added a note without copying the note into the log', async () => {
    await add({ notes: 'Private words.' });
    const { rows } = await pool.query(`SELECT * FROM audit_logs WHERE action = 'followup_add'`);
    expect(rows).toHaveLength(1);
    expect(rows[0].user_id).toBe(adviser.id);
    expect(JSON.stringify(rows[0].details)).not.toContain('Private words');
  });

  it('answers 401 to a visitor and 403 to an admin', async () => {
    const visitor = await newClient(app);
    expect((await visitor.get(url())).status).toBe(401);
    const admin = await loggedInClient(app, await insertUser(pool, { role: 'admin' }));
    expect((await admin.get(url())).status).toBe(403);
    expect((await admin.post(url(), { notes: 'No.' })).status).toBe(403);
  });
});
