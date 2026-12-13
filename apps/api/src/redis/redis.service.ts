import { Injectable, OnModuleDestroy } from "@nestjs/common";
import Redis from "ioredis";
import pino from "pino";

const logger = pino({ level: process.env.LOG_LEVEL ?? "info" });

@Injectable()
export class RedisService implements OnModuleDestroy {
  private client: Redis | null = null;
  private available = false;
  private inflight = new Map<string, Promise<unknown>>();

  constructor() {
    const host = process.env.REDIS_HOST;
    if (!host) {
      logger.warn("REDIS_HOST not configured; running in Redis-degraded mode");
      return;
    }

    this.client = new Redis({
      host,
      port: Number(process.env.REDIS_PORT ?? 6379),
      password: process.env.REDIS_PASSWORD || undefined,
      tls: process.env.REDIS_TLS === "true" ? {} : undefined,
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });

    this.client.on("ready", () => {
      this.available = true;
    });
    this.client.on("error", (err) => {
      this.available = false;
      logger.warn({ err: err.message }, "Redis unavailable; degrading gracefully");
    });

    this.client.connect().catch(() => {
      this.available = false;
    });
  }

  isAvailable(): boolean {
    return this.available && this.client !== null;
  }

  async get(key: string): Promise<string | null> {
    if (!this.isAvailable() || !this.client) return null;
    try {
      return await this.client.get(key);
    } catch {
      return null;
    }
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (!this.isAvailable() || !this.client) return;
    try {
      await this.client.set(key, value, "EX", ttlSeconds);
    } catch {
      // Degrade gracefully
    }
  }

  async del(key: string): Promise<void> {
    if (!this.isAvailable() || !this.client) return;
    try {
      await this.client.del(key);
    } catch {
      // Degrade gracefully
    }
  }

  /**
   * Cache-aside with single-flight coalescing and ±15% jittered TTL
   * to protect against cache stampede. Falls back to loader if Redis is down.
   */
  async getOrSetCache<T>(
    key: string,
    baseTtlSeconds: number,
    loader: () => Promise<T>
  ): Promise<T> {
    const cached = await this.get(key);
    if (cached !== null) {
      try {
        return JSON.parse(cached) as T;
      } catch {
        // Ignore malformed cache
      }
    }

    const existing = this.inflight.get(key);
    if (existing) {
      return existing as Promise<T>;
    }

    const promise = loader()
      .then(async (value) => {
        const jitter = 0.85 + Math.random() * 0.3;
        const ttl = Math.max(5, Math.round(baseTtlSeconds * jitter));
        await this.set(key, JSON.stringify(value), ttl);
        return value;
      })
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, promise);
    return promise;
  }

  createPubSubPair(): { pubClient: Redis; subClient: Redis } | null {
    if (!this.isAvailable() || !this.client) return null;
    const pubClient = this.client.duplicate();
    const subClient = this.client.duplicate();
    return { pubClient, subClient };
  }

  static dashKey(orgId: string, dept: string, filterHash: string): string {
    return `org:${orgId}:dash:${dept}:${filterHash}`;
  }

  static masterKey(orgId: string, type: string): string {
    return `org:${orgId}:master:${type}`;
  }

  static permKey(orgId: string, userId: string): string {
    return `org:${orgId}:perm:${userId}`;
  }

  static idempotencyKey(orgId: string, key: string): string {
    return `idem:${orgId}:${key}`;
  }

  static revokedSessionKey(jti: string): string {
    return `sess:revoked:${jti}`;
  }

  async onModuleDestroy() {
    if (this.client) {
      await this.client.quit().catch(() => {});
    }
  }
}
