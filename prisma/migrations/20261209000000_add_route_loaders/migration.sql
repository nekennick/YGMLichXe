-- CreateTable
CREATE TABLE "lich_xe"."route_loaders" (
    "id" SERIAL NOT NULL,
    "route_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "route_loaders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "route_loaders_route_id_position_idx" ON "lich_xe"."route_loaders"("route_id", "position");

-- AddForeignKey
ALTER TABLE "lich_xe"."route_loaders" ADD CONSTRAINT "route_loaders_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "lich_xe"."routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
