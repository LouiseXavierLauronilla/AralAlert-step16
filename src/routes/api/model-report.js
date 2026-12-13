// Member 2: the model report API goes here (for example GET /api/model/report,
// read from the active row of model_versions). Already mounted at /api/model for
// advisers and admins.

import { Router } from 'express';

export function createModelReportRouter() {
  return Router();
}
