// Runs before every test file. Points the API at the isolated test database and relaxes rate limits.
import path from "node:path";
import { config } from "dotenv";

config({ path: path.resolve(__dirname, "../../../.env"), quiet: true });

if (!process.env.TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is not set. Copy .env.example to .env and start the dev infrastructure.");
}
if (!/peopleos_test/.test(process.env.TEST_DATABASE_URL)) {
  throw new Error("Refusing to run tests: TEST_DATABASE_URL must point at the peopleos_test database.");
}
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.RATE_LIMIT_PER_MINUTE = "100000";
process.env.LOGIN_RATE_LIMIT_PER_MINUTE = "100000";
process.env.LOG_LEVEL = "silent";
