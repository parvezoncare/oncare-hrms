import { Global, Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { ENV, type Env } from "../config/env";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { PasswordResetService } from "./password-reset.service";
import { SessionService } from "./session.service";
import { TokenService } from "./token.service";
import { AuthGuard } from "./auth.guard";

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ENV],
      useFactory: (env: Env) => ({ secret: env.JWT_SECRET }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, SessionService, TokenService, PasswordResetService, AuthGuard],
  exports: [AuthService, SessionService, TokenService, PasswordResetService, AuthGuard],
})
export class AuthModule {}
