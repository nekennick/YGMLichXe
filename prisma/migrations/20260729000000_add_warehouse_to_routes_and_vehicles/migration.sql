-- Existing data belongs to Kho Cao Lãnh so no published schedule is lost.
ALTER TABLE "lich_xe"."vehicles"
  ADD COLUMN "warehouse" TEXT NOT NULL DEFAULT 'CAO_LANH';

ALTER TABLE "lich_xe"."routes"
  ADD COLUMN "warehouse" TEXT NOT NULL DEFAULT 'CAO_LANH';

DROP INDEX IF EXISTS "lich_xe"."routes_date_sort_order_idx";

CREATE INDEX "vehicles_warehouse_idx" ON "lich_xe"."vehicles"("warehouse");
CREATE INDEX "routes_warehouse_date_sort_order_idx"
  ON "lich_xe"."routes"("warehouse", "date", "sort_order");
