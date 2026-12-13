// Member 2: the student page API goes here (for example GET /api/adviser/students/:id,
// showing the latest prediction, the top 3 reasons and the suggested actions).
// Already mounted under /api/adviser, behind the adviser login check.

import { Router } from 'express';

export function createStudentsRouter() {
  return Router();
}
