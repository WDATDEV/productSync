import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pantoneToRgba } from "chromonym";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {Map<string, string> | null} */
let pantoneHexIndex = null;

const CHART_FILES = [
  "pantoneSolidCoated.json",
  "pantoneSolidUncoated.json",
  "pantonePSolidCoated.json",
  "pantonePSolidUncoated.json",
  "pantoneColorBridgeCoated.json",
  "pantoneColorBridgeUncoated.json",
  "pantoneSolidCoated2024.json",
  "sanmarPmsHexOverrides.json",
];

/** Built-in neutrals / high-frequency codes (approx sRGB). */
const MANUAL_PMS_HEX = {
  "BLACK C": "#2D2926",
  "BLACK 6 C": "#101820",
  "BLACK 7 C": "#3D3935",
  "BLACK 7 U": "#3D3935",
  "BLACK 7 CP": "#3D3935",
  "PROCESS BLACK C": "#231F20",
  "WHITE C": "#FFFFFF",
  "COOL GRAY 1 C": "#D9D9D6",
  "COOL GRAY 2 C": "#C7C8CA",
  "COOL GRAY 3 C": "#C1C6C8",
  "COOL GRAY 4 C": "#BBBCBC",
  "COOL GRAY 5 C": "#B1B3B3",
  "COOL GRAY 6 C": "#A7A8AA",
  "COOL GRAY 7 C": "#97999B",
  "COOL GRAY 8 C": "#888B8D",
  "COOL GRAY 9 C": "#75787B",
  "COOL GRAY 10 C": "#63666A",
  "COOL GRAY 11 C": "#53565A",
  "WARM GRAY 1 C": "#D7D2CB",
  "WARM GRAY 2 C": "#CBC4BC",
  "WARM GRAY 3 C": "#BFB8AF",
  "WARM GRAY 4 C": "#B6ADA5",
  "WARM GRAY 5 C": "#ACA39A",
  "WARM GRAY 6 C": "#A59C94",
  "WARM GRAY 7 C": "#968C83",
  "WARM GRAY 8 C": "#8C8279",
  "WARM GRAY 9 C": "#83786F",
  "WARM GRAY 10 C": "#796E65",
  "WARM GRAY 11 C": "#6E6259",
};

/**
 * When SanMar has no PMS_COLOR, map common COLOR_NAME values to hex.
 * Keys are uppercased exact names (primary token before "/").
 */
const COLOR_NAME_HEX = {
  WHITE: "#FFFFFF",
  "BRIGHT WHITE": "#FFFFFF",
  "VINTAGE WHITE": "#F5F0E6",
  "FAIRLY WHITE": "#F7F4EF",
  "OFF WHITE": "#F8F4EC",
  "WHITE SAND": "#E8E0D5",
  BLACK: "#2D2926",
  NAVY: "#00205B",
  "SAFETY YELLOW": "#EED202",
  "SAFETY ORANGE": "#FF6700",
  "BRITE LIME": "#C7EA46",
  "BRITE ORANGE": "#FF6A00",
  "BRIGHT YELLOW": "#FFE135",
  DUST: "#C2B9A8",
  DARKSTONE: "#5C5346",
  DEEPSTONE: "#4A453F",
  STONEWASH: "#8B8C7A",
  SUPERIOR: "#4A5568",
  "SILVER TAN": "#C5B9A5",
  "HEATHER DUST": "#C9BDB0",
  "HEATHER MUSTARD": "#C4A35A",
  "SOFT MINT": "#A8D5C5",
  "COBALT BLUE": "#0047AB",
  "ECHO STEEL": "#6E7F80",
  "I LIKE YOU BLUE": "#5B8FA8",
  "CHARTER BLUE": "#1B4F72",
  FOREST: "#0B3D2E",
  "FRESH WATER BLUE": "#4A90A4",
  "HERB GREEN": "#6B8E4E",
  TAN: "#D2B48C",
  MUSTARD: "#E1AD01",
  "SOLID ATHLETIC GREY": "#9A9B9C",
  "SOLID ATHLETIC GRAY": "#9A9B9C",
  "REMADE GRAY HEATHER": "#8B8D8F",
  "SALVAGED NAVY HEATHER": "#3A4658",
  "HEATHERED BROWN": "#8B6914",
  "AQUA HEATHER": "#7FBEBE",
  CHARCOAL: "#36454F",
  "SPORT GREY": "#B0B7BC",
  "DARK HEATHER": "#4A4F54",
  ASH: "#D3D3D3",
  NATURAL: "#E8DCC8",
  RED: "#C8102E",
  ROYAL: "#1D428A",
  ORANGE: "#E34E35",
  "DARK GREEN": "#004438",
  "MIDNIGHT HEATHER": "#53565A",
  "NAVY BLAZER": "#00205B",
  "VINTAGE NAVY": "#1B2838",
  "VINTAGE PORT": "#5C2E2E",
  "HEATHER SAGE": "#8A9A7B",
  "HEATHER GREY": "#B0B0B0",
  "HEATHER GRAY": "#B0B0B0",
  "OATMEAL HEATHER": "#D6C6B0",
  "WINDSOR GREY": "#6D7275",
  "WINDSOR GRAY": "#6D7275",
  "RED DUCK BROWN": "#6B3A2A",
  RAINFOREST: "#0B5C3B",
  ORCHID: "#DA70D6",
  "HEATHER ORCHID": "#C99BC4",
  "SOLID WHITE BLEND": "#FFFFFF",
  "SALTWATER BLUE": "#5B9AA9",
  STEEL: "#71797E",
  "MUSTARD TRIBLEND": "#D4A017",
  "CLUB GREEN": "#00694E",
  "SOLID WHITE TRIBLEND": "#FFFFFF",
  "PALE VANILLA": "#F3E5AB",
  "SAFETY GREEN": "#67B346",
  "MILITARY GREEN": "#4B5320",
  OLIVE: "#556B2F",
  "HEATHER AUTUMN": "#C47B4A",
  "HEATHER LAPIS": "#26619C",
  "HEATHER PRISM BLUE": "#6B8CAE",
  "HEATHER PRISM NATURAL": "#D2C4B0",
  "HEATHER SAND DUNE": "#C2B280",
  "HEATHER CANVAS RED": "#B33A3A",
  "HEATHER MAGENTA": "#C050A0",
  "HEATHER BLUE LAGOON": "#4F8F9B",
  "HEATHERED CHARCOAL": "#4A4E51",
  "LIGHT SHADOW GREY HEATHER": "#B8B8B8",
  "LIGHT SHADOW GRAY HEATHER": "#B8B8B8",
  "LIGHT BLUE": "#ADD8E6",
  "ACTION GREEN": "#3B7A57",
  "ECO TRUE CURRANT": "#6E1E3A",
  "FORESTRY GREEN": "#2D5A3D",
  "CARBON HEATHER": "#555555",
  "REGATTA BLUE": "#1F4E79",
  "BRIGHT ORANGE": "#FF6A00",
  BANANA: "#FFE135",
  "OXFORD GREY": "#8395A7",
  "OXFORD GRAY": "#8395A7",
  STONE: "#ABA293",
  "DESERT SUN": "#D2691E",
  "ASH GREY": "#B2BEB5",
  "ASH GRAY": "#B2BEB5",
  AUTUMN: "#C47B4A",
  "DARK OLIVE": "#556B2F",
  LILAC: "#C8A2C8",
};

export function normalizeHex(value) {
  const raw = String(value || "").trim();
  const m = raw.match(/^#?([0-9A-Fa-f]{6})$/);
  if (!m) return "";
  return `#${m[1].toUpperCase()}`;
}

export function normalizePmsKey(raw) {
  let s = String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/^PANTONE\s+/, "")
    .replace(/^PMS\s+/, "")
    .replace(/\s+/g, " ")
    .replace(/\bGREY\b/g, "GRAY");

  // "11C" / "COOL GRAY 11C" / "7500CP" / "5UP" → spaced finish codes
  s = s.replace(/\s*(CP|UP)$/i, " $1");
  s = s.replace(/(\d)(CP|UP)$/i, "$1 $2");
  s = s.replace(/(\d)([CU])$/i, "$1 $2");
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

/**
 * Candidate PMS keys to try, including finish fallbacks (CP→C, UP→U, U→C).
 * @param {string} raw
 * @returns {string[]}
 */
export function pmsLookupCandidates(raw) {
  const key = normalizePmsKey(raw);
  if (!key) return [];

  const out = new Set([key]);
  const compact = key.replace(/ /g, "");
  out.add(compact);

  // SanMar shorthand / typos → standard Pantone names
  const aliases = {
    "11 C": ["COOL GRAY 11 C"],
    "021 C": ["ORANGE 021 C", "021 C"],
    "0021 C": ["ORANGE 021 C", "021 C"],
    HEATHER: [],
    CLEAR: [],
    "NTR BLACK C": ["BLACK C", "PROCESS BLACK C"],
    "WASHED BLACK 6 U": ["BLACK 6 U", "BLACK 6 C"],
    "BLACK 419 CP": ["BLACK C", "419 C", "BLACK 7 CP"],
    "C00L GRAY 10 C": ["COOL GRAY 10 C"],
    "C00L GREY 10 C": ["COOL GRAY 10 C"],
  };
  // CG7C / CG 10 C → Cool Gray
  const cg = key.match(/^CG\s*(\d+)\s*(C|U|CP|UP)?$/);
  if (cg) {
    const finish = cg[2] ? normalizePmsKey(cg[2]) : "C";
    out.add(`COOL GRAY ${cg[1]} ${finish}`.replace(/\s+/g, " ").trim());
    out.add(`COOL GRAY ${cg[1]} C`);
  }
  for (const a of aliases[key] || []) out.add(a);

  const finishMatch = key.match(/^(.*)\s+(CP|UP|C|U|PC|W)$/);
  if (finishMatch) {
    const base = finishMatch[1].trim();
    const finish = finishMatch[2];
    out.add(`${base} ${finish}`);
    out.add(`${base}${finish}`);
    if (finish === "CP" || finish === "PC") {
      out.add(`${base} C`);
      out.add(`${base}C`);
    }
    if (finish === "UP") {
      out.add(`${base} U`);
      out.add(`${base}U`);
      out.add(`${base} C`);
      out.add(`${base}C`);
    }
    if (finish === "U" || finish === "W") {
      out.add(`${base} C`);
      out.add(`${base}C`);
    }
    // Leading zeros: 0631 C → 631 C
    if (/^0+\d/.test(base)) {
      const stripped = base.replace(/^0+/, "");
      out.add(`${stripped} ${finish === "PC" ? "C" : finish}`);
      out.add(`${stripped} C`);
      out.add(`${stripped}C`);
    }
  }

  // Numeric-only with missing finish → try C then U
  if (/^[\d.]+$/.test(key)) {
    out.add(`${key} C`);
    out.add(`${key} U`);
    out.add(`${key}C`);
  }

  // Leading-zero whole codes: 0631C already spaced to 0631 C above
  if (/^0+\d+\s+[CU]/.test(key)) {
    const stripped = key.replace(/^0+/, "");
    out.add(stripped);
    out.add(stripped.replace(/ /g, ""));
  }

  return [...out].filter(Boolean);
}

function indexChartRow(index, row) {
  const hex = normalizeHex(row.hex || row.HEX || row.color);
  if (!hex) return;
  const names = [row.name, row.label, row.code, row.pantone].filter(Boolean);
  for (const name of names) {
    const key = normalizePmsKey(String(name).replace(/-/g, " "));
    if (!key) continue;
    if (!index.has(key)) index.set(key, hex);
    const compact = key.replace(/ /g, "");
    if (!index.has(compact)) index.set(compact, hex);
  }
}

function loadJsonFile(fileName) {
  const filePath = path.join(__dirname, fileName);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function loadPantoneIndex() {
  if (pantoneHexIndex) return pantoneHexIndex;
  pantoneHexIndex = new Map();

  for (const fileName of CHART_FILES) {
    const data = loadJsonFile(fileName);
    if (!data) continue;
    if (Array.isArray(data)) {
      for (const row of data) indexChartRow(pantoneHexIndex, row);
    } else if (data && typeof data === "object") {
      // overrides map: { "2325 C": "#......", ... } or { "2325C": { hex } }
      for (const [k, v] of Object.entries(data)) {
        const hex = normalizeHex(typeof v === "string" ? v : v?.hex);
        if (!hex) continue;
        const key = normalizePmsKey(k);
        pantoneHexIndex.set(key, hex);
        pantoneHexIndex.set(key.replace(/ /g, ""), hex);
      }
    }
  }

  for (const [key, hex] of Object.entries(MANUAL_PMS_HEX)) {
    pantoneHexIndex.set(normalizePmsKey(key), normalizeHex(hex));
  }

  return pantoneHexIndex;
}

function chromonymHex(pms) {
  for (const code of pmsLookupCandidates(pms)) {
    const attempts = [code, `PANTONE ${code}`, code.replace(/ /g, "")];
    for (const attempt of attempts) {
      try {
        const { r, g, b } = pantoneToRgba(attempt);
        return normalizeHex(
          `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`,
        );
      } catch {
        /* try next */
      }
    }
  }
  return "";
}

/**
 * Convert SanMar PMS_COLOR to #RRGGBB.
 * @param {unknown} pmsColor
 * @returns {string}
 */
export function pmsToHex(pmsColor) {
  const raw = String(pmsColor || "").trim();
  if (!raw) return "";

  const already = normalizeHex(raw);
  if (already) return already;

  const index = loadPantoneIndex();
  for (const candidate of pmsLookupCandidates(raw)) {
    if (index.has(candidate)) return index.get(candidate);
    const compact = candidate.replace(/ /g, "");
    if (index.has(compact)) return index.get(compact);
  }

  return chromonymHex(raw);
}

/**
 * Fallback hex from COLOR_NAME when PMS is missing/unresolved.
 * Uses full name, then primary token before "/".
 * @param {unknown} colorName
 * @returns {string}
 */
export function colorNameToHex(colorName) {
  const raw = String(colorName || "").trim();
  if (!raw) return "";

  const already = normalizeHex(raw);
  if (already) return already;

  const upper = raw.toUpperCase();
  if (COLOR_NAME_HEX[upper]) return COLOR_NAME_HEX[upper];

  const primary = upper.split("/")[0].trim();
  if (COLOR_NAME_HEX[primary]) return COLOR_NAME_HEX[primary];

  // Strip common modifiers
  const stripped = primary
    .replace(/\bHEATHER\b/g, "")
    .replace(/\bREFLECTIVE\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (stripped && COLOR_NAME_HEX[stripped]) return COLOR_NAME_HEX[stripped];

  return "";
}

/**
 * Resolve best hex for a variant: PMS chart → color-name fallback.
 * @param {{ pmsColor?: unknown, colorName?: unknown }} member
 * @returns {string}
 */
export function resolveColorHex(member = {}) {
  return pmsToHex(member.pmsColor) || colorNameToHex(member.colorName) || "";
}

/**
 * Build unique Shopify Color option values: `Color Name - #RRGGBB`.
 * Mutates members' colorValue in place.
 * @param {Array<{ colorName?: string, colorValue?: string, pmsColor?: string }>} members
 */
export function applyHexColorOptionValues(members) {
  const byName = new Map();
  for (const member of members || []) {
    const name = String(member.colorName || member.colorValue || "").trim() || "Default";
    if (byName.has(name)) continue;
    byName.set(name, { name, hex: resolveColorHex(member) });
  }

  const used = new Set();
  /** @type {Map<string, string>} */
  const valueByName = new Map();
  for (const { name, hex } of byName.values()) {
    let value = hex ? `${name} - ${hex}` : name;
    if (used.has(value)) value = `${name} (${hex || "color"})`;
    used.add(value);
    valueByName.set(name, value);
  }

  for (const member of members || []) {
    const name = String(member.colorName || member.colorValue || "").trim() || "Default";
    member.colorValue = valueByName.get(name) || name;
    member.pmsHex = resolveColorHex(member);
  }

  return members;
}

/** Test helper — clear cached index after chart/override changes. */
export function resetColorIndexCache() {
  pantoneHexIndex = null;
}
