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
    XDG_CACHE_HOME: "/tmp/.cache",
    npm_config_cache: "/tmp/.npm",
    PRISMA_HIDE_UPDATE_MESSAGE: "1",
  };

  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      console.log(`[api] Syncing database schema (attempt ${attempt}/5)...`);
      execFileSync(
        prismaBin,
        ["db", "push", "--skip-generate", `--schema=${schemaPath}`],
        { stdio: "inherit", env: childEnv, cwd: apiDir }
      );
      break;
    } catch (err) {
      if (attempt === 5) throw err;
      console.warn("[api] Database not ready yet, retrying in 3s...");
      await sleep(3000);
    }
  }

  if (fs.existsSync(migrationsDir)) {
    const dirs = fs
      .readdirSync(migrationsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();

    const chunks = [];
    for (const dir of dirs) {
      const sqlFile = path.join(migrationsDir, dir, "migration.sql");
      if (fs.existsSync(sqlFile)) {
        chunks.push(`-- ${dir}\n${fs.readFileSync(sqlFile, "utf8")}\n`);
      }
    }

    if (chunks.length > 0) {
      const bundlePath = "/tmp/aikodx_rls_migrations.sql";
      fs.writeFileSync(bundlePath, chunks.join("\n"), "utf8");
      console.log(
        `[api] Applying ${chunks.length} idempotent RLS/migration scripts...`
      );
      execFileSync(
        prismaBin,
        ["db", "execute", `--schema=${schemaPath}`, `--file=${bundlePath}`],
        { stdio: "inherit", env: childEnv, cwd: apiDir }
      );
    }
  }
}

await syncDatabase();
require(path.join(apiDir, "dist", "main.js"));
