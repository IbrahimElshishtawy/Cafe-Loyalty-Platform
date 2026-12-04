// Default high loopback limits for multi-suite E2E runs against shared PostgreSQL throttler storage.
// Suites specifically testing throttling (e.g. AUD-012) override THROTTLE_AUTH_LOGIN_LIMIT explicitly.
process.env.THROTTLE_LIMIT = process.env.THROTTLE_LIMIT || '10000';
process.env.THROTTLE_AUTH_REGISTER_LIMIT =
  process.env.THROTTLE_AUTH_REGISTER_LIMIT || '1000';
process.env.THROTTLE_AUTH_REFRESH_LIMIT =
  process.env.THROTTLE_AUTH_REFRESH_LIMIT || '1000';
