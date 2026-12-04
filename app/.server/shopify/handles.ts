/**
 * Deterministic metaobject handles — pure, so scripts can check them against the
 * old mapping files without a database. They match what the original scripts
 * created, so `metaobjectUpsert` reuses existing entries instead of duplicating:
 *   option_group   -> {handleize(name)}-{sha1(values.join("|"))[:10]}
 *   product_detail -> detail-{handleize(label)}-{sha1(`${label}|${value}`)[:10]}
 */
import crypto from "node:crypto";

const sha1 = (s: string) => crypto.createHash("sha1").update(s).digest("hex");

export function handleize(value: string): string {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const optionGroupHandle = (name: string, values: string[]) => handleize(`${name}-${sha1(values.join("|")).slice(0, 10)}`);

export const productDetailHandle = (label: string, value: string) =>
  handleize(`detail-${label}-${sha1(`${label}|${value}`).slice(0, 10)}`);
