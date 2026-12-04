import { resolveFourOverConfig } from "../../services/settingsService";
import { mapLimit } from "../../utils/concurrency";
import type { VendorAdapter } from "../types";
import { createFourOverClient } from "./client";
import { groupFourOverProducts, type FourOverProduct } from "./grouping";

export const fourOverAdapter: VendorAdapter = {
  id: "fourover",

  async fetchCatalog(ctx) {
    const { config, issues } = await resolveFourOverConfig();
    if (!config) throw new Error(`4over is not configured: ${issues.join("; ")}`);
    const client = createFourOverClient(config);

    ctx.log("info", "Listing 4over products…");
    const listings = await client.listProducts(
      (count) => ctx.log("info", `  ${count} listings so far`),
      (invalid) => ctx.log("warn", `${invalid} 4over listing(s) failed validation (malformed UUID or fields) and were skipped.`),
    );
    ctx.log("info", `Found ${listings.length} 4over products. Fetching details + base prices…`);

    let done = 0;
    let failures = 0;
    const products = await mapLimit(
      listings,
      config.FOUROVER_CONCURRENCY,
      async (listing): Promise<FourOverProduct | null> => {
        try {
          const [detail, prices] = await Promise.all([
            client.productDetail(listing.product_uuid),
            client.basePrices(listing.product_uuid),
          ]);
          return { detail, prices };
        } catch (error) {
          failures += 1;
          if (failures <= 20) ctx.log("warn", `${listing.product_code}: ${(error as Error).message}`);
          // A rejected key fails every request — stop instead of hammering the API.
          if ((error as Error).name === "FourOverAuthError" || /rejected the API keys/.test((error as Error).message)) throw error;
          return null;
        } finally {
          done += 1;
          if (done % 50 === 0 || done === listings.length) ctx.progress(done, listings.length);
        }
      },
      () => ctx.isCancelled(),
    );

    if (failures > 0) ctx.log("warn", `${failures} product(s) could not be fetched and were left out.`);
    const { families, warnings } = groupFourOverProducts(products.filter((p): p is FourOverProduct => Boolean(p)));
    const byType = new Map<string, number>();
    for (const w of warnings) byType.set(w.type, (byType.get(w.type) ?? 0) + 1);
    for (const [type, count] of byType) ctx.log("warn", `${count} grouping warning(s): ${type}`);
    ctx.log("info", `Grouped into ${families.length} product families.`);
    return families;
  },
};
