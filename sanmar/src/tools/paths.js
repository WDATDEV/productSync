import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.join(__dirname, "..", "..");
export const DATA_DIR = path.join(ROOT, "data");
export const REPORTS_DIR = path.join(DATA_DIR, "reports");

export function dataFile(name) {
  return path.join(DATA_DIR, name);
}

export function reportFile(name) {
  return path.join(REPORTS_DIR, name);
}
