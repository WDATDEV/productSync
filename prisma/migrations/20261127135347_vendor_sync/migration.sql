-- CreateTable
CREATE TABLE "SyncJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "options" TEXT NOT NULL DEFAULT '{}',
    "total" INTEGER NOT NULL DEFAULT 0,
    "processed" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "unchanged" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "log" TEXT NOT NULL DEFAULT '[]',
    "error" TEXT,
    "triggeredBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "heartbeatAt" DATETIME
);

-- CreateTable
CREATE TABLE "VendorMapping" (
    "vendor" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "externalKey" TEXT NOT NULL,
    "shopifyId" TEXT NOT NULL,
    "parentKey" TEXT,
    "syncedHash" TEXT,
    "updatedAt" DATETIME NOT NULL,

    PRIMARY KEY ("vendor", "kind", "externalKey")
);

-- CreateTable
CREATE TABLE "VendorProduct" (
    "vendor" TEXT NOT NULL,
    "familyKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT,
    "codes" TEXT NOT NULL DEFAULT '',
    "variantCount" INTEGER NOT NULL,
    "minPrice" REAL,
    "maxPrice" REAL,
    "imageUrl" TEXT,
    "data" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "fetchedAt" DATETIME NOT NULL,

    PRIMARY KEY ("vendor", "familyKey")
);

-- CreateIndex
CREATE INDEX "SyncJob_vendor_status_idx" ON "SyncJob"("vendor", "status");

-- CreateIndex
CREATE INDEX "SyncJob_status_createdAt_idx" ON "SyncJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "VendorMapping_vendor_kind_parentKey_idx" ON "VendorMapping"("vendor", "kind", "parentKey");

-- CreateIndex
CREATE INDEX "VendorProduct_vendor_title_idx" ON "VendorProduct"("vendor", "title");

-- CreateIndex
CREATE INDEX "VendorProduct_vendor_category_idx" ON "VendorProduct"("vendor", "category");
