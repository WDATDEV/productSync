import type { SyncJob } from "@prisma/client";
import type { VendorId } from "../../shared/vendors";
import { catalogRepository } from "../repositories/catalogRepository";
import type { JobOptions } from "../repositories/jobRepository";
import { writeFamily } from "../shopify/catalogWriter";
import { addProductsToCollection } from "../shopify/collections";
import { ensureProductSchema } from "../shopify/schema";
import { loadStoreContext } from "../shopify/storeContext";
import { createShopifyClient } from "../shopify/transport";
import type { JobReporter } from "./jobReporter";
import { pruneStaleSharedMappings, runPushPreflight } from "./preflight";

const BATCH = 25;
/** Stop early when Shopify keeps rejecting writes (scopes, auth, outage) instead of failing 3,000 times. */
const MAX_CONSECUTIVE_FAILURES = 10;

export async function runPush(job: SyncJob, options: JobOptions, reporter: JobReporter) {
  const vendor = job.vendor as VendorId;
  const snapshot = await catalogRepository.listHashes(vendor);
  if (snapshot.length === 0) throw new Error("No catalog in the dashboard yet — run “Fetch catalog” first.");

  const hashByKey = new Map(snapshot.map((r) => [r.familyKey, r.hash]));
  let keys = options.familyKeys.length ? options.familyKeys.filter((k) => hashByKey.has(k)) : snapshot.map((r) => r.familyKey);
  if (options.limit) keys = keys.slice(0, options.limit);

  const client = await createShopifyClient(job.shop);
  const ctx = await loadStoreContext(client);
  if (!ctx.locationId) reporter.log("warn", "No active Shopify location found — inventory will not be set.");

  for (const warning of await runPushPreflight(client)) reporter.log("warn", warning);
  const schema = await ensureProductSchema(client, vendor, options.dryRun);
  if (schema.created.length) reporter.log("info", `Metafield schema: ${options.dryRun ? "" : "created "}${schema.created.join(", ")}`);
  for (const warning of schema.warnings) reporter.log("warn", warning);
  ctx.skipMetafieldKeys = schema.conflictingKeys;
  const pruned = await pruneStaleSharedMappings(client);
  if (pruned) reporter.log("info", `Forgot ${pruned} cached metaobject/file id(s) that no longer exist in Shopify.`);

  reporter.log("info", `${options.dryRun ? "Dry run: planning" : "Syncing"} ${keys.length} ${vendor} products to Shopify…`);
  reporter.set({ total: keys.length, processed: 0 });
  await reporter.flush(true);

  const byCollection = new Map<string, string[]>();
  let consecutiveFailures = 0;

  for (let i = 0; i < keys.length; i += BATCH) {
    const families = await catalogRepository.loadFamilies(vendor, keys.slice(i, i + BATCH));
    for (const family of families) {
      await reporter.checkpoint();
      try {
        const res = await writeFamily(ctx, family, hashByKey.get(family.familyKey)!, options);
        consecutiveFailures = 0;
        if (res.action === "created") reporter.increment("created");
        else if (res.action === "updated") reporter.increment("updated");
        else if (res.action === "unchanged") reporter.increment("unchanged");
        else reporter.increment(res.action === "skipped" ? "skipped" : "failed");
        if (res.action !== "unchanged") {
          reporter.log(res.action === "skipped" ? "warn" : "info", `${res.action.toUpperCase()} ${family.title} — ${res.message}`);
        }
        for (const w of res.warnings.slice(0, 3)) reporter.log("warn", `  ${family.familyKey}: ${w}`);
        if (res.collectionId && res.productId && !options.dryRun && res.action !== "unchanged") {
          const list = byCollection.get(res.collectionId) ?? [];
          list.push(res.productId);
          byCollection.set(res.collectionId, list);
        }
      } catch (error) {
        consecutiveFailures += 1;
        reporter.increment("failed");
        reporter.log("error", `FAILED ${family.title} (${family.familyKey}): ${(error as Error).message}`);
        if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          throw new Error(`Stopped after ${MAX_CONSECUTIVE_FAILURES} consecutive failures — last: ${(error as Error).message}`);
        }
      }
      reporter.increment("processed");
    }
  }

  for (const [collectionId, productIds] of byCollection) {
    const problems = await addProductsToCollection(ctx, collectionId, productIds);
    for (const p of problems) reporter.log("warn", `Collection ${collectionId}: ${p}`);
  }
  reporter.log("info", options.dryRun ? "Dry run finished — nothing was written to Shopify." : "Shopify sync finished.");
  await reporter.flush(true);
}
