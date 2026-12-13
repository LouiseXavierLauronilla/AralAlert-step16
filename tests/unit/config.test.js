import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';

describe('loadConfig', () => {
  it('uses development defaults when nothing is set', () => {
    const config = loadConfig({});
    expect(config.nodeEnv).toBe('development');
    expect(config.isProduction).toBe(false);
    expect(config.port).toBe(3000);
  });

  it('reads the port from PORT', () => {
    expect(loadConfig({ PORT: '8080' }).port).toBe(8080);
  });

  it('refuses to start in production without the required secrets', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/DATABASE_URL.*SESSION_SECRET/);
  });

  it('accepts production when the secrets are set', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://u:p@h/db',
      SESSION_SECRET: 'x'.repeat(32),
    });
    expect(config.isProduction).toBe(true);
  });

  it('hashes passwords at cost 12 unless BCRYPT_COST says otherwise', () => {
    expect(loadConfig({}).bcryptCost).toBe(12);
    expect(loadConfig({ BCRYPT_COST: '10' }).bcryptCost).toBe(10);
  });

  it('ignores a BCRYPT_COST that is too weak, too slow or not a number', () => {
    expect(loadConfig({ BCRYPT_COST: '3' }).bcryptCost).toBe(12);
    expect(loadConfig({ BCRYPT_COST: '20' }).bcryptCost).toBe(12);
    expect(loadConfig({ BCRYPT_COST: 'fast' }).bcryptCost).toBe(12);
  });

  it('passes the session secret through', () => {
    expect(loadConfig({ SESSION_SECRET: 's3cret' }).sessionSecret).toBe('s3cret');
  });

  it('does not let production run with a weak BCRYPT_COST', () => {
    const production = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://u:p@h/db',
      SESSION_SECRET: 'x'.repeat(32),
    };
    expect(loadConfig({ ...production, BCRYPT_COST: '6' }).bcryptCost).toBe(12);
    expect(loadConfig({ ...production, BCRYPT_COST: '10' }).bcryptCost).toBe(10);
  });

  describe('SESSION_SECRET in production', () => {
    const production = { NODE_ENV: 'production', DATABASE_URL: 'postgresql://u:p@h/db' };

    it('must be at least 32 characters', () => {
      expect(() => loadConfig({ ...production, SESSION_SECRET: 'too-short' })).toThrow(
        /SESSION_SECRET.*32/,
      );
    });

    it('must not be the placeholder from .env.example', () => {
      expect(() =>
        loadConfig({ ...production, SESSION_SECRET: 'change-me-to-a-long-random-string' }),
      ).toThrow(/SESSION_SECRET.*placeholder/);
    });
  });

  describe('TRUST_PROXY (how many proxies sit in front of the app)', () => {
    it('trusts one proxy unless told otherwise', () => {
      expect(loadConfig({}).trustProxy).toBe(1);
    });

    it('reads a number of proxies', () => {
      expect(loadConfig({ TRUST_PROXY: '3' }).trustProxy).toBe(3);
      expect(loadConfig({ TRUST_PROXY: '0' }).trustProxy).toBe(0);
    });

    it.each(['true', 'yes', '-1', '9', '1.5', ''])(
      'ignores %j, because "trust everything" would let anyone fake their address',
      (value) => {
        expect(loadConfig({ TRUST_PROXY: value }).trustProxy).toBe(1);
      },
    );
  });
});
