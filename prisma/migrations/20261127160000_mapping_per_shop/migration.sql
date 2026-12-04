-- Scope VendorMapping per shop. Existing rows were imported from the old
-- scripts, which all wrote to blue-crown-enterprise.myshopify.com, so they are
-- kept and tagged with that shop (no data loss).
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_VendorMapping" (
    "shop" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "externalKey" TEXT NOT NULL,
    "shopifyId" TEXT NOT NULL,
    "parentKey" TEXT,
    "syncedHash" TEXT,
    "updatedAt" DATETIME NOT NULL,

    PRIMARY KEY ("shop", "vendor", "kind", "externalKey")
);
INSERT INTO "new_VendorMapping" ("shop", "vendor", "kind", "externalKey", "shopifyId", "parentKey", "syncedHash", "updatedAt")
SELECT 'blue-crown-enterprise.myshopify.com', "vendor", "kind", "externalKey", "shopifyId", "parentKey", "syncedHash", "updatedAt" FROM "VendorMapping";
DROP TABLE "VendorMapping";
ALTER TABLE "new_VendorMapping" RENAME TO "VendorMapping";
CREATE INDEX "VendorMapping_shop_vendor_kind_parentKey_idx" ON "VendorMapping"("shop", "vendor", "kind", "parentKey");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
