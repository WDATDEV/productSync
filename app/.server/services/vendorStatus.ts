import type { VendorId } from "../../shared/vendors";
import { resolveFourOverConfig, resolveSanmarConfig } from "./settingsService";

/** Whether a vendor can run, plus *names* of missing settings — never values. */
export async function vendorConfigStatus(vendor: VendorId): Promise<{ configured: boolean; issues: string[] }> {
  const result = vendor === "fourover" ? await resolveFourOverConfig() : await resolveSanmarConfig();
  return { configured: result.ok, issues: result.issues };
}
