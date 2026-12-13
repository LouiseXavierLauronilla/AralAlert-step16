// Applies the SQL files in db/migrations that have not run yet.
//   npm run db:migrate          (reads DATABASE_URL from .env or the environment)
// Render runs this on every deploy. It is safe to run more than once.

import { createPool } from '../src/db.js';
import { migrate } from '../src/migrate.js';

// Never print the error object itself: some drivers include connection details.
function describe(err) {
  return err.message || err.code || err.errors?.[0]?.message || 'unknown error';
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
    return 1;
  }

  const pool = createPool(url, { max: 1 });
  try {
    const { applied, total } = await migrate(pool);
    if (applied.length === 0) {
      console.log('No pending migrations to apply.');
    } else {
      console.log(`Applied ${applied.length} of ${total} migration(s): ${applied.join(', ')}`);
    }
    return 0;
  } catch (err) {
    console.error(`Migration could not finish: ${describe(err)}`);
    return 1;
  } finally {
    await pool.end().catch(() => {});
  }
}

process.exitCode = await main();
