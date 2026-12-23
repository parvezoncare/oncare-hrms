import { Inject, Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { ENV, type Env } from "../config/env";
import { AppError } from "../common/app-error";
import { JWT_AUDIENCE_ACCESS, JWT_AUDIENCE_MFA, JWT_ISSUER, MFA_TOKEN_TTL_SECONDS } from "./auth.constants";

export interface AccessClaims {
  sub: string;
  sid: string;
}

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  signAccess(userId: string, sessionId: string): Promise<string> {
    return this.jwt.signAsync(
      { sid: sessionId },
      { subject: userId, issuer: JWT_ISSUER, audience: JWT_AUDIENCE_ACCESS, expiresIn: this.env.ACCESS_TOKEN_TTL_SECONDS, algorithm: "HS256" },
    );
  }

  async verifyAccess(token: string): Promise<AccessClaims> {
    try {
      const p = await this.jwt.verifyAsync<{ sub: string; sid: string }>(token, {
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE_ACCESS,
        algorithms: ["HS256"],
      });
      if (!p.sub || !p.sid) throw new Error("claims");
      return { sub: p.sub, sid: p.sid };
    } catch {
      throw AppError.unauthorized("INVALID_TOKEN", "Session is invalid or has expired");
    }
  }

  /** Short-lived token proving the password step succeeded; only valid at the MFA endpoint. */
  signMfa(userId: string): Promise<string> {
    return this.jwt.signAsync(
      {},
      { subject: userId, issuer: JWT_ISSUER, audience: JWT_AUDIENCE_MFA, expiresIn: MFA_TOKEN_TTL_SECONDS, algorithm: "HS256" },
    );
  }

  async verifyMfa(token: string): Promise<string> {
    try {
      const p = await this.jwt.verifyAsync<{ sub: string }>(token, {
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE_MFA,
        algorithms: ["HS256"],
      });
      if (!p.sub) throw new Error("claims");
      return p.sub;
    } catch {
      throw AppError.unauthorized("INVALID_MFA_TOKEN", "MFA challenge expired. Sign in again.");
    }
  }
}
