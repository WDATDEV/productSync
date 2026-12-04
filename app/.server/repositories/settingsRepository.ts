import prisma from "../../db.server";
import type { VendorId } from "../../shared/vendors";

export const settingsRepository = {
  list(vendor: VendorId) {
    return prisma.vendorSetting.findMany({ where: { vendor } });
  },

  async upsertMany(vendor: VendorId, rows: { key: string; value: string; secret: boolean }[], updatedBy: string | null) {
    await prisma.$transaction(
      rows.map((row) =>
        prisma.vendorSetting.upsert({
          where: { vendor_key: { vendor, key: row.key } },
          create: { vendor, key: row.key, value: row.value, secret: row.secret, updatedBy },
          update: { value: row.value, secret: row.secret, updatedBy },
        }),
      ),
    );
  },

  async remove(vendor: VendorId, keys: string[]) {
    if (keys.length === 0) return;
    await prisma.vendorSetting.deleteMany({ where: { vendor, key: { in: keys } } });
  },
};
