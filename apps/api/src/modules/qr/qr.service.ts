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
  Prisma,
  QrTokenType,
  TenantRole,
  TenantStatus,
  UserStatus,
  VisitStatus,
} from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { StaffAuthorizationService } from '../../common/services/staff-authorization.service';
import {
  decryptTokenWithKeyring,
  encryptTokenVersioned,
  generateSecureToken,
  sha256,
} from '../../common/utilities/crypto.util';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ResolveCustomerQrDto } from './dto/qr.dto';

const WEAK_KEY_PATTERNS = [
  'change-me',
  'dev-',
  'example',
  'placeholder',
  'default',
  '12345678',
  'password',
];

export function resolveAndValidateQrEncryptionKey(
  rawKey: string | undefined,
  nodeEnv: string | undefined,
): string {
  const key = rawKey?.trim() ?? '';
  const isProd = (nodeEnv ?? 'development').toLowerCase() === 'production';

  if (!key) {
    throw new Error(
      'QR_ENCRYPTION_KEY environment variable is required and has no fallback.',
    );
  }

  if (key.length < 32) {
    throw new Error(
      'QR_ENCRYPTION_KEY must be at least 32 characters long.',
    );
  }

  const uniqueChars = new Set(key).size;
  if (isProd) {
    if (uniqueChars < 12) {
      throw new Error(
        'QR_ENCRYPTION_KEY does not meet minimum entropy requirements for production (at least 12 distinct characters).',
      );
    }
    const lower = key.toLowerCase();
    if (WEAK_KEY_PATTERNS.some((pattern) => lower.includes(pattern))) {
      throw new Error(
        'QR_ENCRYPTION_KEY appears to be a weak or placeholder value and is forbidden in production.',
      );
    }
  }

  return key;
}

export function buildQrKeyring(
  activeKeyId: string | undefined,
  activeKey: string,
  previousKeysRaw: string | undefined,
): { activeKeyId: string; keyring: Map<string, string> } {
  const keyId = activeKeyId?.trim() || 'v1';
  const keyring = new Map<string, string>([[keyId, activeKey]]);

  if (previousKeysRaw?.trim()) {
    const entries = previousKeysRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    entries.forEach((entry, idx) => {
      const sep = entry.indexOf(':');
      if (sep > 0) {
        const prevId = entry.slice(0, sep).trim();
        const prevSecret = entry.slice(sep + 1).trim();
        if (prevId && prevSecret && !keyring.has(prevId)) {
          keyring.set(prevId, prevSecret);
        }
      } else {
        keyring.set(`prev_${idx + 1}`, entry);
      }
    });
  }

  return { activeKeyId: keyId, keyring };
}

@Injectable()
export class QrService {
  private readonly encryptionKey: string;
  private readonly activeKeyId: string;
  private readonly keyring: Map<string, string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly staffAuth: StaffAuthorizationService,
    private readonly auditService: AuditService,
  ) {
    this.encryptionKey = resolveAndValidateQrEncryptionKey(
      this.configService.get<string>('QR_ENCRYPTION_KEY'),
      this.configService.get<string>('NODE_ENV'),
    );
    const { activeKeyId, keyring } = buildQrKeyring(
      this.configService.get<string>('QR_ENCRYPTION_KEY_ID'),
      this.encryptionKey,
      this.configService.get<string>('QR_ENCRYPTION_KEYS_PREVIOUS'),
    );
    this.activeKeyId = activeKeyId;
    this.keyring = keyring;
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
        qrCode: decryptTokenWithKeyring(existing.tokenCiphertext, this.keyring),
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
    const tokenCiphertext = encryptTokenVersioned(
      rawCode,
      this.activeKeyId,
      this.encryptionKey,
    );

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

  /**
   * Creates the initial BRANCH_STATIC QR inside an authorized branch-creation transaction.
   */
  async issueInitialBranchQrInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
  ) {
    const rawCode = `br_${generateSecureToken(24)}`;
    const tokenHash = sha256(rawCode);
    const tokenCiphertext = encryptTokenVersioned(
      rawCode,
      this.activeKeyId,
      this.encryptionKey,
    );

    return tx.qrToken.create({
      data: {
        tenantId,
        branchId,
        tokenHash,
        tokenCiphertext,
        tokenType: QrTokenType.BRANCH_STATIC,
        isActive: true,
      },
    });
  }

  /**
   * Strictly read-only retrieval of the active branch static QR (AUD-005).
   * Never creates or reissues a QR code; returns 404 if missing or revoked.
   */
  async getBranchQr(
    tenantId: string,
    branchId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
  ) {
    const branch = await this.staffAuth.assertBranchAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      branchId,
    );

    const existing = await this.prisma.qrToken.findFirst({
      where: {
        tenantId,
        branchId: branch.id,
        tokenType: QrTokenType.BRANCH_STATIC,
        isActive: true,
        revokedAt: null,
      },
    });

    if (!existing || !existing.tokenCiphertext) {
      throw new NotFoundException(
        'No active QR code found for this branch. An owner or manager must issue or reissue one.',
      );
    }

    return {
      id: existing.id,
      branchId: branch.id,
      cafeId: branch.cafeId,
      cafePublicCode: branch.cafe.publicCode,
      branchPublicCode: branch.publicCode,
      publicCheckinPath:
        branch.cafe.publicCode && branch.publicCode
          ? `/c/${branch.cafe.publicCode}/${branch.publicCode}`
          : null,
      tokenType: existing.tokenType,
      qrCode: decryptTokenWithKeyring(existing.tokenCiphertext, this.keyring),
      createdAt: existing.createdAt,
    };
  }

  async reissueBranchQr(
    tenantId: string,
    branchId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    isInitial = false,
  ) {
    const branch = await this.staffAuth.assertBranchAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      branchId,
    );

    const rawCode = `br_${generateSecureToken(24)}`;
    const tokenHash = sha256(rawCode);
    const tokenCiphertext = encryptTokenVersioned(
      rawCode,
      this.activeKeyId,
      this.encryptionKey,
    );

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
          revokedById: actor.id,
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
      actorId: actor.id,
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

  async revokeBranchQr(
    tenantId: string,
    branchId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
  ) {
    const branch = await this.staffAuth.assertBranchAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      branchId,
      { requireActive: false },
    );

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
        revokedById: actor.id,
      },
    });

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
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
    const branch = await this.staffAuth.assertBranchAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      dto.branchId,
    );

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
}
