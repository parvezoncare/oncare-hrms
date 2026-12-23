import { Controller, Get, Inject, ServiceUnavailableException, VERSION_NEUTRAL } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { Public } from "../common/decorators";
import { PRISMA, type Db } from "../infra/infra.module";

@Public()
@SkipThrottle()
@Controller({ path: "health", version: VERSION_NEUTRAL })
export class HealthController {
  constructor(@Inject(PRISMA) private readonly prisma: Db) {}

  /** Liveness: the process is up. Used by the container orchestrator to decide on restarts. */
  @Get()
  live() {
    return { status: "ok" };
  }

  /** Readiness: dependencies are reachable. Used by the load balancer before routing traffic. */
  @Get("ready")
  async ready() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: "ok", database: "up" };
    } catch {
      throw new ServiceUnavailableException({ status: "unavailable", database: "down" });
    }
  }
}
