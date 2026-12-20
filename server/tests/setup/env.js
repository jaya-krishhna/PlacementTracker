// Test-only environment. Runs before any test file imports src/config/env.js.
// MONGODB_URI here is a placeholder; integration tests connect to their own DB.
process.env.NODE_ENV = 'test';
process.env.PORT = '8080';
process.env.APP_BASE_URL = 'http://localhost:3000';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/placement_tracker_test_placeholder';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-0123456789-abcdefghijklmnop';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-9876543210-qrstuvwxyzabcd';
process.env.LOG_LEVEL = 'silent';
process.env.DEFAULT_TIMEZONE = 'Asia/Kolkata';