-- Attach the supplied names and license plates to the Binh Duong vehicle catalog.
UPDATE "lich_xe"."routes"
SET "vehicle" = 'XE1|66A-355.78'
WHERE "warehouse" = 'BINH_DUONG' AND "vehicle" = 'XE1';

UPDATE "lich_xe"."routes"
SET "vehicle" = 'XE2|66A-452.10'
WHERE "warehouse" = 'BINH_DUONG' AND "vehicle" = 'XE2';

UPDATE "lich_xe"."vehicles"
SET "name" = 'XE1|66A-355.78'
WHERE "warehouse" = 'BINH_DUONG' AND "name" = 'XE1';

UPDATE "lich_xe"."vehicles"
SET "name" = 'XE2|66A-452.10'
WHERE "warehouse" = 'BINH_DUONG' AND "name" = 'XE2';

INSERT INTO "lich_xe"."vehicles" ("name", "warehouse")
SELECT convert_from(decode('5355204e48e1bb8e7c3636412d3335352e3432', 'hex'), 'UTF8'), 'BINH_DUONG'
WHERE NOT EXISTS (
  SELECT 1
  FROM "lich_xe"."vehicles"
  WHERE "warehouse" = 'BINH_DUONG'
    AND "name" = convert_from(decode('5355204e48e1bb8e7c3636412d3335352e3432', 'hex'), 'UTF8')
);
