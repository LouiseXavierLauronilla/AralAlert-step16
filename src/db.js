// The one Prisma client the app shares. Nothing else talks to the database.

import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();
