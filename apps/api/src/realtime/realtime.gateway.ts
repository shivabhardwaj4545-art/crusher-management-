import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import { createAdapter } from "@socket.io/redis-adapter";
import jwt from "jsonwebtoken";
import pino from "pino";
import { Server, Socket } from "socket.io";
import { AuthenticatedUser } from "../auth/auth.guard";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";

const logger = pino({ level: process.env.LOG_LEVEL ?? "info" });

function parseCookieValue(cookieHeader: string | undefined, name: string) {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split("; ");
  for (const part of parts) {
    if (part.startsWith(`${name}=`)) {
      return decodeURIComponent(part.slice(name.length + 1));
    }
  }
  return undefined;
}

@WebSocketGateway({
  cors: {
    origin: (process.env.CORS_ALLOWED_ORIGINS ?? "http://localhost:3000")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    credentials: true,
  },
  maxHttpBufferSize: 16_384,
  pingTimeout: 20_000,
  pingInterval: 25_000,
})
export class RealtimeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server!: Server;

  private eventTimestamps = new Map<string, number[]>();

  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService
  ) {}

  afterInit(server: Server) {
    const pair = this.redis.createPubSubPair();
    if (pair) {
      server.adapter(createAdapter(pair.pubClient, pair.subClient));
      logger.info("Socket.IO Redis adapter attached");
    } else {
      logger.warn("Socket.IO running in single-instance mode (Redis unavailable)");
    }
  }

  async handleConnection(client: Socket) {
    try {
      const token =
        parseCookieValue(client.handshake.headers.cookie, "aikodx_access") ??
        (typeof client.handshake.auth?.token === "string"
          ? client.handshake.auth.token
          : undefined);

      if (!token) {
        client.disconnect(true);
        return;
      }

      const secret = process.env.JWT_ACCESS_SECRET;
      if (!secret) {
        client.disconnect(true);
        return;
      }

      const user = jwt.verify(token, secret) as AuthenticatedUser;
      if (!user.userId || !user.organizationId || !user.jti) {
        client.disconnect(true);
        return;
      }

      const revoked = await this.redis.get(
        RedisService.revokedSessionKey(user.jti)
      );
      if (revoked === "1") {
        client.disconnect(true);
        return;
      }

      client.data.user = user;

      // Server-assigned rooms ONLY
      const rooms = [
        `org:${user.organizationId}`,
        `org:${user.organizationId}:user:${user.userId}`,
      ];

      const assignments = await this.prisma
        .runInTenantTransaction(user.organizationId, (tx) =>
          tx.userRoleAssignment.findMany({
            where: { organizationId: user.organizationId, userId: user.userId },
            select: { departmentId: true, branchId: true },
          })
        )
        .catch(() => []);

      for (const a of assignments) {
        if (a.departmentId) {
          rooms.push(`org:${user.organizationId}:dept:${a.departmentId}`);
        }
        if (a.branchId) {
          rooms.push(`org:${user.organizationId}:branch:${a.branchId}`);
        }
      }

      await client.join(rooms);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    this.eventTimestamps.delete(client.id);
  }

  /** Reject any client attempt to join arbitrary rooms */
  @SubscribeMessage("join_room")
  handleArbitraryRoomAttempt(client: Socket) {
    if (!this.allowSocketEvent(client.id)) {
      client.disconnect(true);
      return;
    }
    client.emit("error", {
      code: "FORBIDDEN_ROOM_JOIN",
      message: "Rooms are server-assigned only",
    });
  }

  emitToRoom(room: string, event: string, payload: Record<string, unknown>) {
    if (!this.server) return;
    this.server.to(room).emit(event, payload);
  }

  private allowSocketEvent(socketId: string): boolean {
    const now = Date.now();
    const recent = (this.eventTimestamps.get(socketId) ?? []).filter(
      (t) => now - t < 10_000
    );
    if (recent.length >= 20) return false;
    recent.push(now);
    this.eventTimestamps.set(socketId, recent);
    return true;
  }
}
