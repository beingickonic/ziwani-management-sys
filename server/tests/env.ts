// Runs before each test file. Test configuration only: always the separate test database.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'file:./test.db';
process.env.JWT_SECRET = 'test-only-secret-test-only-secret-0123456789';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';
process.env.LOGIN_LOCK_MINUTES = '15';
process.env.LOGIN_RATE_LIMIT_MAX = '1000';
process.env.REGISTER_RATE_LIMIT_MAX = '1000';
