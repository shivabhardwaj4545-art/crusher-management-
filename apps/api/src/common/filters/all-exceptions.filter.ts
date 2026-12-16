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

    const prismaCode =
      typeof (exception as { code?: unknown })?.code === "string"
        ? (exception as { code: string }).code
        : undefined;

    const isDbUnavailable =
      exception instanceof Error &&
      (exception.name === "PrismaClientInitializationError" ||
        exception.message.includes("Environment variable not found: DATABASE_URL") ||
        exception.message.includes("Can't reach database server"));

    const isSchemaMismatch = prismaCode === "P2021" || prismaCode === "P2022";
    const isUniqueConflict = prismaCode === "P2002";
    const isForeignKeyError = prismaCode === "P2003";
    const isPrismaValidation =
      exception instanceof Error &&
      exception.name === "PrismaClientValidationError";

    let status: number;
    let message: string | object;

    if (isDbUnavailable) {
      status = HttpStatus.SERVICE_UNAVAILABLE;
      message =
        "Database not connected. Configure DATABASE_URL in .env and run Prisma migrations + seed.";
    } else if (isSchemaMismatch) {
      status = HttpStatus.SERVICE_UNAVAILABLE;
      message =
        "Database schema is out of date. Restart the API or run Prisma db push + migrations.";
    } else if (isUniqueConflict) {
      status = HttpStatus.CONFLICT;
      message = "A record with that unique code or value already exists.";
    } else if (isForeignKeyError) {
      status = HttpStatus.BAD_REQUEST;
      message = "Referenced record does not exist or cannot be linked.";
    } else if (isPrismaValidation) {
      status = HttpStatus.BAD_REQUEST;
      message = "Invalid request data for database operation.";
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      message = exception.getResponse();
    } else {
      status = HttpStatus.INTERNAL_SERVER_ERROR;
      message = "Internal server error";
    }

    logger.error({
      requestId: request.requestId,
      method: request.method,
      path: request.url,
      status,
      prismaCode,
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
        message,
      });
  }
}
