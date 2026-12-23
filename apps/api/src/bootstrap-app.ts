import { VersioningType, type INestApplication } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import type { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import { AllExceptionsFilter } from "./common/all-exceptions.filter";
import { AppError } from "./common/app-error";
import { allowedOrigins } from "./auth/auth.guard";
import { loadEnv } from "./config/env";

/**
 * Wires cross-cutting HTTP behaviour. Shared by main.ts and the integration tests so tests
 * exercise exactly the production pipeline (prefix, versioning, filters, cookies, CSRF).
 */
export function configureApp(app: INestApplication): void {
  const env = loadEnv();
  const express = app as NestExpressApplication;

  if (env.TRUST_PROXY) express.set("trust proxy", 1);
  express.disable("x-powered-by");

  app.setGlobalPrefix("api");
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: "1" });
  app.useGlobalFilters(new AllExceptionsFilter());

  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
  app.use(cookieParser());

  const origins = allowedOrigins(env);
  // Browsers only: reject unsafe cross-origin requests from origins we do not serve. Requests
  // without an Origin header (mobile apps, curl, server-to-server) are authenticated by bearer token.
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    const unsafe = !["GET", "HEAD", "OPTIONS"].includes(req.method);
    if (unsafe && origin && !origins.has(origin)) return next(AppError.forbidden("CSRF_REJECTED", "Origin not allowed"));
    next();
  });
  app.enableCors({
    origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => cb(null, !origin || origins.has(origin)),
    credentials: true,
    allowedHeaders: ["content-type", "authorization", "x-peopleos-client", "x-request-id"],
    exposedHeaders: ["x-request-id"],
    maxAge: 600,
  });

  express.useBodyParser("json", { limit: "1mb" });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
}
