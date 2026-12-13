// Member 2: the weekly worklist API goes here (for example GET /api/adviser/worklist).
// The router is already mounted under /api/adviser, behind the adviser login check,
// so only this file needs to change. `deps` has pool, users, audit, models.

import { Router } from 'express';

export function createWorklistRouter() {
  return Router();
}
