/**
 * Dev step: run `prisma migrate deploy` only when a migration in
 * prisma/migrations hasn't been applied yet.
 *
 * Why: `migrate deploy` needs the SQLite file to itself and fails with
 * "database is locked" while the worker (`npm run worker`) is running, even
 * when there is nothing to apply. The check below goes through Prisma Client,
 * which waits for locks instead of failing.
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const MIGRATIONS_DIR = "prisma/migrations";

const expected = fs
  .readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(MIGRATIONS_DIR, d.name, "migration.sql")))
  .map((d) => d.name);

async function appliedMigrations() {
  const prisma = new PrismaClient();
  try {
    const rows = await prisma.$queryRaw`
      SELECT migration_name FROM _prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
    return new Set(rows.map((r) => r.migration_name));
  } catch {
    return new Set(); // fresh database: no migrations table yet
  } finally {
    await prisma.$disconnect();
  }
}

const applied = await appliedMigrations();
const pending = expected.filter((name) => !applied.has(name));

if (pending.length === 0) {
  console.log(`All ${expected.length} migrations already applied - skipping prisma migrate deploy.`);
  process.exit(0);
}

console.log(`Applying ${pending.length} pending migration(s): ${pending.join(", ")}`);
try {
  execSync("npx prisma migrate deploy", { stdio: "inherit" });
} catch {
  console.error(
    "\nprisma migrate deploy failed. If the error is \"database is locked\", stop `npm run worker` (Ctrl+C),\n" +
      "run `npm run dev` again so the migration can apply, then restart the worker.\n",
  );
  process.exit(1);
}
