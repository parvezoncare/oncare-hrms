// Runs before every test file. Points the API at the isolated test database and relaxes rate limits.
import path from "node:path";
import { config } from "dotenv";

config({ path: path.resolve(__dirname, "../../../.env"), quiet: true });

if (!process.env.TEST_MONGODB_URI) {
  throw new Error("TEST_MONGODB_URI is not set. Copy .env.example to .env and start the dev infrastructure.");
}
if (!/peopleos_test/.test(process.env.TEST_MONGODB_URI)) {
  throw new Error("Refusing to run tests: TEST_MONGODB_URI must point at the peopleos_test database.");
}
process.env.NODE_ENV = "test";
process.env.MONGODB_URI = process.env.TEST_MONGODB_URI;
process.env.RATE_LIMIT_PER_MINUTE = "100000";
// The 2-hour gap between punches would make every test wait; the real value is covered by PUNCH_LOCK_SECONDS in env.
process.env.PUNCH_LOCK_SECONDS = "30";
process.env.LOGIN_RATE_LIMIT_PER_MINUTE = "100000";
process.env.LOG_LEVEL = "silent";
