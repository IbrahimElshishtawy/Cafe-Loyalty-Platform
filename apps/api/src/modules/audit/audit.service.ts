import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

export type AuditStatus = 'SUCCESS' | 'FAILURE';

export interface AuditLogInput {
  tenantId?: string | null;
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  status?: AuditStatus;
  metadata?: Prisma.InputJsonValue;
  ipAddress?: string | null;
}

const SENSITIVE_KEY_PATTERN =
  /password|passwd|secret|token|authorization|cookie|hash|credential|apikey|api_key|privatekey|private_key|qr_?payload/i;

export function sanitizeAuditMetadata(
  value: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet(),
): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (depth > 6) {
    return '[TRUNCATED]';
  }
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'object') {
    if (seen.has(value)) {
      return '[CIRCULAR]';
    }
    seen.add(value);
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, 50)
      .map((item) => sanitizeAuditMetadata(item, depth + 1, seen) ?? null);
  }
  if (typeof value === 'object') {
    const result: Record<string, Prisma.InputJsonValue> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        result[key] = '[REDACTED]';
        continue;
      }
      const sanitized = sanitizeAuditMetadata(val, depth + 1, seen);
      if (sanitized !== undefined) {
        result[key] = sanitized;
      }
    }
    return result;
  }
  return String(value);
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  private buildCreateData(input: AuditLogInput): Prisma.AuditLogUncheckedCreateInput {
    const sanitizedMetadata = sanitizeAuditMetadata(input.metadata);
    return {
      tenantId: input.tenantId ?? null,
      actorId: input.actorId ?? null,
      actorRole: input.actorRole ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      status: input.status ?? 'SUCCESS',
      ...(sanitizedMetadata !== undefined ? { metadata: sanitizedMetadata } : {}),
      ipAddress: input.ipAddress ?? null,
    };
  }

  /**
   * Writes an audit record inside an existing Prisma transaction so sensitive
   * administrative mutations and their audit trail commit atomically.
   */
  async logInTx(
    tx: Prisma.TransactionClient,
    input: AuditLogInput,
  ): Promise<void> {
    await tx.auditLog.create({
      data: this.buildCreateData(input),
    });
  }

  async log(input: AuditLogInput): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: this.buildCreateData(input),
      });
    } catch (error) {
      this.logger.warn(
        `Failed to write audit log (${input.action}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
