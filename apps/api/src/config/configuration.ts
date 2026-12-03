const WEAK_SECRET_PATTERNS = [
  'change-me',
  'dev-',
  'example',
  'placeholder',
  'default',
  '12345678',
  'password',
];

export function validateSecretValue(
  name: string,
  rawValue: string | undefined,
  nodeEnv: string | undefined,
): string {
  const value = rawValue?.trim() ?? '';
  const isProd = (nodeEnv ?? 'development').toLowerCase() === 'production';

  if (!value) {
    throw new Error(`${name} environment variable is required and has no fallback.`);
  }

  if (value.length < 32) {
    throw new Error(`${name} must be at least 32 characters long.`);
  }

  if (isProd) {
    const uniqueChars = new Set(value).size;
    if (uniqueChars < 12) {
      throw new Error(
        `${name} does not meet minimum entropy requirements for production (at least 12 distinct characters).`,
      );
    }
    const lower = value.toLowerCase();
    if (WEAK_SECRET_PATTERNS.some((pattern) => lower.includes(pattern))) {
      throw new Error(
        `${name} appears to be a weak or placeholder value and is forbidden in production.`,
      );
    }
  }

  return value;
}

export function validateStartupEnvironment(
  env: Record<string, string | undefined> = process.env,
): void {
  const nodeEnv = env.NODE_ENV ?? 'development';

  if (!env.DATABASE_URL?.trim()) {
    throw new Error('DATABASE_URL environment variable is required.');
  }

  validateSecretValue('JWT_ACCESS_SECRET', env.JWT_ACCESS_SECRET, nodeEnv);
  validateSecretValue('JWT_REFRESH_SECRET', env.JWT_REFRESH_SECRET, nodeEnv);
  validateSecretValue('QR_ENCRYPTION_KEY', env.QR_ENCRYPTION_KEY, nodeEnv);

  if (
    env.JWT_ACCESS_SECRET &&
    env.JWT_REFRESH_SECRET &&
    env.JWT_ACCESS_SECRET.trim() === env.JWT_REFRESH_SECRET.trim() &&
    nodeEnv.toLowerCase() === 'production'
  ) {
    throw new Error(
      'JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct in production.',
    );
  }
}

export default () => ({
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '3000', 10),
  databaseUrl: process.env.DATABASE_URL,
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET,
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshSecret: process.env.JWT_REFRESH_SECRET,
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  },
  throttle: {
    ttl: parseInt(process.env.THROTTLE_TTL_MS || '60000', 10),
    limit: parseInt(process.env.THROTTLE_LIMIT || '100', 10),
  },
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:3001',
});
