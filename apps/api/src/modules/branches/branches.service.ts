import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TenantRole } from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../database/prisma.service';
import {
  PaginationQueryDto,
  buildPaginatedResult,
} from '../../common/dto/pagination.dto';
import { StaffAuthorizationService } from '../../common/services/staff-authorization.service';
import { AuditService } from '../audit/audit.service';
import { CreateBranchDto, UpdateBranchDto } from './dto/branch.dto';

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffAuth: StaffAuthorizationService,
    private readonly auditService: AuditService,
  ) {}

  async create(
    tenantId: string,
    actorId: string,
    cafeId: string,
    dto: CreateBranchDto,
  ) {
    const cafe = await this.prisma.cafe.findFirst({
      where: { id: cafeId, tenantId, deletedAt: null },
      include: {
        tenant: { include: { subscriptionPlan: true } },
      },
    });

    if (!cafe) {
      throw new NotFoundException('Cafe not found');
    }

    const maxBranches = cafe.tenant.subscriptionPlan?.maxBranches ?? 1;
    const currentCount = await this.prisma.branch.count({
      where: { tenantId, deletedAt: null },
    });

    if (currentCount >= maxBranches) {
      throw new ForbiddenException(
        `Subscription plan limit reached (max ${maxBranches} branches). Upgrade your plan to add more branches.`,
      );
    }

    const branch = await this.prisma.branch.create({
      data: {
        tenantId,
        cafeId: cafe.id,
        name: dto.name.trim(),
        address: dto.address?.trim() ?? null,
        latitude: dto.latitude ?? null,
        longitude: dto.longitude ?? null,
        geofenceRadius: dto.geofenceRadius ?? 200,
      },
    });

    await this.auditService.log({
      tenantId,
      actorId,
      action: 'BRANCH_CREATED',
      entityType: 'Branch',
      entityId: branch.id,
      metadata: { cafeId: cafe.id, name: branch.name },
    });

    return branch;
  }

  async findAllByCafe(
    tenantId: string,
    cafeId: string,
    query: PaginationQueryDto,
  ) {
    const cafe = await this.prisma.cafe.findFirst({
      where: { id: cafeId, tenantId, deletedAt: null },
      select: { id: true },
    });

    if (!cafe) {
      throw new NotFoundException('Cafe not found');
    }

    const where = { tenantId, cafeId, deletedAt: null };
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
        ...(dto.status !== undefined ? { status: dto.status } : {}),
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
