/** Unit and integration tests (integration specs live in test/ and need the test database). */
module.exports = {
  rootDir: ".",
  testEnvironment: "node",
  testMatch: ["<rootDir>/src/**/*.spec.ts", "<rootDir>/test/**/*.e2e-spec.ts"],
  transform: { "^.+\\.ts$": ["ts-jest", { tsconfig: "<rootDir>/tsconfig.json", diagnostics: false }] },
  setupFiles: ["<rootDir>/test/setup-env.ts"],
  testTimeout: 30000,
};
