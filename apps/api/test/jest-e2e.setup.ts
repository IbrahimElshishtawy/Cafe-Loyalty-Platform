import { PrismaClient } from '@prisma/client';

process.env.THROTTLE_AUTH_REGISTER_LIMIT =
  process.env.THROTTLE_AUTH_REGISTER_LIMIT || '1000';

const prisma = new PrismaClient();

beforeAll(async () => {
  await prisma.rateLimitEntry.deleteMany({});
});

afterAll(async () => {
  await prisma.rateLimitEntry.deleteMany({});
  await prisma.$disconnect();
});
