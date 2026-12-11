// Reads settings from environment variables. Secrets never live in the code.

const REQUIRED_IN_PRODUCTION = ['DATABASE_URL', 'SESSION_SECRET'];

export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';

  if (isProduction) {
    const missing = REQUIRED_IN_PRODUCTION.filter((name) => !env[name]);
    if (missing.length > 0) {
      throw new Error(`Missing environment variables: ${missing.join(', ')}`);
    }
  }

  return {
    nodeEnv,
    isProduction,
    port: Number(env.PORT) || 3000,
    databaseUrl: env.DATABASE_URL,
    sessionSecret: env.SESSION_SECRET,
    modelPath: env.MODEL_PATH || 'models/model-v1.json',
  };
}
