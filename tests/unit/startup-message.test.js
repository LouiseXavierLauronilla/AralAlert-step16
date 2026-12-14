import { describe, expect, it } from 'vitest';
import { startupMessage } from '../../src/startup-message.js';

describe('startupMessage', () => {
  it('says which mode the server runs in, on one line, when developing', () => {
    expect(startupMessage({ port: 3000, modelVersion: 1, isProduction: false })).toEqual([
      'AralAlert listening on http://localhost:3000 (model v1, development mode)',
    ]);
  });

  it('warns in production mode that sign-in needs https, and how to fix it on a laptop', () => {
    const lines = startupMessage({ port: 3000, modelVersion: 2, isProduction: true });
    expect(lines[0]).toBe(
      'AralAlert listening on http://localhost:3000 (model v2, production mode)',
    );
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('https');
    expect(lines[1]).toContain('NODE_ENV=development');
  });
});
