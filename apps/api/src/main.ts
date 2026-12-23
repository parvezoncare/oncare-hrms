import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { Logger } from "nestjs-pino";
import { AppModule } from "./app.module";
import { configureApp } from "./bootstrap-app";
import { loadEnv } from "./config/env";

async function main() {
  const env = loadEnv();
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  configureApp(app);
  await app.listen(env.API_PORT, "0.0.0.0");
  app.get(Logger).log(`Oncare HRMS API listening on :${env.API_PORT} (${env.NODE_ENV})`);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
