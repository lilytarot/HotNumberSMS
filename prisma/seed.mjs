import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const plans = [
  { id: '3d', name: '3 dias', days: 3, priceCents: 1500n },
  { id: '7d', name: '7 dias', days: 7, priceCents: 2500n },
  { id: '30d', name: '30 dias', days: 30, priceCents: 4000n },
];

try {
  for (const plan of plans) {
    await prisma.heatingPlan.upsert({ where: { id: plan.id }, create: plan, update: { ...plan, active: true } });
  }
} finally {
  await prisma.$disconnect();
}
