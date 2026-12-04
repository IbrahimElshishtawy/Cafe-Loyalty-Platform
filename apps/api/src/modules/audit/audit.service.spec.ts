import { AuditService, sanitizeAuditMetadata } from './audit.service';

describe('AuditService & Metadata Sanitization', () => {
  const mockPrisma = {
    auditLog: {
      create: jest.fn(),
    },
  };

  let service: AuditService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuditService(mockPrisma as any);
  });

  it('redacts passwords, tokens, secrets, cookies, and nested sensitive keys', () => {
    const sanitized = sanitizeAuditMetadata({
      reason: 'Policy violation',
      password: 'plain-password',
      refreshToken: 'rt-secret-123',
      nested: {
        qrSecret: 'super-secret',
        authorization: 'Bearer abc',
        safeCount: 42,
      },
    }) as Record<string, any>;

    expect(sanitized.reason).toBe('Policy violation');
    expect(sanitized.password).toBe('[REDACTED]');
    expect(sanitized.refreshToken).toBe('[REDACTED]');
    expect(sanitized.nested.qrSecret).toBe('[REDACTED]');
    expect(sanitized.nested.authorization).toBe('[REDACTED]');
    expect(sanitized.nested.safeCount).toBe(42);
  });

  it('handles circular references safely while redacting nested secrets', () => {
    const circular: Record<string, any> = {
      reason: 'Failure test',
      apiKey: 'secret-key',
    };
    circular.self = circular;

    const sanitized = sanitizeAuditMetadata(circular) as Record<string, any>;
    expect(sanitized.reason).toBe('Failure test');
    expect(sanitized.apiKey).toBe('[REDACTED]');
    expect(sanitized.self).toBe('[CIRCULAR]');
  });

  it('persists actorRole, status, and sanitized metadata via log and logInTx', async () => {
    mockPrisma.auditLog.create.mockResolvedValue({ id: 'log-1' });

    await service.log({
      tenantId: 'tenant-1',
      actorId: 'admin-1',
      actorRole: 'SUPER_ADMIN',
      action: 'PLATFORM_TENANT_SUSPENDED',
      entityType: 'Tenant',
      entityId: 'tenant-1',
      status: 'SUCCESS',
      metadata: { reason: 'Non-payment', accessToken: 'should-redact' },
    });

    expect(mockPrisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        actorId: 'admin-1',
        actorRole: 'SUPER_ADMIN',
        action: 'PLATFORM_TENANT_SUSPENDED',
        entityType: 'Tenant',
        entityId: 'tenant-1',
        status: 'SUCCESS',
        metadata: { reason: 'Non-payment', accessToken: '[REDACTED]' },
      }),
    });

    const tx = { auditLog: { create: jest.fn().mockResolvedValue({ id: 'log-2' }) } };
    await service.logInTx(tx as any, {
      actorId: 'admin-1',
      actorRole: 'SUPER_ADMIN',
      action: 'PLATFORM_CAFE_SUSPENDED',
      entityType: 'Cafe',
      entityId: 'cafe-1',
    });

    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  });
});
