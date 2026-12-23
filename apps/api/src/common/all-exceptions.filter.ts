import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import { ThrottlerException } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { ZodError } from "zod";
import { AppError } from "./app-error";

/**
 * Single place that turns every failure into the documented error envelope
 * `{ error: { code, message, details?, requestId? } }`. Unknown errors are logged with their
 * stack but returned as an opaque 500 so internals never leak to clients.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger("Exceptions");

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();
    const requestId = (req as Request & { id?: string }).id ?? (req.headers["x-request-id"] as string | undefined);

    const { status, code, message, details } = this.normalise(exception);
    if (status >= 500) {
      this.logger.error({ requestId, err: exception }, `${req.method} ${req.originalUrl} -> ${status}`);
    }
    res.status(status).json({ error: { code, message, details, requestId } });
  }

  private normalise(e: unknown): { status: number; code: string; message: string; details?: unknown } {
    if (e instanceof AppError) {
      const body = e.getResponse() as { code: string; message: string; details?: unknown };
      return { status: e.getStatus(), code: body.code, message: body.message, details: body.details };
    }
    if (e instanceof ZodError) {
      return {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: "VALIDATION_FAILED",
        message: "The request contains invalid data",
        details: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      };
    }
    if (e instanceof ThrottlerException) {
      return { status: HttpStatus.TOO_MANY_REQUESTS, code: "RATE_LIMITED", message: "Too many requests. Try again shortly." };
    }
    if (isPrismaKnownError(e)) {
      if (e.code === "P2002") {
        return { status: HttpStatus.CONFLICT, code: "ALREADY_EXISTS", message: "A record with the same unique value already exists" };
      }
      if (e.code === "P2025") return { status: HttpStatus.NOT_FOUND, code: "NOT_FOUND", message: "Record not found" };
      if (e.code === "P2003") {
        return { status: HttpStatus.CONFLICT, code: "REFERENCE_CONFLICT", message: "The record is referenced by or references missing data" };
      }
    }
    if (e instanceof HttpException) {
      const status = e.getStatus();
      const body = e.getResponse();
      const message = typeof body === "string" ? body : ((body as { message?: string }).message ?? e.message);
      const codeByStatus: Record<number, string> = {
        400: "BAD_REQUEST",
        401: "UNAUTHENTICATED",
        403: "FORBIDDEN",
        404: "NOT_FOUND",
        405: "METHOD_NOT_ALLOWED",
        413: "PAYLOAD_TOO_LARGE",
      };
      return { status, code: codeByStatus[status] ?? "HTTP_ERROR", message: Array.isArray(message) ? message.join("; ") : message };
    }
    return { status: HttpStatus.INTERNAL_SERVER_ERROR, code: "INTERNAL_ERROR", message: "An unexpected error occurred" };
  }
}

/** Structural check: avoids depending on the Prisma runtime class identity across bundles. */
function isPrismaKnownError(e: unknown): e is { name: string; code: string } {
  return typeof e === "object" && e !== null && (e as { name?: string }).name === "PrismaClientKnownRequestError" && typeof (e as { code?: unknown }).code === "string";
}