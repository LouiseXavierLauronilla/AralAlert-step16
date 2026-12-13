// Member 3: the follow-up log API goes here (for example
// GET and POST /api/adviser/students/:id/followups, saved in the interventions table).
// Already mounted under /api/adviser, behind the adviser login check.

import { Router } from 'express';

export function createFollowupsRouter() {
  return Router();
}
