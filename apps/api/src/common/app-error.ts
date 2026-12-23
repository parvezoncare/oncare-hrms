import { HttpException, HttpStatus } from "@nestjs/common";

/** Application error with a stable machine-readable code for clients. */
export class AppError extends HttpException {
  constructor(
    public readonly code: string,
    message: string,
    status: HttpStatus,
    public readonly details?: unknown,
  ) {
    super({ code, message, details }, status);
  }

  static badRequest(code: string, message: string, details?: unknown) {
    return new AppError(code, message, HttpStatus.BAD_REQUEST, details);
  }
  static unauthorized(code = "UNAUTHENTICATED", message = "Authentication required") {
    return new AppError(code, message, HttpStatus.UNAUTHORIZED);
  }
  static forbidden(code = "FORBIDDEN", message = "You do not have permission to perform this action") {
    return new AppError(code, message, HttpStatus.FORBIDDEN);
  }
  static notFound(what = "Resource") {
    return new AppError("NOT_FOUND", `${what} not found`, HttpStatus.NOT_FOUND);
  }
  static conflict(code: string, message: string, details?: unknown) {
    return new AppError(code, message, HttpStatus.CONFLICT, details);
  }
  static locked(message: string, details?: unknown) {
    return new AppError("ACCOUNT_LOCKED", message, HttpStatus.LOCKED, details);
  }
}
