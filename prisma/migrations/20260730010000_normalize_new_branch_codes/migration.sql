UPDATE "lich_xe"."route_branches"
SET "name" = 'DODO'
WHERE "name" = 'Dodo';

UPDATE "lich_xe"."route_branches"
SET "name" = 'MONO'
WHERE "name" = 'Mono';

UPDATE "lich_xe"."routes"
SET "title" = replace("title", 'Dodo', 'DODO')
WHERE "title" LIKE '%Dodo%';

UPDATE "lich_xe"."routes"
SET "title" = replace("title", 'Mono', 'MONO')
WHERE "title" LIKE '%Mono%';

DELETE FROM "lich_xe"."branches"
WHERE "name" IN ('Dodo', 'Mono');
