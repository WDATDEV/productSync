/**
 * Absolute inventory updates for vendors that track stock (SanMar).
 * The vendor feed is the source of truth, so the compare-and-swap check is
 * deliberately opted out of with an explicit `changeFromQuantity: null`.
 */
import crypto from "node:crypto";
import type { StoreContext } from "./storeContext";
import { assertNoUserErrors, type UserError } from "./transport";

const INVENTORY_SET = `#graphql
  mutation SyncInventorySet($input: InventorySetQuantitiesInput!, $key: String!) {
    inventorySetQuantities(input: $input) @idempotent(key: $key) {
      userErrors { field message code }
    }
  }
`;

export async function setAvailableQuantities(
  ctx: StoreContext,
  items: { inventoryItemId: string; quantity: number }[],
): Promise<number> {
  if (!ctx.locationId || items.length === 0) return 0;
  let updated = 0;
  for (let i = 0; i < items.length; i += 250) {
    const batch = items.slice(i, i + 250);
    const data = await ctx.client.request<{ inventorySetQuantities: { userErrors: UserError[] } }>(INVENTORY_SET, {
      key: crypto.randomUUID(),
      input: {
        name: "available",
        reason: "correction",
        referenceDocumentUri: "gid://productsync/VendorSync/inventory",
        quantities: batch.map((item) => ({
          inventoryItemId: item.inventoryItemId,
          locationId: ctx.locationId,
          quantity: Math.max(0, Math.floor(item.quantity)),
          changeFromQuantity: null,
        })),
      },
    });
    assertNoUserErrors("inventorySetQuantities", data.inventorySetQuantities.userErrors);
    updated += batch.length;
  }
  return updated;
}
