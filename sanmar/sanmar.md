# SanMar → Shopify architecture

This folder is a **1:1 layer copy** of [`../4over-sync/4over.md`](../4over-sync/4over.md). Same command / client / domain / store / config / utils split. Only the **source and product model** change.

Do **not** merge SanMar styles with 4over print families.

---

## What this sync does

SanMar is an **apparel** catalog (SFTP CSVs). Each `STYLE#` is one product. The sync:

1. Distinct `CATEGORY_NAME` values → Shopify **custom collections**
2. Groups EPDD rows by `STYLE#` into **one Shopify product** (Color × Size variants)
3. SKU = `UNIQUE_KEY`; inventory = SanMarPI/DIP if present, else EPDD `QTY`; price = `PIECE_PRICE`
4. Shopify inventory is **updated on every sync** (create and re-sync), unlike 4over
5. Title = exact `PRODUCT_TITLE`; vendor = `MILL`
6. Identity metafields + Product Details pills when the CSV has real values
7. Images prefer SDL `*_URL` columns (merged onto EPDD by `UNIQUE_KEY`)

### Color options / swatches

- Shopify **Color** option value = `Color Name - #HEX` (e.g. `Midnight Heather - #53565A`)
- Hex resolution order:
  1. SanMar `PMS_COLOR` via Pantone charts (solid/uncoated/bridge + 2024 Lab→hex) + finish aliases (`CP`→`C`, `CG8C`→Cool Gray 8, etc.)
  2. `sanmarPmsHexOverrides.json` for odd SanMar codes
  3. `COLOR_NAME` fallbacks when PMS is blank (White, Safety Yellow, Navy, …)
- When no hex can be resolved, plain `COLOR_NAME` is kept
- Gap report: `npm run tools:color-gaps` → `data/reports/color-hex-gaps.json`
- **Per-color swatch upload is disabled** — sync does not add new variant featured images
- **Existing variant featured images are kept** (and re-linked after Color option renames)
- Gallery images on create still skip SanMar placeholder / 404 URLs
- PDP can use hex from `Name - #HEX` option values for color circles when variant images are absent

Re-sync with `SANMAR_MAX_FAMILIES_PER_RUN=all` to refresh hex color option values across the catalog.

---

```
scripts/sanmar/                          ↔  scripts/4over-sync/
├── sanmar.md                            ↔  4over.md
├── package.json                         ↔  same npm script names
├── .env.example                         ↔  SANMAR_* instead of FOUROVER_*
├── .gitignore
│
├── data/                                ↔  same artifact names
│   ├── mapping.json
│   ├── productFamilies.json
│   ├── familyGroupingWarnings.json
│   └── lastSyncedFamilies.json
│
├── exports/
│   ├── synced-products-*.csv            ↔  Shopify-shaped export
│   └── sanmar-source-raw-*.csv          ↔  fourOver-api-raw-*.csv
│
└── src/
    ├── commands/                        ↔  same files, SanMar source
    │   ├── index.js
    │   ├── syncCategories.js
    │   ├── syncProducts.js
    │   ├── buildProductCatalog.js
    │   ├── fetchProductDetails.js
    │   ├── previewOneProduct.js         ← pass STYLE# not product_uuid
    │   ├── ensureMetafieldSchema.js
    │   ├── exportSyncedProductsCsv.js
    │   ├── exportSanmarCsv.js           ↔  exportFourOverApiCsv.js
    │   └── deleteSyncedProducts.js
    │
    ├── clients/
    │   ├── sanmarClient.js              ↔  fourOverClient.js (CSV, not HTTP)
    │   ├── shopifyTransport.js
    │   ├── shopifyProducts.js           ← vendor SanMar; qty from QTY
    │   ├── shopifyCollections.js
    │   ├── shopifyMetaobjects.js        ← mill / style / category pills
    │   └── shopifyMetafieldDefinitions.js
    │
    ├── domain/
    │   ├── familyGrouping.js            ← STYLE#; Color × Size members
    │   └── pricing.js                   ← PIECE_PRICE + QTY (no runsize)
    │
    ├── store/mappingStore.js
    ├── config/config.js + rateLimitConfig.js
    └── utils/concurrency.js + csv.js    ← csv.js is SanMar-only
```

Ad-hoc inspect helpers live in `src/tools/` (not the sync pipeline):

| Tool | File |
|---|---|
| CSV schema inspector | `src/tools/inspectCsv.js` |
| One STYLE# dump | `src/tools/fetchProduct.js` |
| Image URL check | `src/tools/productImages.js` |
| Spec PDF probe | `src/tools/productPdfs.js` |
| Image column audit | `src/tools/auditImages.js` |
| EPDD vs SDL compare | `src/tools/compareFiles.js` |
| CDN prefix probe | `src/tools/probeImagePrefix.js` |
| Title overlap vs 4over | `src/tools/matchFourOverTitles.js` |

---

## File-to-file map (4over → SanMar)

| 4over | SanMar | Difference |
|---|---|---|
| `fourOverClient.js` | `sanmarClient.js` | Local EPDD+SDL instead of signed REST |
| `familyGrouping.js` | same path | Family key = `style_{STYLE#}`; variants Color+Size |
| `pricing.js` | same path | `PIECE_PRICE` / `QTY`, no runsize table |
| `exportFourOverApiCsv.js` | `exportSanmarCsv.js` | Re-read CSV source, not HTTP |
| `shopifyProducts.js` | same path | Inventory from row `QTY`; barcode = GTIN |
| `shopifyMetaobjects.js` | same path | mill, style_number, category — not stock/coating |
| Everything else | same relative path | Same job |

---

## Layers (same as 4over)

```mermaid
flowchart TB
  subgraph cli [commands]
    index[index.js]
    cats[syncCategories.js]
    prods[syncProducts.js]
    catalog[buildProductCatalog.js]
  end
  subgraph io [clients]
    sm[sanmarClient.js]
    shop[shopifyProducts.js]
    mo[shopifyMetaobjects.js]
  end
  subgraph domain [domain]
    group[familyGrouping.js]
    price[pricing.js]
  end
  subgraph persist [store]
    map[mappingStore.js]
  end
  index --> cats
  index --> prods
  prods --> catalog
  catalog --> sm
  catalog --> group
  group --> price
  cats --> sm
  cats --> persist
  prods --> shop
  prods --> mo
  prods --> persist
```

---

## Shopify product shape (SanMar)

| Shopify | Source |
|---|---|
| Title | **Exact** `PRODUCT_TITLE` from EPDD/SDL — no clean-title rewrite (4over strips size/coating; SanMar does not) |
| Vendor | `MILL` |
| Type | `CATEGORY_NAME` |
| Options | Color, Size |
| Variant SKU | `UNIQUE_KEY` |
| Variant price | `PIECE_PRICE` |
| Inventory | PI/DIP overlay if present, else EPDD `QTY` — written to Shopify on create **and** update |
| `custom.mill` / `style_number` / `category_name` / … | Only if CSV has a real value |
| `custom.product_details` / `item_details` | Same pill/bullet pattern as 4over |

---

## npm scripts (same names as 4over)

| Script | File |
|---|---|
| `sync` | `src/commands/index.js` |
| `sync:products` | `--products-only` |
| `sync:categories` | `--categories-only` |
| `products:details` | `fetchProductDetails.js` |
| `products:build-catalog` | `buildProductCatalog.js` |
| `products:export-csv` | `exportSyncedProductsCsv.js` |
| `products:export-source-csv` | `exportSanmarCsv.js` |
| `products:ensure-metafields` | `ensureMetafieldSchema.js` |
| `products:delete-synced` | `deleteSyncedProducts.js` |

Catalog preview (no Shopify keys):

```powershell
$env:SANMAR_LISTING_FETCH_LIMIT='1000'
$env:SANMAR_RANDOM_SAMPLE='10'
npm run products:build-catalog
node src/commands/previewOneProduct.js 1717
```

---

## Env knobs (parallel to FOUROVER_*)

| 4over | SanMar |
|---|---|
| `FOUROVER_LISTING_FETCH_LIMIT` | `SANMAR_LISTING_FETCH_LIMIT` (max STYLE#s) |
| `FOUROVER_RANDOM_SAMPLE` | `SANMAR_RANDOM_SAMPLE` |
| `FOUROVER_MAX_FAMILIES_PER_RUN` | `SANMAR_MAX_FAMILIES_PER_RUN` |
| `FOUROVER_PILOT_CATEGORY_UUIDS` | `SANMAR_PILOT_STYLES` |
| `FOUROVER_REQUIRE_IDENTITY_METAFIELDS` | `SANMAR_REQUIRE_IDENTITY_METAFIELDS` |
