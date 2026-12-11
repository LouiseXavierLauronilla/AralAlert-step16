import { Router } from 'express';

// modelInfo() returns { version } for the active model, or null if none is loaded.
export function createApiRouter({ modelInfo }) {
  const router = Router();

  // Never touches the database, so UptimeRobot pings don't wake Neon.
  router.get('/health', (req, res) => {
    res.json({ status: 'ok', modelVersion: modelInfo()?.version ?? null });
  });

  return router;
}
