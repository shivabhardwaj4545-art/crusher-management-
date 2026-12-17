import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const apiDir = path.resolve(import.meta.dirname, "..");
const repoRoot = path.resolve(apiDir, "../..");
const schemaPath = path.join(apiDir, "prisma", "schema.prisma");
const migrationsDir = path.join(apiDir, "prisma", "migrations");

function resolvePrismaBin() {
  const candidates = [
    path.join(repoRoot, "node_modules", ".bin", "prisma"),
    path.join(apiDir, "node_modules", ".bin", "prisma"),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function syncDatabase() {
  const dbUrl = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
  if (!dbUrl || process.env.AUTO_DB_SYNC === "false") {
    return;
  }

  const prismaBin = resolvePrismaBin();
  if (!prismaBin) {
    console.warn("[api] Prisma CLI binary not found; skipping auto DB sync.");
    return;
  }

  const childEnv = {
    ...process.env,
    DATABASE_URL: dbUrl,
    HOME: "/tmp",
    TMPDIR: "/tmp",
    XDG_CACHE_HOME: "/tmp/.cache",
    XDG_CONFIG_HOME: "/tmp/.config",
    npm_config_cache: "/tmp/.npm",
    PRISMA_HIDE_UPDATE_MESSAGE: "1",
  };

  let pushed = false;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      console.log(`[api] Syncing database schema (attempt ${attempt}/5)...`);
      execFileSync(
        prismaBin,
        [
          "db",
          "push",
          "--skip-generate",
          "--accept-data-loss",
          `--schema=${schemaPath}`,
        ],
        { stdio: ["ignore", "inherit", "inherit"], env: childEnv, cwd: "/tmp" }
      );
      pushed = true;
      break;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt === 5) {
        console.error("[api] prisma db push did not complete cleanly:", msg);
      } else {
        console.warn("[api] Database sync attempt failed, retrying in 3s...");
        await sleep(3000);
      }
    }
  }

  if (fs.existsSync(migrationsDir)) {
    const dirs = fs
      .readdirSync(migrationsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();

    const files = dirs
      .map((dir) => ({
        dir,
        sqlFile: path.join(migrationsDir, dir, "migration.sql"),
      }))
      .filter((item) => fs.existsSync(item.sqlFile));

    if (files.length > 0) {
      const bundlePath = "/tmp/aikodx_rls_migrations.sql";
      const chunks = files.map(
        ({ dir, sqlFile }) => `-- ${dir}\n${fs.readFileSync(sqlFile, "utf8")}\n`
      );
      fs.writeFileSync(bundlePath, chunks.join("\n"), "utf8");
      console.log(
        `[api] Applying ${files.length} idempotent RLS/migration scripts (db push ok=${pushed})...`
      );
      try {
        execFileSync(
          prismaBin,
          ["db", "execute", `--schema=${schemaPath}`, `--file=${bundlePath}`],
          { stdio: ["ignore", "inherit", "inherit"], env: childEnv, cwd: "/tmp" }
        );
      } catch {
        console.warn(
          "[api] Bundled SQL execution hit an issue; applying scripts individually..."
        );
        for (const { dir, sqlFile } of files) {
          try {
            execFileSync(
              prismaBin,
              ["db", "execute", `--schema=${schemaPath}`, `--file=${sqlFile}`],
              { stdio: ["ignore", "inherit", "inherit"], env: childEnv, cwd: "/tmp" }
            );
          } catch (fileErr) {
            console.warn(
              `[api] Migration script ${dir} skipped/warn:`,
              fileErr instanceof Error ? fileErr.message : String(fileErr)
            );
          }
        }
      }
    }
  }
}

try {
  await syncDatabase();
} catch (err) {
  console.error(
    "[api] Startup DB sync warning (starting API server anyway):",
    err instanceof Error ? err.message : String(err)
  );
}

require(path.join(apiDir, "dist", "main.js"));
