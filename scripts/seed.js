// Fills the database with the admin account, demo accounts, 80 made-up students
// and the default model. Safe to run again. If an older model was active, the newer one takes over.
//   npm run seed                 everything
//   npm run seed -- --no-demo    only the admin account, the term and the model
//   npm run seed -- --reset-demo-passwords
//                                puts the DEMO_PASSWORD from .env on the demo accounts that
//                                already exist (the seed never changes their passwords otherwise)
// Settings come from .env: DATABASE_URL, ADMIN_INITIAL_PASSWORD, and optionally
// ADMIN_EMAIL, DEMO_PASSWORD and BCRYPT_COST.

import { parseArgs } from 'node:util';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { DEFAULT_ADMIN_EMAIL, seed } from '../src/seed.js';

const LABEL_WIDTH = 17;
const line = (label, text) => `  ${`${label}:`.padEnd(LABEL_WIDTH)}${text}`;

function report(summary, adminEmail) {
  const made = (value) => (value === 'created' ? 'created' : 'already there');
  const lines = [
    'Seed finished.',
    line('admin account', `${made(summary.admin)} (${adminEmail})`),
    line('demo accounts', `${summary.demoUsers} created`),
    ...(summary.demoPasswordsReset > 0
      ? [line('demo passwords', `reset for ${summary.demoPasswordsReset} accounts`)]
      : []),
    line('term', `2026-2027 1st semester, ${made(summary.term)}`),
    line('sections', `${summary.sections} created`),
    line('students', `${summary.students} created`),
    line('predictions', `${summary.predictions} scored`),
    line('model', `version ${summary.modelVersion} ${made(summary.model)}`),
  ];
  if (summary.modelSwitchedFrom !== null) {
    lines.push(
      line(
        'active model',
        `now version ${summary.modelVersion} (was version ${summary.modelSwitchedFrom})`,
      ),
    );
  }
  if (summary.admin === 'created') {
    lines.push(
      '',
      'Sign in as the admin with ADMIN_INITIAL_PASSWORD from your .env.',
      'You will be asked to choose a new password straight away.',
    );
  }
  return lines.join('\n');
}

async function main() {
  const { values } = parseArgs({
    options: {
      'no-demo': { type: 'boolean', default: false },
      'reset-demo-passwords': { type: 'boolean', default: false },
    },
  });
  if (values['reset-demo-passwords'] && values['no-demo']) {
    console.error('--reset-demo-passwords cannot be used with --no-demo.');
    return 1;
  }
  const config = loadConfig();
  if (!config.databaseUrl) {
    console.error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
    return 1;
  }

  const adminEmail = (process.env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
  const pool = createPool(config.databaseUrl, { max: 1 });
  try {
    const summary = await seed(pool, {
      adminEmail,
      adminPassword: process.env.ADMIN_INITIAL_PASSWORD,
      demoPassword: process.env.DEMO_PASSWORD || undefined,
      includeDemo: !values['no-demo'],
      resetDemoPasswords: values['reset-demo-passwords'],
      bcryptCost: config.bcryptCost,
    });
    console.log(report(summary, adminEmail));
    return 0;
  } catch (err) {
    // Only our own messages and the database's reason; never the settings themselves.
    console.error(`Seed failed: ${err.message || err.code || 'unknown error'}`);
    return 1;
  } finally {
    await pool.end().catch(() => {});
  }
}

process.exitCode = await main();
