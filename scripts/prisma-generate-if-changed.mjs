/**
 * Pre-dev step: run `prisma generate` only when prisma/schema.prisma differs
 * from the schema the current client was generated from.
 *
 * Why: on Windows a running worker (`npm run worker`) keeps Prisma's query
 * engine DLL open, so `prisma generate` fails with EPERM when it tries to
 * replace it. The DLL only changes when the Prisma version changes, though —
 * the client code (which is what a schema change updates) is written first.
 * So if the client code is current and the new DLL is byte-identical to the
 * loaded one, the failure is harmless and dev continues.
 */
import { execSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const SOURCE = "prisma/schema.prisma";
const CLIENT_DIR = "node_modules/.prisma/client";
const ENGINE = path.join(CLIENT_DIR, "query_engine-windows.dll.node");

const normalize = (s) => s.replace(/\s+/g, " ").trim();
const sha = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** The schema text the generated client embeds (`inlineSchema` in index.js). */
function generatedSchema() {
  const file = path.join(CLIENT_DIR, "index.js");
  if (!fs.existsSync(file)) return null;
  const match = /"inlineSchema":\s*("(?:[^"\\]|\\.)*")/.exec(fs.readFileSync(file, "utf8"));
  return match ? JSON.parse(match[1]) : null;
}

const isCurrent = () => {
  const embedded = generatedSchema();
  return embedded !== null && normalize(embedded) === normalize(fs.readFileSync(SOURCE, "utf8"));
};

/** Leftover *.tmp engine copies from a failed rename. Returns true if all were identical to the loaded engine. */
function cleanEngineTemps() {
  if (!fs.existsSync(ENGINE)) return false;
  const current = sha(ENGINE);
  let identical = true;
  for (const name of fs.readdirSync(CLIENT_DIR)) {
    if (!name.startsWith("query_engine-windows.dll.node.tmp")) continue;
    const file = path.join(CLIENT_DIR, name);
    if (sha(file) !== current) identical = false;
    fs.rmSync(file, { force: true });
  }
  return identical;
}

if (isCurrent()) {
  console.log("Prisma client is up to date - skipping prisma generate.");
  process.exit(0);
}

try {
  execSync("npx prisma generate", { stdio: "inherit" });
} catch {
  const engineSame = cleanEngineTemps();
  if (isCurrent() && engineSame) {
    console.warn(
      "\nprisma generate updated the client code but couldn't replace the query engine file (a running\n" +
        "worker has it open). The engine is identical, so the client is up to date - continuing.\n" +
        "Restart `npm run worker` so it picks up the new schema.\n",
    );
    process.exit(0);
  }
  console.error(
    "\nprisma generate failed. If the error is EPERM, a running process has the Prisma engine open:\n" +
      "stop `npm run worker` (Ctrl+C), run `npm run dev` again, then restart the worker.\n",
  );
  process.exit(1);
}
