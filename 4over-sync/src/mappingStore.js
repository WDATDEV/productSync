import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FILE_PATH = path.join(__dirname, "..", "data", "mapping.json");

function load() {
  if (!fs.existsSync(FILE_PATH)) {
    return { categories: {}, products: {} };
  }
  return JSON.parse(fs.readFileSync(FILE_PATH, "utf8"));
}

function save(mapping) {
  fs.mkdirSync(path.dirname(FILE_PATH), { recursive: true });
  fs.writeFileSync(FILE_PATH, JSON.stringify(mapping, null, 2));
}

export function getMapping() {
  return load();
}

export function setCategoryMapping(categoryUuid, collectionId) {
  const mapping = load();
  mapping.categories[categoryUuid] = collectionId;
  save(mapping);
}

export function setProductMapping(productUuid, productId) {
  const mapping = load();
  mapping.products[productUuid] = productId;
  save(mapping);
}
