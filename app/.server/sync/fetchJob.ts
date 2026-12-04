import type { VendorId } from "../../shared/vendors";
import { catalogRepository } from "../repositories/catalogRepository";
import type { JobOptions } from "../repositories/jobRepository";
import { getAdapter } from "../vendors/registry";
import type { JobReporter } from "./jobReporter";
import { reconcileFamilyKeys } from "./reconcile";

/** A fetch that returns far fewer products than last time is treated as a vendor outage. */
const MIN_RATIO_OF_PREVIOUS = 0.5;

export async function runFetch(shop: string, vendor: VendorId, options: JobOptions, reporter: JobReporter) {
  const adapter = getAdapter(vendor);
  reporter.log("info", `Fetching ${vendor} catalog…`);

  const families = await adapter.fetchCatalog({
    log: (level, message) => reporter.log(level, message),
    progress: (done, total) => {
      reporter.set({ processed: done, total });
      void reporter.flush();
    },
    isCancelled: () => reporter.cancelled,
    useLocalFiles: options.useLocalFiles,
  });
  await reporter.checkpoint();

  const previous = await catalogRepository.count(vendor);
  if (families.length === 0 || (previous > 0 && families.length < previous * MIN_RATIO_OF_PREVIOUS && !options.force)) {
    throw new Error(
      `Fetched ${families.length} products but the dashboard has ${previous}. Refusing to replace the catalog ` +
        `(possible vendor outage). Re-run with "force" if the drop is expected.`,
    );
  }

  await reconcileFamilyKeys(shop, vendor, families, (m) => reporter.log("info", m));

  reporter.log("info", `Saving ${families.length} products to the dashboard…`);
  reporter.set({ total: families.length, processed: 0 });
  const { removed } = await catalogRepository.replaceSnapshot(vendor, families, (done) => {
    reporter.set({ processed: done });
    void reporter.flush();
  });
  reporter.log("info", `Catalog saved (${families.length} products${removed ? `, ${removed} no longer offered by the vendor` : ""}).`);
  await reporter.flush(true);
}
