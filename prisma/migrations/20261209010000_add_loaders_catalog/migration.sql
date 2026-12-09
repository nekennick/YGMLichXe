-- CreateTable
CREATE TABLE "lich_xe"."loaders" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "loaders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "loaders_name_key" ON "lich_xe"."loaders"("name");
