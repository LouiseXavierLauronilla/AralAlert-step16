// Back-test: an adviser or admin uploads a past class (CSV with each student's real
// final grade) and sees how the active model would have done on it. The file is read
// and scored in memory and never saved. Only a count goes in the audit log.

import { Router } from 'express';
import { z } from 'zod';
import { backtestCsvTemplate } from '../../import/template.js';
import { parseBacktestCsv } from '../../import/backtest-csv.js';
import { AppError } from '../../middleware/errors.js';
import { parseBody } from '../../middleware/validate.js';
import { runBacktest } from '../../services/backtest.js';

const backtestSchema = z.object({
  csv: z
    .string({ error: 'Choose a CSV file.' })
    .min(1, 'Choose a CSV file.')
    .max(1_000_000, 'The file is too large. The limit is 1 MB.'),
});

function invalidFile(parsed) {
  let message;
  if (parsed.fileError) message = parsed.fileError;
  else if (parsed.missingColumns.length > 0) {
    message = `The file is missing these columns: ${parsed.missingColumns.join(', ')}.`;
  } else {
    message = 'Some rows have problems. Nothing was scored. Fix the file and upload it again.';
  }
  return new AppError(
    400,
    'BACKTEST_INVALID',
    message,
    {},
    {
      errors: parsed.errors,
      errorsTruncated: parsed.errorsTruncated,
      missingColumns: parsed.missingColumns,
      fileError: parsed.fileError,
    },
  );
}

export function createBacktestRouter({ models, audit }) {
  const router = Router();

  router.get('/backtest-template.csv', (req, res) => {
    res
      .type('text/csv')
      .set('Content-Disposition', 'attachment; filename="past-class-template.csv"')
      .send(backtestCsvTemplate());
  });

  router.post('/backtest', async (req, res) => {
    const { csv } = parseBody(backtestSchema, req.body);

    const parsed = parseBacktestCsv(csv);
    if (parsed.fileError || parsed.missingColumns.length > 0 || parsed.errors.length > 0) {
      throw invalidFile(parsed);
    }

    const active = await models.getActive();
    if (!active) {
      throw new AppError(
        503,
        'NO_ACTIVE_MODEL',
        'No AI model is active. Ask the admin to set one up.',
      );
    }

    const result = runBacktest(active.model, parsed.rows);
    await audit.record({
      userId: req.user.id,
      action: 'backtest.run',
      entity: 'model_version',
      entityId: active.id,
      details: { rows: result.rows, modelVersion: result.modelVersion },
      ip: req.ip,
    });
    res.json(result);
  });

  return router;
}
