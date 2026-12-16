// Reads settings from environment variables. Secrets never live in the code.

import { DEFAULT_MODEL_FILE } from './paths.js';

const REQUIRED_IN_PRODUCTION = ['DATABASE_URL', 'SESSION_SECRET'];

const DEFAULT_BCRYPT_COST = 12;
const MIN_SESSION_SECRET_LENGTH = 32;
const DEFAULT_TRUST_PROXY = 1;
const MAX_TRUST_PROXY = 5;

// A weak cost is only allowed outside production; a bad value falls back to the default.
function readBcryptCost(value, isProduction) {
  const cost = Number.parseInt(value, 10);
  const lowest = isProduction ? 10 : 4;
  return Number.isInteger(cost) && cost >= lowest && cost <= 15 ? cost : DEFAULT_BCRYPT_COST;
}

// How many proxies sit between the internet and the app. Only a plain count is accepted:
// "true" would believe whatever address the visitor writes in X-Forwarded-For.
function readTrustProxy(value) {
  if (!/^\d+$/.test(value ?? '')) return DEFAULT_TRUST_PROXY;
  const hops = Number(value);
  return hops <= MAX_TRUST_PROXY ? hops : DEFAULT_TRUST_PROXY;
}

export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';

  if (isProduction) {
    const missing = REQUIRED_IN_PRODUCTION.filter((name) => !env[name]);
    if (missing.length > 0) {
      throw new Error(`Missing environment variables: ${missing.join(', ')}`);
    }
    // The cookie signature is only as strong as this secret.
    const secret = env.SESSION_SECRET;
    if (secret.length < MIN_SESSION_SECRET_LENGTH) {
      throw new Error(`SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters.`);
    }
    if (/^change-me/i.test(secret)) {
      throw new Error('SESSION_SECRET is still the placeholder from .env.example.');
    }
  }

  return {
    nodeEnv,
    isProduction,
    port: Number(env.PORT) || 3000,
    databaseUrl: env.DATABASE_URL,
    sessionSecret: env.SESSION_SECRET,
    bcryptCost: readBcryptCost(env.BCRYPT_COST, isProduction),
    trustProxy: readTrustProxy(env.TRUST_PROXY),
    modelPath: env.MODEL_PATH || DEFAULT_MODEL_FILE,
  };
}
