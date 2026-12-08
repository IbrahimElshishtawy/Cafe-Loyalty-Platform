import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CafeStatus, TenantRole } from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../database/prisma.service';
import {
  PaginationQueryDto,
  buildPaginatedResult,
} from '../../common/dto/pagination.dto';
import {
  StaffAuthorizationService,
  runWithTxRetry,
} from '../../common/services/staff-authorization.service';
import { AuditService } from '../audit/audit.service';
import { QrService } from '../qr/qr.service';
import { CreateBranchDto, UpdateBranchDto } from './dto/branch.dto';

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffAuth: StaffAuthorizationService,
    private readonly qrService: QrService,
    private readonly auditService: AuditService,
  ) {}

  async create(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    cafeId: string,
    dto: CreateBranchDto,
  ) {
    // AUD-004: Branch-assigned managers cannot create branches (especially in other cafes)
    this.staffAuth.assertTenantWideManagement(
      actor,
      staffRole,
      staffBranchId,
      'create branches',
    );

    const branch = await runWithTxRetry(() =>
      this.prisma.$transaction(async (tx) => {
        // Serialize branch creation per tenant to enforce subscriptionPlan.maxBranches atomically
        await tx.$queryRaw`
          SELECT "id" FROM "tenants" WHERE "id" = ${tenantId}::uuid FOR UPDATE
        `;

        const cafe = await tx.cafe.findFirst({
          where: { id: cafeId, tenantId, deletedAt: null },
          include: {
            tenant: { include: { subscriptionPlan: true } },
          },
        });

        if (!cafe) {
          throw new NotFoundException('Cafe not found');
        }

        if (cafe.status !== CafeStatus.ACTIVE) {
          throw new ForbiddenException('Cafe is currently inactive or suspended');
        }

        const maxBranches = cafe.tenant.subscriptionPlan?.maxBranches ?? 1;
        const currentCount = await tx.branch.count({
          where: { tenantId, deletedAt: null },
        });

        if (currentCount >= maxBranches) {
          throw new ForbiddenException(
            `Subscription plan limit reached (max ${maxBranches} branches). Upgrade your plan to add more branches.`,
          );
        }

        const created = await tx.branch.create({
          data: {
            tenantId,
            cafeId: cafe.id,
            publicCode: `br_${randomBytes(6).toString('hex')}`,
            name: dto.name.trim(),
            address: dto.address?.trim() ?? null,
            latitude: dto.latitude ?? null,
            longitude: dto.longitude ?? null,
            geofenceRadius: dto.geofenceRadius ?? 200,
            checkinRadiusMeters: dto.checkinRadiusMeters ?? 50,
            checkinMaxAccuracyMeters: dto.checkinMaxAccuracyMeters ?? 50,
            checkinMaxLocationAgeSeconds: dto.checkinMaxLocationAgeSeconds ?? 15,
            checkinChallengeTtlSeconds: dto.checkinChallengeTtlSeconds ?? 120,
          },
        });

        // Issue initial static QR atomically during authorized branch creation (AUD-005)
        await this.qrService.issueInitialBranchQrInTx(tx, tenantId, created.id);

        return created;
      }),
    );

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      action: 'BRANCH_CREATED',
      entityType: 'Branch',
      entityId: branch.id,
      metadata: { cafeId: branch.cafeId, name: branch.name },
    });

    return branch;
  }

  async findAllByCafe(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    cafeId: string,
    query: PaginationQueryDto,
  ) {
    await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      cafeId,
    );

    const scopedBranchId =
      (staffRole === TenantRole.CASHIER || staffRole === TenantRole.MANAGER) &&
      staffBranchId
        ? staffBranchId
        : undefined;

    const where = {
      tenantId,
      cafeId,
      deletedAt: null,
      ...(scopedBranchId ? { id: scopedBranchId } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.branch.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.branch.count({ where }),
    ]);

    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async update(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    branchId: string,
    dto: UpdateBranchDto,
  ) {
    const existing = await this.staffAuth.assertBranchAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      branchId,
      { requireActive: false },
    );

    if (dto.status !== undefined) {
      this.staffAuth.assertOwnerOrPlatformAdmin(
        actor,
        staffRole,
        'change branch status',
      );
    }

    const updated = await this.prisma.branch.update({
      where: { id: existing.id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.address !== undefined ? { address: dto.address.trim() } : {}),
        ...(dto.latitude !== undefined ? { latitude: dto.latitude } : {}),
        ...(dto.longitude !== undefined ? { longitude: dto.longitude } : {}),
        ...(dto.geofenceRadius !== undefined
          ? { geofenceRadius: dto.geofenceRadius }
          : {}),
        ...(dto.checkinRadiusMeters !== undefined
          ? { checkinRadiusMeters: dto.checkinRadiusMeters }
          : {}),
        ...(dto.checkinMaxAccuracyMeters !== undefined
          ? { checkinMaxAccuracyMeters: dto.checkinMaxAccuracyMeters }
          : {}),
        ...(dto.checkinMaxLocationAgeSeconds !== undefined
          ? { checkinMaxLocationAgeSeconds: dto.checkinMaxLocationAgeSeconds }
          : {}),
        ...(dto.checkinChallengeTtlSeconds !== undefined
          ? { checkinChallengeTtlSeconds: dto.checkinChallengeTtlSeconds }
          : {}),
        ...(dto.status !== undefined && dto.status !== null
          ? { status: dto.status }
          : {}),
      },
    });

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      action: 'BRANCH_UPDATED',
      entityType: 'Branch',
      entityId: updated.id,
      metadata: { status: updated.status },
    });

    return updated;
  }
}
