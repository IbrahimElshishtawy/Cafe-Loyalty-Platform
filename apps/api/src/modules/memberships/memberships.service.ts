import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BranchStatus,
  CafeStatus,
  PlatformRole,
  Prisma,
  QrTokenType,
  TenantMemberStatus,
  TenantRole,
  TenantStatus,
} from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  PaginationQueryDto,
  buildPaginatedResult,
} from '../../common/dto/pagination.dto';
import { StaffAuthorizationService } from '../../common/services/staff-authorization.service';
import { sha256 } from '../../common/utilities/crypto.util';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  JoinCafeDto,
  ListCafeMembersQueryDto,
  UpdateConsentDto,
  UpdateMembershipStatusDto,
} from './dto/membership.dto';

@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffAuth: StaffAuthorizationService,
    private readonly auditService: AuditService,
  ) {}

  async joinCafe(user: AuthenticatedUser, dto: JoinCafeDto) {
    if (!dto.cafeId && !dto.branchId && !dto.branchQrCode) {
      throw new BadRequestException(
        'One of cafeId, branchId, or branchQrCode is required',
      );
    }

    let resolvedCafeId = dto.cafeId ?? null;
    let resolvedBranchId = dto.branchId ?? null;

    if (dto.branchQrCode) {
      const tokenHash = sha256(dto.branchQrCode.trim());
      const qrToken = await this.prisma.qrToken.findUnique({
        where: { tokenHash },
        include: {
          branch: {
            include: {
              cafe: { include: { tenant: true } },
            },
          },
        },
      });

      if (
        !qrToken ||
        qrToken.tokenType !== QrTokenType.BRANCH_STATIC ||
        !qrToken.isActive ||
        qrToken.revokedAt ||
        !qrToken.branch ||
        qrToken.branch.deletedAt
      ) {
        throw new BadRequestException('Invalid or inactive branch QR code');
      }

      resolvedBranchId = qrToken.branch.id;
      resolvedCafeId = qrToken.branch.cafeId;
    } else if (resolvedBranchId && !resolvedCafeId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: resolvedBranchId, deletedAt: null },
        select: { id: true, cafeId: true },
      });
      if (!branch) {
        throw new NotFoundException('Branch not found');
      }
      resolvedCafeId = branch.cafeId;
    }

    const cafe = await this.prisma.cafe.findFirst({
      where: { id: resolvedCafeId!, deletedAt: null },
      include: { tenant: true },
    });

    if (!cafe) {
      throw new NotFoundException('Cafe not found');
    }

    if (
      cafe.status !== CafeStatus.ACTIVE ||
      (cafe.tenant.status !== TenantStatus.ACTIVE &&
        cafe.tenant.status !== TenantStatus.TRIAL)
    ) {
      throw new ForbiddenException('Cafe is currently inactive');
    }

    if (resolvedBranchId) {
      const branch = await this.prisma.branch.findFirst({
        where: {
          id: resolvedBranchId,
          cafeId: cafe.id,
          tenantId: cafe.tenantId,
          deletedAt: null,
        },
      });
      if (!branch || branch.status !== BranchStatus.ACTIVE) {
        throw new BadRequestException('Branch is not active for this cafe');
      }
    }

    const membershipNumber = `MEM-${randomBytes(4).toString('hex').toUpperCase()}`;

    try {
      const membership = await this.prisma.membership.create({
        data: {
          tenantId: cafe.tenantId,
          cafeId: cafe.id,
          branchId: resolvedBranchId,
          customerId: user.id,
          membershipNumber,
        },
        include: {
          cafe: { select: { id: true, name: true, logoUrl: true } },
          branch: { select: { id: true, name: true } },
        },
      });

      await this.auditService.log({
        tenantId: cafe.tenantId,
        actorId: user.id,
        action: 'MEMBERSHIP_JOINED',
        entityType: 'Membership',
        entityId: membership.id,
        metadata: { cafeId: cafe.id, branchId: resolvedBranchId },
      });

      return membership;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Customer already has a membership in this cafe',
        );
      }
      throw error;
    }
  }

  async listMyMemberships(userId: string, query: PaginationQueryDto) {
    const where = { customerId: userId };
    const [items, total] = await Promise.all([
      this.prisma.membership.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { joinedAt: 'desc' },
        include: {
          cafe: { select: { id: true, name: true, logoUrl: true, status: true } },
          branch: { select: { id: true, name: true } },
        },
      }),
      this.prisma.membership.count({ where }),
    ]);

    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async getMembershipDetails(
    membershipId: string,
    actor: AuthenticatedUser,
    headerTenantId?: string,
  ) {
    const membership = await this.prisma.membership.findUnique({
      where: { id: membershipId },
      include: {
        cafe: { select: { id: true, name: true, logoUrl: true, status: true } },
        branch: { select: { id: true, name: true } },
        customer: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
      },
    });

    if (!membership) {
      throw new NotFoundException('Membership not found');
    }

    if (
      membership.customerId === actor.id ||
      actor.platformRole === PlatformRole.SUPER_ADMIN
    ) {
      return membership;
    }

    if (headerTenantId && headerTenantId === membership.tenantId) {
      const staff = await this.prisma.tenantMember.findUnique({
        where: {
          tenantId_userId: {
            tenantId: membership.tenantId,
            userId: actor.id,
          },
        },
      });
      if (staff && staff.status === TenantMemberStatus.ACTIVE) {
        if (staff.role === TenantRole.CASHIER && !staff.branchId) {
          throw new ForbiddenException(
            'Cashier must be assigned to a branch to access cafe memberships',
          );
        }
        if (staff.branchId) {
          const staffBranch = await this.prisma.branch.findFirst({
            where: {
              id: staff.branchId,
              tenantId: membership.tenantId,
              deletedAt: null,
            },
            select: { cafeId: true },
          });
          if (!staffBranch || staffBranch.cafeId !== membership.cafeId) {
            throw new ForbiddenException(
              'You do not have access to this cafe membership',
            );
          }
        }
        if (staff.role === TenantRole.CASHIER) {
          return {
            ...membership,
            customer: {
              id: membership.customer.id,
              fullName: membership.customer.fullName,
              phone: membership.customer.phone,
              email: null,
            },
          };
        }
        return membership;
      }
    }

    throw new ForbiddenException('You do not have access to this membership');
  }

  async listCafeMembers(
    tenantId: string,
    cafeId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    query: ListCafeMembersQueryDto,
  ) {
    await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      cafeId,
    );

    const isCashier = staffRole === TenantRole.CASHIER;
    const search = query.search?.trim();
    const where: Prisma.MembershipWhereInput = {
      tenantId,
      cafeId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.branchId ? { branchId: query.branchId } : {}),
      ...(search
        ? {
            OR: [
              { membershipNumber: { contains: search, mode: 'insensitive' } },
              {
                customer: {
                  fullName: { contains: search, mode: 'insensitive' },
                },
              },
              {
                customer: { phone: { contains: search, mode: 'insensitive' } },
              },
              ...(!isCashier
                ? [
                    {
                      customer: {
                        email: { contains: search, mode: 'insensitive' as const },
                      },
                    },
                  ]
                : []),
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.membership.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { joinedAt: 'desc' },
        include: {
          customer: {
            select: {
              id: true,
              fullName: true,
              phone: true,
              email: !isCashier,
            },
          },
          branch: { select: { id: true, name: true } },
        },
      }),
      this.prisma.membership.count({ where }),
    ]);

    const normalizedItems = isCashier
      ? items.map((item) => ({
          ...item,
          customer: {
            id: item.customer.id,
            fullName: item.customer.fullName,
            phone: item.customer.phone,
            email: null,
          },
        }))
      : items;

    return buildPaginatedResult(normalizedItems, total, query.page, query.limit);
  }

  async updateStatus(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    membershipId: string,
    dto: UpdateMembershipStatusDto,
  ) {
    const existing = await this.prisma.membership.findFirst({
      where: { id: membershipId, tenantId },
    });
    if (!existing) {
      throw new NotFoundException('Membership not found');
    }

    await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      existing.cafeId,
    );

    const updated = await this.prisma.membership.update({
      where: { id: existing.id },
      data: { status: dto.status },
      include: {
        customer: { select: { id: true, fullName: true } },
        cafe: { select: { id: true, name: true } },
      },
    });

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      action: 'MEMBERSHIP_STATUS_UPDATED',
      entityType: 'Membership',
      entityId: updated.id,
      metadata: {
        previousStatus: existing.status,
        newStatus: updated.status,
      },
    });

    return updated;
  }

  async getMyConsents(userId: string) {
    return this.prisma.userConsent.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async updateMyConsent(userId: string, dto: UpdateConsentDto) {
    const tenant = await this.prisma.tenant.findFirst({
      where: { id: dto.tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    const now = new Date();
    const consent = await this.prisma.userConsent.upsert({
      where: {
        userId_tenantId_consentType: {
          userId,
          tenantId: dto.tenantId,
          consentType: dto.consentType,
        },
      },
      update: {
        isGranted: dto.isGranted,
        grantedAt: dto.isGranted ? now : undefined,
        revokedAt: dto.isGranted ? null : now,
      },
      create: {
        userId,
        tenantId: dto.tenantId,
        consentType: dto.consentType,
        isGranted: dto.isGranted,
        grantedAt: dto.isGranted ? now : null,
        revokedAt: dto.isGranted ? null : now,
      },
    });

    await this.auditService.log({
      tenantId: dto.tenantId,
      actorId: userId,
      action: 'USER_CONSENT_UPDATED',
      entityType: 'UserConsent',
      entityId: consent.id,
      metadata: {
        consentType: dto.consentType,
        isGranted: dto.isGranted,
      },
    });

    return consent;
  }
}
