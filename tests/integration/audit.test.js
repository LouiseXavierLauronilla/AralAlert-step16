import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAuditService } from '../../src/services/audit.js';
import { createTestPool, hasTestDb, resetData } from '../helpers/db.js';

describe.skipIf(!hasTestDb)('audit log helper', () => {
  let pool;
  let audit;

  beforeAll(async () => {
    pool = await createTestPool();
    audit = createAuditService(pool);
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await resetData(pool);
  });

  it('saves who did what, to what, with details and the address it came from', async () => {
    const { rows: users } = await pool.query(
      `INSERT INTO users (email, password_hash, full_name, role) VALUES ('a@b.c', 'x', 'A', 'admin') RETURNING id`,
    );
    await audit.record({
      userId: users[0].id,
      action: 'user.create',
      entity: 'user',
      entityId: 42,
      details: { role: 'adviser' },
      ip: '203.0.113.9',
    });
    const { rows } = await pool.query('SELECT * FROM audit_logs');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      user_id: users[0].id,
      action: 'user.create',
      entity: 'user',
      entity_id: '42',
      details: { role: 'adviser' },
      ip_address: '203.0.113.9',
    });
    expect(rows[0].created_at).toBeInstanceOf(Date);
  });

  it('only needs an action; everything else may be empty', async () => {
    await audit.record({ action: 'login_failed' });
    const { rows } = await pool.query('SELECT user_id, entity, entity_id, details FROM audit_logs');
    expect(rows).toEqual([{ user_id: null, entity: null, entity_id: null, details: null }]);
  });

  it('refuses an entry without an action', async () => {
    await expect(audit.record({})).rejects.toThrow(/action/);
  });

  it('keeps an absurdly long address from filling the table', async () => {
    await audit.record({ action: 'x', ip: 'a'.repeat(500) });
    const { rows } = await pool.query('SELECT ip_address FROM audit_logs');
    expect(rows[0].ip_address).toHaveLength(64);
  });
});
