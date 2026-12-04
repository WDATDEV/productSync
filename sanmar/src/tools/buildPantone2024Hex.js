/**
 * Convert unofficial 2024 Pantone Solid Coated Lab CSV → hex JSON chart.
 * CSV columns are mislabeled RED/GREEN/BLUE but store Lab L,a,b.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSV_PATH = path.join(__dirname, "..", "domain", "pantoneSolidCoated2024Lab.csv");
const OUT_PATH = path.join(__dirname, "..", "domain", "pantoneSolidCoated2024.json");

function labToRgb(L, a, b) {
  // Lab → XYZ (D65)
  let y = (L + 16) / 116;
  let x = a / 500 + y;
  let z = y - b / 200;

  const fInv = (t) => {
    const t3 = t * t * t;
    return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787;
  };

  x = 0.95047 * fInv(x);
  y = 1.0 * fInv(y);
  z = 1.08883 * fInv(z);

  // XYZ → linear RGB
  let r = x * 3.2406 + y * -1.5372 + z * -0.4986;
  let g = x * -0.9689 + y * 1.8758 + z * 0.0415;
  let bl = x * 0.0557 + y * -0.204 + z * 1.057;

  const gamma = (c) => {
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(Math.max(c, 0), 1 / 2.4) - 0.055;
    return Math.min(255, Math.max(0, Math.round(v * 255)));
  };

  return { r: gamma(r), g: gamma(g), b: gamma(bl) };
}

function toHex({ r, g, b }) {
  return (
    "#" +
    [r, g, b]
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

const text = fs.readFileSync(CSV_PATH, "utf8");
const lines = text.split(/\r?\n/).filter(Boolean);
const rows = [];
for (let i = 1; i < lines.length; i++) {
  const parts = lines[i].split(",");
  if (parts.length < 5) continue;
  const name = parts[0].trim();
  const L = Number(parts[2]);
  const a = Number(parts[3]);
  const b = Number(parts[4]);
  if (!name || !Number.isFinite(L)) continue;
  const rgb = labToRgb(L, a, b);
  const hex = toHex(rgb);
  const label = name.replace(/^PANTONE\s+/i, "").replace(/\s+/g, "-").toLowerCase();
  rows.push({ name, label, hex, lab: { L, a, b } });
}

fs.writeFileSync(OUT_PATH, JSON.stringify(rows, null, 2));
const sample = rows.filter((r) => /2112 C|2252 C|2026 C|4280 C|2325 C/i.test(r.name));
console.log(JSON.stringify({ count: rows.length, out: OUT_PATH, sample }, null, 2));
