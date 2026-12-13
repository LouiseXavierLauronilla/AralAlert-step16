import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

const app = createApp({ modelInfo: () => ({ version: 7 }) });

describe('GET /api/health', () => {
  it('returns ok with the active model version', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', modelVersion: 7 });
  });

  it('reports a null model version when no model is loaded', async () => {
    const bare = createApp();
    const res = await request(bare).get('/api/health');
    expect(res.body.modelVersion).toBeNull();
  });
});

describe('pages', () => {
  it('serves the landing page as HTML', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.type).toBe('text/html');
    expect(res.text).toContain('AralAlert');
  });

  it('serves the 404 page for an unknown page', async () => {
    const res = await request(app).get('/no-such-page');
    expect(res.status).toBe(404);
    expect(res.type).toBe('text/html');
    expect(res.text).toContain('Page not found');
  });

  it('does not serve HTML files directly by their file path', async () => {
    const res = await request(app).get('/index.html');
    expect(res.status).toBe(404);
  });

  it('serves stylesheets from /css', async () => {
    const res = await request(app).get('/css/base.css');
    expect(res.status).toBe(200);
    expect(res.type).toBe('text/css');
  });
});

describe('API errors', () => {
  it('returns the standard JSON error shape for an unknown API route', async () => {
    const res = await request(app).get('/api/no-such-route');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: expect.any(String), fields: {} },
    });
  });
});

describe('bad request bodies', () => {
  it('answers malformed JSON with a 400 in the standard error shape', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"oops":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_JSON');
  });

  it('refuses a JSON body over 100 KB', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ text: 'x'.repeat(120 * 1024) }));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('TOO_LARGE');
  });
});

describe('security headers', () => {
  it('sends a Content Security Policy that only allows our own scripts', async () => {
    const res = await request(app).get('/');
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    expect(res.headers['content-security-policy']).not.toContain('unsafe-inline');
  });

  it('hides the X-Powered-By header', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('createApp in production', () => {
  it('refuses to start without a database pool or a session secret', () => {
    expect(() => createApp({ isProduction: true, sessionSecret: 's' })).toThrow(/database pool/);
    expect(() => createApp({ isProduction: true, pool: {} })).toThrow(/session secret/);
  });
});
