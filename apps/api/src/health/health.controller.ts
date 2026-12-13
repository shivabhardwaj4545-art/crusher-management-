import { Controller, Get, Header } from "@nestjs/common";

@Controller("api/v1/health")
export class HealthController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  liveness() {
    return {
      status: "ok",
      service: "aikodx-api",
      timestamp: new Date().toISOString(),
    };
  }

  @Get("ready")
  @Header("Cache-Control", "private, no-store")
  readiness() {
    return {
      status: "ready",
      service: "aikodx-api",
      timestamp: new Date().toISOString(),
    };
  }
}
