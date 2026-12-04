/**
 * Vendor adapters by id. Imported only by the worker (sync engine) — the web
 * dashboard reads config status from config/env and data from the database,
 * so vendor clients and the SanMar CSV/colour code never load in the web process.
 */
import type { VendorId } from "../../shared/vendors";
import { fourOverAdapter } from "./fourover/adapter";
import { sanmarAdapter } from "./sanmar/adapter";
import type { VendorAdapter } from "./types";

const ADAPTERS: Record<VendorId, VendorAdapter> = {
  fourover: fourOverAdapter,
  sanmar: sanmarAdapter,
};

export function getAdapter(vendor: VendorId): VendorAdapter {
  return ADAPTERS[vendor];
}
