import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  LoyaltyProgramStatus,
  Prisma,
  TenantRole,
} from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  PaginationQueryDto,
  buildPaginatedResult,
} from '../../common/dto/pagination.dto';
import { StaffAuthorizationService } from '../../common/services/staff-authorization.service';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  CreateLoyaltyProgramDto,
  UpdateLoyaltyProgramDto,
  UpdateLoyaltyProgramStatusDto,
} from './dto/loyalty.dto';
import { LoyaltyExpirationService } from './loyalty-expiration.service';
import { validateProgramConfiguration } from './loyalty-program.config';

@Injectable()
export class LoyaltyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffAuth: StaffAuthorizationService,
    private readonly expirationService: LoyaltyExpirationService,
    private readonly auditService: AuditService,
  ) {}

  async createProgram(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    dto: CreateLoyaltyProgramDto,
  ) {
    const cafe = await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      dto.cafeId,
      { requireActive: true },
    );

    const validatedConfig = validateProgramConfiguration(
      dto.type,
      dto.configuration,
    );
    const status = dto.status ?? LoyaltyProgramStatus.ACTIVE;

    try {
      const program = await this.prisma.$transaction(async (tx) => {
        const created = await tx.loyaltyProgram.create({
          data: {
            tenantId,
            cafeId: cafe.id,
            name: dto.name.trim(),
            type: dto.type,
            status,
            version: 1,
            configuration: validatedConfig as unknown as Prisma.InputJsonValue,
          },
        });

        await tx.loyaltyProgramVersion.create({
          data: {
            programId: created.id,
            tenantId,
            cafeId: cafe.id,
            version: 1,
            type: dto.type,
            configuration: validatedConfig as unknown as Prisma.InputJsonValue,
            changedById: actor.id,
          },
        });

        return created;
      });

      await this.auditService.log({
        tenantId,
        actorId: actor.id,
        action: 'LOYALTY_PROGRAM_CREATED',
        entityType: 'LoyaltyProgram',
        entityId: program.id,
        metadata: { cafeId: cafe.id, type: program.type, version: 1 },
      });

      return program;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'An active loyalty program already exists for this cafe. Deactivate it before activating a new one.',
        );
      }
      throw error;
    }
  }

  async getCafePrograms(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    cafeId: string,
  ) {
    const cafe = await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      cafeId,
    );

    const programs = await this.prisma.loyaltyProgram.findMany({
      where: { tenantId, cafeId },
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
      include: {
        versions: {
          orderBy: { version: 'desc' },
          take: 10,
        },
      },
    });

    const activeProgram =
      programs.find((p) => p.status === LoyaltyProgramStatus.ACTIVE) ?? null;

    return {
      cafeId: cafe.id,
      cafeName: cafe.name,
      activeProgram,
      programs,
    };
  }

  async updateProgram(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    programId: string,
    dto: UpdateLoyaltyProgramDto,
  ) {
    const existingPreCheck = await this.prisma.loyaltyProgram.findFirst({
      where: { id: programId, tenantId },
    });
    if (!existingPreCheck) {
      throw new NotFoundException('Loyalty program not found');
    }

    await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      existingPreCheck.cafeId,
      { requireActive: true },
    );

    try {
      const { updated, previousType, previousVersion, isTypeChange } =
        await this.prisma.$transaction(async (tx) => {
          const existing = await tx.loyaltyProgram.findFirst({
            where: { id: programId, tenantId },
          });
          if (!existing) {
            throw new NotFoundException('Loyalty program not found');
          }

          const nextType = dto.type ?? existing.type;
          const typeChanged = nextType !== existing.type;

          if (typeChanged && !dto.confirmTypeChange) {
            throw new BadRequestException(
              'Changing loyalty program type requires confirmTypeChange=true. Historical balances and progress will be preserved untouched and will not be converted.',
            );
          }

          const rawConfig = dto.configuration ?? existing.configuration;
          const validatedConfig = validateProgramConfiguration(
            nextType,
            rawConfig,
          );
          const nextVersion = existing.version + 1;

          // Optimistic concurrency lock on version
          const countRes = await tx.loyaltyProgram.updateMany({
            where: {
              id: existing.id,
              tenantId,
              version: existing.version,
            },
            data: {
              ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
              type: nextType,
              version: nextVersion,
              configuration: validatedConfig as unknown as Prisma.InputJsonValue,
            },
          });

          if (countRes.count !== 1) {
            throw new ConflictException(
              'Loyalty program was modified concurrently; please retry',
            );
          }

          await tx.loyaltyProgramVersion.create({
            data: {
              programId: existing.id,
              tenantId,
              cafeId: existing.cafeId,
              version: nextVersion,
              type: nextType,
              configuration: validatedConfig as unknown as Prisma.InputJsonValue,
              changedById: actor.id,
            },
          });

          const saved = await tx.loyaltyProgram.findUniqueOrThrow({
            where: { id: existing.id },
          });

          return {
            updated: saved,
            previousType: existing.type,
            previousVersion: existing.version,
            isTypeChange: typeChanged,
          };
        });

      await this.auditService.log({
        tenantId,
        actorId: actor.id,
        action: isTypeChange
          ? 'LOYALTY_PROGRAM_TYPE_CHANGED'
          : 'LOYALTY_PROGRAM_UPDATED',
        entityType: 'LoyaltyProgram',
        entityId: updated.id,
        metadata: {
          cafeId: updated.cafeId,
          previousType,
          newType: updated.type,
          previousVersion,
          newVersion: updated.version,
        },
      });

      return updated;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Loyalty program was modified concurrently; please retry',
        );
      }
      throw error;
    }
  }

  async updateProgramStatus(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    programId: string,
    dto: UpdateLoyaltyProgramStatusDto,
  ) {
    const existing = await this.prisma.loyaltyProgram.findFirst({
      where: { id: programId, tenantId },
    });
    if (!existing) {
      throw new NotFoundException('Loyalty program not found');
    }

    await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      existing.cafeId,
      { requireActive: true },
    );

    try {
      const updated = await this.prisma.loyaltyProgram.update({
        where: { id: existing.id },
        data: { status: dto.status },
      });

      await this.auditService.log({
        tenantId,
        actorId: actor.id,
        action: 'LOYALTY_PROGRAM_STATUS_UPDATED',
        entityType: 'LoyaltyProgram',
        entityId: updated.id,
        metadata: {
          previousStatus: existing.status,
          newStatus: updated.status,
        },
      });

      return updated;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Another active loyalty program already exists for this cafe',
        );
      }
      throw error;
    }
  }

  async getCustomerLoyaltyStatusForCafe(customerId: string, cafeId: string) {
    const membership = await this.prisma.membership.findUnique({
      where: {
        cafeId_customerId: { cafeId, customerId },
      },
      include: {
        cafe: { select: { id: true, name: true, status: true } },
        loyaltyAccount: true,
        loyaltyProgress: true,
      },
    });

    if (!membership) {
      throw new ForbiddenException(
        'You do not have a membership in this cafe',
      );
    }

    const [activeProgram, effectivePointsBalance] = await Promise.all([
      this.prisma.loyaltyProgram.findFirst({
        where: {
          cafeId,
          tenantId: membership.tenantId,
          status: LoyaltyProgramStatus.ACTIVE,
        },
        select: {
          id: true,
          name: true,
          type: true,
          version: true,
          configuration: true,
        },
      }),
      membership.loyaltyAccount
        ? this.expirationService.getEffectiveAvailablePoints(
            membership.loyaltyAccount.id,
            membership.loyaltyAccount.pointsBalance,
          )
        : Promise.resolve(0),
    ]);

    return {
      cafe: membership.cafe,
      membership: {
        id: membership.id,
        membershipNumber: membership.membershipNumber,
        status: membership.status,
      },
      activeProgram,
      pointsWallet: membership.loyaltyAccount
        ? {
            currentBalance: effectivePointsBalance,
            outstandingDeficit: membership.loyaltyAccount.outstandingDeficit,
            lifetimeEarned: membership.loyaltyAccount.lifetimePoints,
            lifetimeRedeemed: membership.loyaltyAccount.lifetimeRedeemed,
          }
        : {
            currentBalance: 0,
            outstandingDeficit: 0,
            lifetimeEarned: 0,
            lifetimeRedeemed: 0,
          },
      progress: membership.loyaltyProgress
        ? {
            qualifyingVisitsCount:
              membership.loyaltyProgress.qualifyingVisitsCount,
            lifetimeQualifyingVisits:
              membership.loyaltyProgress.lifetimeQualifyingVisits,
            qualifyingSpendingAmount:
              membership.loyaltyProgress.qualifyingSpendingAmount.toFixed(2),
            lifetimeQualifyingSpending:
              membership.loyaltyProgress.lifetimeQualifyingSpending.toFixed(2),
          }
        : {
            qualifyingVisitsCount: 0,
            lifetimeQualifyingVisits: 0,
            qualifyingSpendingAmount: '0.00',
            lifetimeQualifyingSpending: '0.00',
          },
    };
  }

  async getCustomerLoyaltyStatusForStaff(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    cafeId: string,
    customerId: string,
  ) {
    await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      cafeId,
    );

    const membership = await this.prisma.membership.findUnique({
      where: {
        cafeId_customerId: { cafeId, customerId },
      },
      select: { id: true },
    });
    if (!membership) {
      throw new NotFoundException('Customer membership not found in this cafe');
    }

    return this.getCustomerLoyaltyStatusForCafe(customerId, cafeId);
  }

  async getCustomerLoyaltyHistoryForCafe(
    customerId: string,
    cafeId: string,
    query: PaginationQueryDto,
  ) {
    const membership = await this.prisma.membership.findUnique({
      where: { cafeId_customerId: { cafeId, customerId } },
      select: { id: true, tenantId: true },
    });
    if (!membership) {
      throw new ForbiddenException(
        'You do not have a membership in this cafe',
      );
    }

    const [pointsLedger, pointsTotal, progressEvents, progressTotal] =
      await Promise.all([
        this.prisma.loyaltyTransaction.findMany({
          where: { tenantId: membership.tenantId, cafeId, customerId },
          skip: query.skip,
          take: query.limit,
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.loyaltyTransaction.count({
          where: { tenantId: membership.tenantId, cafeId, customerId },
        }),
        this.prisma.loyaltyProgressEvent.findMany({
          where: { tenantId: membership.tenantId, cafeId, customerId },
          skip: query.skip,
          take: query.limit,
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.loyaltyProgressEvent.count({
          where: { tenantId: membership.tenantId, cafeId, customerId },
        }),
      ]);

    return {
      pointsLedger: buildPaginatedResult(
        pointsLedger,
        pointsTotal,
        query.page,
        query.limit,
      ),
      progressEvents: buildPaginatedResult(
        progressEvents,
        progressTotal,
        query.page,
        query.limit,
      ),
    };
  }
}
