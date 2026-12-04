export const rateLimitConfig = {
  sanmar: {
    // CSV reads are local — no HTTP retry. Kept for layer parity with 4over.
    maxRetries: 0,
    baseBackoffMs: 0,
  },
  shopify: {
    maxRetries: 4,
    baseBackoffMs: 500,
    restThrottleMs: 550,
    graphqlThrottleMs: 250,
  },
  productSync: {
    detailFetchConcurrency: 8,
    maxFamiliesPerRun: (() => {
      const raw = process.env.SANMAR_MAX_FAMILIES_PER_RUN;
      if (raw === undefined || raw === "") return 10;
      if (/^(all|none|unlimited|\*)$/i.test(String(raw).trim())) return null;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        throw new Error(`SANMAR_MAX_FAMILIES_PER_RUN must be a number or "all" (got ${JSON.stringify(raw)}).`);
      }
      return n === 0 ? null : n;
    })(),
    listingFetchLimit: process.env.SANMAR_LISTING_FETCH_LIMIT
      ? Number(process.env.SANMAR_LISTING_FETCH_LIMIT)
      : null,
    // Restrict catalog to these STYLE# values (comma-separated).
    pilotStyleNumbers: process.env.SANMAR_PILOT_STYLES
      ? process.env.SANMAR_PILOT_STYLES.split(",").map((s) => s.trim()).filter(Boolean)
      : null,
    randomSampleSize: process.env.SANMAR_RANDOM_SAMPLE ? Number(process.env.SANMAR_RANDOM_SAMPLE) : null,
    skipFamiliesPerRun: (() => {
      const raw = process.env.SANMAR_SKIP_FAMILIES;
      if (raw === undefined || raw === "") return 0;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        throw new Error(`SANMAR_SKIP_FAMILIES must be a number >= 0 (got ${JSON.stringify(raw)}).`);
      }
      return n;
    })(),
    requireIdentityMetafields: ["1", "true", "yes"].includes(
      String(process.env.SANMAR_REQUIRE_IDENTITY_METAFIELDS || "").toLowerCase(),
    ),
  },
  categorySync: {
    maxCategories: null,
  },
};
