import type { VendorId } from "../../shared/vendors";
import type { CatalogFamily } from "../domain/catalog";

export interface FetchContext {
  log(level: "info" | "warn" | "error", message: string): void;
  progress(done: number, total: number): void;
  isCancelled(): boolean;
  /** Skip downloading from the vendor and use the files already on disk (e.g. uploaded in the dashboard). */
  useLocalFiles: boolean;
}

/**
 * The contract every vendor implements. Adapters only *read* from the vendor
 * and return normalized families — they never talk to Shopify or the database.
 */
export interface VendorAdapter {
  id: VendorId;
  fetchCatalog(ctx: FetchContext): Promise<CatalogFamily[]>;
}
