import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BranchStatus,
  CafeStatus,
  PlatformRole,
  QrTokenType,
  TenantRole,
  TenantStatus,
  UserStatus,
  VisitStatus,
} from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  decryptToken,
  encryptToken,
  generateSecureToken,
  sha256,
} from '../../common/utilities/crypto.util';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ResolveCustomerQrDto } from './dto/qr.dto';

@Injectable()
export class QrService {
  private readonly encryptionKey: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
  ) {
    this.encryptionKey = this.configService.get<string>(
      'QR_ENCRYPTION_KEY',
      'dev-cafe-loyalty-qr-encryption-key-2026-32bytes',
    );
  }

  async getOrCreateCustomerQr(customerId: string) {
    const existing = await this.prisma.qrToken.findFirst({
      where: {
        customerId,
        tokenType: QrTokenType.CUSTOMER_STATIC,
        isActive: true,
        revokedAt: null,
      },
    });

    if (existing && existing.tokenCiphertext) {
      return {
        id: existing.id,
        tokenType: existing.tokenType,
        qrCode: decryptToken(existing.tokenCiphertext, this.encryptionKey),
        createdAt: existing.createdAt,
      };
    }

    return this.reissueCustomerQr(customerId, customerId, true);
  }

  async reissueCustomerQr(
    customerId: string,
    actorId: string,
    isInitial = false,
  ) {
    const rawCode = `cu_${generateSecureToken(24)}`;
    const tokenHash = sha256(rawCode);
    const tokenCiphertext = encryptToken(rawCode, this.encryptionKey);

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.qrToken.updateMany({
        where: {
          customerId,
          tokenType: QrTokenType.CUSTOMER_STATIC,
          isActive: true,
          revokedAt: null,
        },
        data: {
          isActive: false,
          revokedAt: new Date(),
          revokedById: actorId,
        },
      });

      return tx.qrToken.create({
        data: {
          customerId,
          tokenHash,
          tokenCiphertext,
          tokenType: QrTokenType.CUSTOMER_STATIC,
          isActive: true,
        },
      });
    });

    await this.auditService.log({
      actorId,
      action: isInitial ? 'CUSTOMER_QR_ISSUED' : 'CUSTOMER_QR_REISSUED',
      entityType: 'QrToken',
      entityId: created.id,
      metadata: { customerId },
    });

    return {
      id: created.id,
      tokenType: created.tokenType,
      qrCode: rawCode,
      createdAt: created.createdAt,
    };
  }

  async getOrCreateBranchQr(
    tenantId: string,
    branchId: string,
    actorId: string,
  ) {
    const branch = await this.assertActiveBranchInTenant(tenantId, branchId);

    const existing = await this.prisma.qrToken.findFirst({
      where: {
        tenantId,
        branchId: branch.id,
        tokenType: QrTokenType.BRANCH_STATIC,
        isActive: true,
        revokedAt: null,
      },
    });

    if (existing && existing.tokenCiphertext) {
      return {
        id: existing.id,
        branchId: branch.id,
        cafeId: branch.cafeId,
        tokenType: existing.tokenType,
        qrCode: decryptToken(existing.tokenCiphertext, this.encryptionKey),
        createdAt: existing.createdAt,
      };
    }

    return this.reissueBranchQr(tenantId, branch.id, actorId, true);
  }

  async reissueBranchQr(
    tenantId: string,
    branchId: string,
    actorId: string,
    isInitial = false,
  ) {
    const branch = await this.assertActiveBranchInTenant(tenantId, branchId);

    const rawCode = `br_${generateSecureToken(24)}`;
    const tokenHash = sha256(rawCode);
    const tokenCiphertext = encryptToken(rawCode, this.encryptionKey);

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.qrToken.updateMany({
        where: {
          tenantId,
          branchId: branch.id,
          tokenType: QrTokenType.BRANCH_STATIC,
          isActive: true,
          revokedAt: null,
        },
        data: {
          isActive: false,
          revokedAt: new Date(),
          revokedById: actorId,
        },
      });

      return tx.qrToken.create({
        data: {
          tenantId,
          branchId: branch.id,
          tokenHash,
          tokenCiphertext,
          tokenType: QrTokenType.BRANCH_STATIC,
          isActive: true,
        },
      });
    });

    await this.auditService.log({
      tenantId,
      actorId,
      action: isInitial ? 'BRANCH_QR_ISSUED' : 'BRANCH_QR_REISSUED',
      entityType: 'QrToken',
      entityId: created.id,
      metadata: { branchId: branch.id, cafeId: branch.cafeId },
    });

    return {
      id: created.id,
      branchId: branch.id,
      cafeId: branch.cafeId,
      tokenType: created.tokenType,
      qrCode: rawCode,
      createdAt: created.createdAt,
    };
  }

  async revokeBranchQr(tenantId: string, branchId: string, actorId: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId, deletedAt: null },
      select: { id: true, cafeId: true },
    });
    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    const result = await this.prisma.qrToken.updateMany({
      where: {
        tenantId,
        branchId: branch.id,
        tokenType: QrTokenType.BRANCH_STATIC,
        isActive: true,
        revokedAt: null,
      },
      data: {
        isActive: false,
        revokedAt: new Date(),
        revokedById: actorId,
      },
    });

    await this.auditService.log({
      tenantId,
      actorId,
      action: 'BRANCH_QR_REVOKED',
      entityType: 'Branch',
      entityId: branch.id,
      metadata: { revokedCount: result.count },
    });

    return { revoked: result.count > 0, branchId: branch.id };
  }

  async resolveBranchQrOrThrow(qrCode: string) {
    const tokenHash = sha256(qrCode.trim());
    const token = await this.prisma.qrToken.findUnique({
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
      !token ||
      token.tokenType !== QrTokenType.BRANCH_STATIC ||
      !token.isActive ||
      token.revokedAt ||
      !token.branch ||
      token.branch.deletedAt
    ) {
      throw new BadRequestException('Invalid or inactive QR code');
    }

    const branch = token.branch;
    const cafe = branch.cafe;
    const tenant = cafe.tenant;

    if (
      branch.status !== BranchStatus.ACTIVE ||
      cafe.deletedAt ||
      cafe.status !== CafeStatus.ACTIVE ||
      tenant.deletedAt ||
      (tenant.status !== TenantStatus.ACTIVE &&
        tenant.status !== TenantStatus.TRIAL)
    ) {
      throw new ForbiddenException('Branch or cafe is currently inactive');
    }

    return { token, branch, cafe, tenant };
  }

  async resolveCustomerQrForCashier(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    dto: ResolveCustomerQrDto,
  ) {
    const branch = await this.assertActiveBranchInTenant(
      tenantId,
      dto.branchId,
    );

    if (
      actor.platformRole !== PlatformRole.SUPER_ADMIN &&
      staffRole === TenantRole.CASHIER &&
      staffBranchId &&
      staffBranchId !== branch.id
    ) {
      throw new ForbiddenException(
        'Cashier is not authorized to operate at this branch',
      );
    }

    const customer = await this.resolveCustomerByQrOrThrow(dto.qrCode);

    const [membership, pendingVisit] = await Promise.all([
      this.prisma.membership.findUnique({
        where: {
          cafeId_customerId: {
            cafeId: branch.cafeId,
            customerId: customer.id,
          },
        },
        select: {
          id: true,
          membershipNumber: true,
          status: true,
          joinedAt: true,
        },
      }),
      this.prisma.customerVisit.findFirst({
        where: {
          tenantId,
          branchId: branch.id,
          customerId: customer.id,
          status: VisitStatus.PENDING_CONFIRMATION,
          expiresAt: { gt: new Date() },
        },
        select: {
          id: true,
          status: true,
          initiatedAt: true,
          expiresAt: true,
        },
      }),
    ]);

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      action: 'CUSTOMER_QR_RESOLVED',
      entityType: 'User',
      entityId: customer.id,
      metadata: { branchId: branch.id, hasPendingVisit: Boolean(pendingVisit) },
    });

    return {
      customer: {
        id: customer.id,
        fullName: customer.fullName,
      },
      membership,
      pendingVisit,
    };
  }

  async resolveCustomerByQrOrThrow(qrCode: string) {
    const tokenHash = sha256(qrCode.trim());
    const token = await this.prisma.qrToken.findUnique({
      where: { tokenHash },
      include: {
        customer: {
          select: {
            id: true,
            fullName: true,
            status: true,
            deletedAt: true,
          },
        },
      },
    });

    // Generic error to avoid leaking whether an arbitrary QR belongs to any customer
    if (
      !token ||
      token.tokenType !== QrTokenType.CUSTOMER_STATIC ||
      !token.isActive ||
      token.revokedAt ||
      !token.customer ||
      token.customer.deletedAt ||
      token.customer.status !== UserStatus.ACTIVE
    ) {
      throw new BadRequestException('Invalid or inactive QR code');
    }

    return token.customer;
  }

  private async assertActiveBranchInTenant(tenantId: string, branchId: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId, deletedAt: null },
      include: { cafe: true },
    });

    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    if (
      branch.status !== BranchStatus.ACTIVE ||
      branch.cafe.deletedAt ||
      branch.cafe.status !== CafeStatus.ACTIVE
    ) {
      throw new ForbiddenException('Branch or cafe is currently inactive');
    }

    return branch;
  }
}
