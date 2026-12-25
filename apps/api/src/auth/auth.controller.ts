import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { randomBytes } from "crypto";
import { Request, Response } from "express";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { AuthenticatedUser, AuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { CsrfGuard } from "./csrf.guard";
import { LoginDto, MfaVerifyDto, UpdateCredentialsDto } from "./dto/auth.dto";

@Controller("api/v1/auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post("login")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Header("Cache-Control", "private, no-store")
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request & { requestId?: string },
    @Res({ passthrough: true }) res: Response
  ) {
    const result = await this.authService.login(
      dto.email,
      dto.password,
      dto.mfaCode,
      {
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
        requestId: req.requestId,
      }
    );

    if (result.mfaRequired) {
      return { mfaRequired: true };
    }

    this.setAuthCookies(res, result.accessToken, result.refreshToken);
    return { mfaRequired: false, user: result.user };
  }

  @Post("refresh")
  @UseGuards(CsrfGuard)
  @Header("Cache-Control", "private, no-store")
  async refresh(
    @Req() req: Request & { requestId?: string },
    @Res({ passthrough: true }) res: Response
  ) {
    const refreshToken = req.cookies?.aikodx_refresh;
    if (!refreshToken) {
      throw new UnauthorizedException("Missing refresh cookie");
    }

    const rotated = await this.authService.refresh(refreshToken, {
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"],
      requestId: req.requestId,
    });

    this.setAuthCookies(res, rotated.accessToken, rotated.refreshToken);
    return { refreshed: true };
  }

  @Post("logout")
  @UseGuards(AuthGuard, CsrfGuard)
  @Header("Cache-Control", "private, no-store")
  async logout(
    @Req() req: Request & { user: AuthenticatedUser; requestId?: string },
    @Res({ passthrough: true }) res: Response
  ) {
    await this.authService.logout(req.user, {
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"],
      requestId: req.requestId,
    });

    res.clearCookie("aikodx_access");
    res.clearCookie("aikodx_refresh");
    res.clearCookie("aikodx_csrf");
    return { loggedOut: true };
  }

  @Get("me")
  @UseGuards(AuthGuard)
  @Header("Cache-Control", "private, no-store")
  async me(@Req() req: Request & { user: AuthenticatedUser }) {
    const user = await this.authService.getProfile(req.user);
    return { user };
  }

  @Get("sessions")
  @UseGuards(AuthGuard, PermissionsGuard)
  @RequirePermission("sessions", "read")
  @Header("Cache-Control", "private, no-store")
  sessions(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.authService.listSessions(req.user);
  }

  @Delete("sessions/:id")
  @UseGuards(AuthGuard, CsrfGuard, PermissionsGuard)
  @RequirePermission("sessions", "manage")
  @Header("Cache-Control", "private, no-store")
  revokeSession(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.authService.revokeSessionById(req.user, id);
  }

  @Post("mfa/setup")
  @UseGuards(AuthGuard, CsrfGuard)
  @Header("Cache-Control", "private, no-store")
  setupMfa(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.authService.setupMfa(req.user);
  }

  @Post("mfa/enable")
  @UseGuards(AuthGuard, CsrfGuard)
  @Header("Cache-Control", "private, no-store")
  enableMfa(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: MfaVerifyDto
  ) {
    return this.authService.enableMfa(req.user, dto.code);
  }

  @Patch("credentials")
  @UseGuards(AuthGuard, CsrfGuard)
  @Header("Cache-Control", "private, no-store")
  async updateCredentials(
    @Req() req: Request & { user: AuthenticatedUser; requestId?: string },
    @Body() dto: UpdateCredentialsDto,
    @Res({ passthrough: true }) res: Response
  ) {
    const result = await this.authService.updateOwnCredentials(req.user, dto, {
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"],
      requestId: req.requestId,
    });
    this.setAuthCookies(res, result.accessToken, result.refreshToken);
    return { updated: true, user: result.user };
  }

  private setAuthCookies(
    res: Response,
    accessToken: string,
    refreshToken: string
  ) {
    const isProd = process.env.NODE_ENV === "production";
    const csrfToken = randomBytes(24).toString("hex");

    res.cookie("aikodx_access", accessToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: "lax",
      maxAge: 15 * 60 * 1000,
      path: "/",
    });

    res.cookie("aikodx_refresh", refreshToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/api/v1/auth",
    });

    // Double-submit CSRF cookie (readable by JS to send in X-CSRF-Token header)
    res.cookie("aikodx_csrf", csrfToken, {
      httpOnly: false,
      secure: isProd,
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/",
    });
  }
}
