import { PrismaClient, PlatformRole, TenantRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Cafe Loyalty Platform database...');

  // 1. Subscription Plans
  const plans = [
    {
      code: 'starter',
      name: 'Starter',
      description: 'Membership, QR code, points, and digital loyalty card.',
      maxBranches: 1,
      maxStaff: 5,
      geofencingEnabled: false,
      campaignsEnabled: false,
    },
    {
      code: 'growth',
      name: 'Growth',
      description: 'Campaigns, reports, and advanced push notifications.',
      maxBranches: 5,
      maxStaff: 20,
      geofencingEnabled: false,
      campaignsEnabled: true,
    },
    {
      code: 'pro',
      name: 'Pro',
      description: 'Geofencing, multi-branch operations, and advanced analytics.',
      maxBranches: 50,
      maxStaff: 200,
      geofencingEnabled: true,
      campaignsEnabled: true,
    },
  ];

  for (const plan of plans) {
    await prisma.subscriptionPlan.upsert({
      where: { code: plan.code },
      update: plan,
      create: plan,
    });
  }

  const starterPlan = await prisma.subscriptionPlan.findUniqueOrThrow({
    where: { code: 'starter' },
  });

  // 2. Super Admin
  const adminPasswordHash = await bcrypt.hash('Admin123456!', 12);
  await prisma.user.upsert({
    where: { email: 'admin@cafeloyalty.app' },
    update: {},
    create: {
      fullName: 'Platform Super Admin',
      email: 'admin@cafeloyalty.app',
      phone: '+201000000001',
      passwordHash: adminPasswordHash,
      platformRole: PlatformRole.SUPER_ADMIN,
    },
  });

  // 3. Demo Cafe Owner + Tenant + Cafe + Branch
  const ownerPasswordHash = await bcrypt.hash('Owner123456!', 12);
  const owner = await prisma.user.upsert({
    where: { email: 'owner@roastdemo.app' },
    update: {},
    create: {
      fullName: 'Demo Cafe Owner',
      email: 'owner@roastdemo.app',
      phone: '+201000000002',
      passwordHash: ownerPasswordHash,
      platformRole: PlatformRole.USER,
    },
  });

  const tenant = await prisma.tenant.upsert({
    where: { slug: 'roast-demo' },
    update: {},
    create: {
      name: 'Roast Demo Coffee',
      slug: 'roast-demo',
      subscriptionPlanId: starterPlan.id,
    },
  });

  await prisma.tenantMember.upsert({
    where: {
      tenantId_userId: {
        tenantId: tenant.id,
        userId: owner.id,
      },
    },
    update: {},
    create: {
      tenantId: tenant.id,
      userId: owner.id,
      role: TenantRole.OWNER,
    },
  });

  const existingCafe = await prisma.cafe.findFirst({
    where: { tenantId: tenant.id, name: 'Roast Demo Coffee' },
  });

  if (!existingCafe) {
    const cafe = await prisma.cafe.create({
      data: {
        tenantId: tenant.id,
        name: 'Roast Demo Coffee',
        description: 'Specialty coffee roasters & loyalty demo cafe.',
      },
    });

    await prisma.loyaltyRule.create({
      data: {
        tenantId: tenant.id,
        cafeId: cafe.id,
        amountPerPoint: 10,
        minRedeemPoints: 50,
        currency: 'EGP',
      },
    });

    await prisma.branch.create({
      data: {
        tenantId: tenant.id,
        cafeId: cafe.id,
        name: 'Main Branch - Maadi',
        address: 'Road 9, Maadi, Cairo',
        latitude: 29.9602,
        longitude: 31.2569,
        geofenceRadius: 200,
      },
    });
  }

  console.log('Database seed completed.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
