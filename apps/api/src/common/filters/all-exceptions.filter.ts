import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import { Request, Response } from "express";
import pino from "pino";

const logger = pino({ level: process.env.LOG_LEVEL ?? "info" });

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request & { requestId?: string }>();

    const isDbUnavailable =
      exception instanceof Error &&
      (exception.name === "PrismaClientInitializationError" ||
        exception.message.includes("Environment variable not found: DATABASE_URL") ||
        exception.message.includes("Can't reach database server"));

    const status = isDbUnavailable
      ? HttpStatus.SERVICE_UNAVAILABLE
      : exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const message = isDbUnavailable
      ? "Database not connected. Configure DATABASE_URL in .env and run Prisma migrations + seed."
      : exception instanceof HttpException
        ? exception.getResponse()
        : "Internal server error";

    logger.error({
      requestId: request.requestId,
      method: request.method,
      path: request.url,
      status,
      err:
        exception instanceof Error
          ? { name: exception.name, message: exception.message }
          : undefined,
    });

    response
      .status(status)
      .setHeader("Cache-Control", "private, no-store")
      .json({
        statusCode: status,
        requestId: request.requestId ?? null,
        timestamp: new Date().toISOString(),
        message:
          status === HttpStatus.INTERNAL_SERVER_ERROR
            ? "Internal server error"
            : message,
      });
  }
}
