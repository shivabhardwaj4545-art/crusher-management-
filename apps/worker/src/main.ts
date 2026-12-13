import { Worker, Job } from "bullmq";
import IORedis from "ioredis";
import pino from "pino";

const logger = pino({ level: process.env.LOG_LEVEL ?? "info" });

export const QUEUE_NAMES = [
  "reports",
  "exports",
  "pdf",
  "notifications",
  "scans",
  "backups",
] as const;

async function startWorkers() {
  const connection = new IORedis({
    host: process.env.REDIS_HOST ?? "127.0.0.1",
    port: Number(process.env.REDIS_PORT ?? 6379),
    password: process.env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: null,
  });

  const workers = QUEUE_NAMES.map(
    (queueName) =>
      new Worker(
        queueName,
        async (job: Job) => {
          logger.info(
            { queue: queueName, jobId: job.id, name: job.name },
            "Processing BullMQ job"
          );
          return { processedAt: new Date().toISOString() };
        },
        { connection }
      )
  );

  const shutdown = async () => {
    logger.info("Shutting down BullMQ workers gracefully");
    await Promise.all(workers.map((w) => w.close()));
    await connection.quit();
    process.exit(0);
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  logger.info({ queues: QUEUE_NAMES }, "aiKODX BullMQ worker ready");
}

startWorkers().catch((err) => {
  logger.fatal({ err }, "Worker failed to start");
  process.exit(1);
});
