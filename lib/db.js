import { randomUUID } from "node:crypto";
import { PrismaPostgresAdapter } from "@prisma/adapter-ppg";
import { PrismaClient } from "@prisma/client";
import { defaultBinhDuongVehicles, defaultBranches, defaultDrivers, defaultVehicles } from "./default-data";
import { normalizeList, normalizeText, toTitleCase } from "./text";
import { DEFAULT_WAREHOUSE_ID, normalizeWarehouseId } from "./warehouses";

function getPrisma() {
  if (!globalThis.__lichXePrisma) {
    globalThis.__lichXePrisma = new PrismaClient({
      adapter: new PrismaPostgresAdapter({ connectionString: getDatabaseUrl() }),
      transactionOptions: {
        maxWait: 10000,
        timeout: 20000
      }
    });
  }
  return globalThis.__lichXePrisma;
}

function getDatabaseUrl() {
  const rawUrl = [process.env.PRISMA_DATABASE_URL, process.env.POSTGRES_URL, process.env.DATABASE_URL].find((value) =>
    value ? /^postgres(ql)?:\/\//.test(value) : false
  );
  if (!rawUrl) throw new Error("Missing DATABASE_URL, PRISMA_DATABASE_URL, or POSTGRES_URL.");

  const parsed = new URL(rawUrl);
  if (!parsed.searchParams.has("schema")) {
    parsed.searchParams.set("schema", process.env.DATABASE_SCHEMA || "lich_xe");
  }
  return parsed.toString();
}

let seedPromise;

async function ensureSeeded() {
  if (!seedPromise) seedPromise = seedDefaults();
  return seedPromise;
}

async function seedDefaults() {
  const prisma = getPrisma();

  await prisma.branch.createMany({
    data: normalizeList(defaultBranches).map((name) => ({ name: toTitleCase(name) })),
    skipDuplicates: true
  });
  await prisma.driver.createMany({
    data: normalizeList(defaultDrivers).map((name) => ({ name: toTitleCase(name) })),
    skipDuplicates: true
  });
  await prisma.vehicle.createMany({
    data: normalizeList(defaultVehicles).map((name) => ({
      name: String(name).trim().toLocaleUpperCase("vi"),
      warehouse: DEFAULT_WAREHOUSE_ID
    })),
    skipDuplicates: true
  });
  await prisma.vehicle.createMany({
    data: normalizeList(defaultBinhDuongVehicles).map((name) => ({
      name: String(name).trim().toLocaleUpperCase("vi"),
      warehouse: "BINH_DUONG"
    })),
    skipDuplicates: true
  });

  const routeCount = await prisma.route.count();
  if (routeCount > 0) return;

  const starterRoutes = [
    {
      date: "2026-07-09",
      warehouse: DEFAULT_WAREHOUSE_ID,
      branches: ["Trà Ôn", "Tiểu Cần", "Trà Vinh"],
      drivers: ["Thành", "Tuấn"],
      vehicle: "DOTHANH"
    },
    {
      date: "2026-07-09",
      warehouse: DEFAULT_WAREHOUSE_ID,
      branches: ["Cờ Đỏ", "Vị Thanh", "Một Ngàn", "Thới Lai", "Ô Môn", "Thốt Nốt"],
      drivers: ["Nhựt", "Khải"],
      vehicle: "HINO"
    },
    {
      date: "2026-07-09",
      warehouse: DEFAULT_WAREHOUSE_ID,
      branches: ["Ba Chúc"],
      drivers: ["Khang", "Nghị"],
      vehicle: "SU LỚN"
    },
    {
      date: "2026-07-09",
      warehouse: DEFAULT_WAREHOUSE_ID,
      branches: ["Cần Thơ", "Phong Điền"],
      drivers: ["Vinh", "Vương"],
      vehicle: "SU NHỎ"
    },
    {
      date: "2026-07-09",
      warehouse: DEFAULT_WAREHOUSE_ID,
      branches: ["Trung An", "Lấp Vò"],
      drivers: ["Phương", "Phát"],
      vehicle: "KIA"
    }
  ];

  for (const [index, route] of starterRoutes.entries()) {
    const branches = normalizeList(route.branches).map(toTitleCase);
    const drivers = normalizeList(route.drivers).map(toTitleCase);
    await prisma.route.create({
      data: {
        id: randomUUID(),
        date: route.date,
        warehouse: route.warehouse,
        title: branches.join(" - "),
        vehicle: route.vehicle,
        sortOrder: BigInt(Date.now() + index),
        branches: {
          create: branches.map((name, position) => ({ name, position }))
        },
        drivers: {
          create: drivers.map((name, position) => ({ name, position }))
        }
      }
    });
  }
}

export async function getState(date) {
  await ensureSeeded();
  const [catalog, routes] = await Promise.all([getCatalogRows(), getRoutesForDate(date)]);

  return {
    ...catalog,
    routes
  };
}

export async function getCatalog() {
  await ensureSeeded();
  return getCatalogRows();
}

async function getCatalogRows() {
  const rows = await getPrisma().$queryRaw`
    SELECT 'branch'::text AS kind, name, NULL::text AS warehouse FROM lich_xe.branches
    UNION ALL
    SELECT 'driver'::text AS kind, name, NULL::text AS warehouse FROM lich_xe.drivers
    UNION ALL
    SELECT 'vehicle'::text AS kind, name, warehouse FROM lich_xe.vehicles
    UNION ALL
    SELECT 'loader'::text AS kind, name, NULL::text AS warehouse FROM lich_xe.loaders
    ORDER BY kind ASC, name ASC
  `;

  return {
    branches: rows.filter((row) => row.kind === "branch").map((row) => row.name),
    drivers: rows.filter((row) => row.kind === "driver").map((row) => row.name),
    loaders: rows.filter((row) => row.kind === "loader").map((row) => row.name),
    vehicles: rows
      .filter((row) => row.kind === "vehicle")
      .map((row) => ({ name: row.name, warehouse: row.warehouse || DEFAULT_WAREHOUSE_ID }))
  };
}

export async function getRoutes(date) {
  await ensureSeeded();
  return getRoutesForDate(date);
}

async function getRoutesForDate(date) {
  const rows = await getPrisma().$queryRaw`
    SELECT
      r.id,
      r.date,
      r.title,
      r.vehicle,
      r.warehouse,
      r.sort_order AS "sortOrder",
      COALESCE(
        (
          SELECT json_agg(rb.name ORDER BY rb.position)
          FROM lich_xe.route_branches rb
          WHERE rb.route_id = r.id
        ),
        '[]'::json
      ) AS branches,
      COALESCE(
        (
          SELECT json_agg(rd.name ORDER BY rd.position)
          FROM lich_xe.route_drivers rd
          WHERE rd.route_id = r.id
        ),
        '[]'::json
      ) AS drivers,
      COALESCE(
        (
          SELECT json_agg(rl.name ORDER BY rl.position)
          FROM lich_xe.route_loaders rl
          WHERE rl.route_id = r.id
        ),
        '[]'::json
      ) AS loaders
    FROM lich_xe.routes r
    WHERE r.date = ${date}
    ORDER BY r.sort_order ASC
  `;

  return rows.map(mapRouteRow);
}

export async function saveRoute(route) {
  await ensureSeeded();
  return getPrisma().$transaction((tx) => saveRouteWithClient(tx, route));
}

async function saveRouteWithClient(client, route) {
  const id = route.id || randomUUID();
  const branches = normalizeList(route.branches || []).map(toTitleCase);
  const drivers = normalizeList(route.drivers || route.driverIds || []).map(toTitleCase);
  const loaders = normalizeList(route.loaders || []).map(toTitleCase);
  const vehicle = String(route.vehicle || route.vehicleId || "").trim().toLocaleUpperCase("vi");
  const warehouse = normalizeWarehouseId(route.warehouse);
  const title = branches.join(" - ") || "Tuyến mới";
  const sortOrder = BigInt(Number(route.sortOrder || Date.now()));

  await client.route.upsert({
    where: { id },
    update: {
      date: route.date,
      title,
      vehicle,
      warehouse,
      sortOrder
    },
    create: {
      id,
      date: route.date,
      title,
      vehicle,
      warehouse,
      sortOrder
    }
  });

  await client.routeBranch.deleteMany({ where: { routeId: id } });
  await client.routeDriver.deleteMany({ where: { routeId: id } });
  await client.routeLoader.deleteMany({ where: { routeId: id } });

  if (branches.length) {
    await client.routeBranch.createMany({
      data: branches.map((name, position) => ({ routeId: id, name, position }))
    });
  }
  if (drivers.length) {
    await client.routeDriver.createMany({
      data: drivers.map((name, position) => ({ routeId: id, name, position }))
    });
  }
  if (loaders.length) {
    await client.routeLoader.createMany({
      data: loaders.map((name, position) => ({ routeId: id, name, position }))
    });
  }

  await ensureCatalogBatch(client, {
    branches,
    drivers,
    vehicles: vehicle ? [{ name: vehicle, warehouse }] : []
  });

  return getRouteById(client, id);
}

export async function deleteRoute(id) {
  await ensureSeeded();
  await getPrisma().route.deleteMany({ where: { id } });
}

export async function reorderRoutes(date, warehouse, orderedIds) {
  await ensureSeeded();
  const selectedWarehouse = normalizeWarehouseId(warehouse);
  const now = Date.now();
  await getPrisma().$transaction(
    orderedIds.map((id, index) =>
      getPrisma().route.updateMany({
        where: { id, date, warehouse: selectedWarehouse },
        data: { sortOrder: BigInt(now + index) }
      })
    )
  );
}

export async function reorderRouteBranches(routeId, branches) {
  await ensureSeeded();
  return getPrisma().$transaction(async (tx) => {
    const route = await tx.route.findUnique({
      where: { id: routeId },
      include: {
        drivers: { orderBy: { position: "asc" } },
        loaders: { orderBy: { position: "asc" } }
      }
    });
    if (!route) return null;

    return saveRouteWithClient(tx, {
      id: routeId,
      date: route.date,
      warehouse: route.warehouse,
      vehicle: route.vehicle,
      sortOrder: Number(route.sortOrder),
      branches,
      drivers: route.drivers.map((driver) => driver.name),
      loaders: route.loaders.map((loader) => loader.name)
    });
  });
}

export async function updateRouteLoaders(routeId, loaders) {
  await ensureSeeded();
  const cleanLoaders = normalizeList(loaders || []).map(toTitleCase);
  return getPrisma().$transaction(async (tx) => {
    const route = await tx.route.findUnique({ where: { id: routeId }, select: { id: true } });
    if (!route) return null;

    await tx.routeLoader.deleteMany({ where: { routeId } });
    if (cleanLoaders.length) {
      await tx.routeLoader.createMany({
        data: cleanLoaders.map((name, position) => ({ routeId, name, position }))
      });
    }

    return getRouteById(tx, routeId);
  });
}

export async function addBranch(name) {
  await ensureSeeded();
  await ensureBranch(getPrisma(), name);
}

export async function addBranches(names) {
  await ensureSeeded();
  await ensureCatalogBatch(getPrisma(), {
    branches: normalizeList(names).map(toTitleCase)
  });
}

async function ensureCatalogBatch(client, { branches = [], drivers = [], loaders = [], vehicles = [] }) {
  const cleanBranches = normalizeList(branches).map(toTitleCase).filter(Boolean);
  const cleanDrivers = normalizeList(drivers).map(toTitleCase).filter(Boolean);
  const cleanLoaders = normalizeList(loaders).map(toTitleCase).filter(Boolean);
  const vehicleKeys = new Set();
  const cleanVehicles = vehicles.reduce((items, vehicle) => {
    const name = String(typeof vehicle === "string" ? vehicle : vehicle?.name || "").trim().toLocaleUpperCase("vi");
    const warehouse = normalizeWarehouseId(typeof vehicle === "string" ? undefined : vehicle?.warehouse);
    const key = `${warehouse}:${normalizeText(name)}`;
    if (name && !vehicleKeys.has(key)) {
      vehicleKeys.add(key);
      items.push({ name, warehouse });
    }
    return items;
  }, []);

  await Promise.all([
    cleanBranches.length
      ? client.branch.createMany({
          data: cleanBranches.map((name) => ({ name })),
          skipDuplicates: true
        })
      : Promise.resolve(),
    cleanDrivers.length
      ? client.driver.createMany({
          data: cleanDrivers.map((name) => ({ name })),
          skipDuplicates: true
        })
      : Promise.resolve(),
    cleanLoaders.length
      ? client.loader.createMany({
          data: cleanLoaders.map((name) => ({ name })),
          skipDuplicates: true
        })
      : Promise.resolve(),
    cleanVehicles.length
      ? client.vehicle.createMany({
          data: cleanVehicles,
          skipDuplicates: true
        })
      : Promise.resolve()
  ]);
}

export async function renameBranch(oldName, nextName) {
  await ensureSeeded();
  const prisma = getPrisma();
  const clean = toTitleCase(nextName);
  if (!clean) throw new Error("Tên chi nhánh không được để trống.");

  await prisma.$transaction(async (tx) => {
    const [oldBranch, targetBranch, affectedRows] = await Promise.all([
      tx.branch.findFirst({ where: { name: { equals: oldName, mode: "insensitive" } } }),
      tx.branch.findFirst({ where: { name: { equals: clean, mode: "insensitive" } } }),
      tx.routeBranch.findMany({
        where: { name: { equals: oldName, mode: "insensitive" } },
        distinct: ["routeId"],
        select: { routeId: true }
      })
    ]);

    if (oldBranch && targetBranch && oldBranch.id !== targetBranch.id) {
      await tx.branch.delete({ where: { id: oldBranch.id } });
    } else if (oldBranch) {
      await tx.branch.update({ where: { id: oldBranch.id }, data: { name: clean } });
    } else if (!targetBranch) {
      await tx.branch.create({ data: { name: clean } });
    }

    await tx.routeBranch.updateMany({
      where: { name: { equals: oldName, mode: "insensitive" } },
      data: { name: clean }
    });

    for (const row of affectedRows) {
      await refreshRouteTitle(tx, row.routeId);
    }
  });

  return { name: clean };
}

export async function deleteBranch(name) {
  await ensureSeeded();
  await getPrisma().branch.deleteMany({ where: { name: { equals: name, mode: "insensitive" } } });
}

export async function findBranchUsage(name) {
  await ensureSeeded();
  const rows = await getPrisma().routeBranch.findMany({
    where: { name: { equals: name, mode: "insensitive" } },
    distinct: ["routeId"],
    select: { routeId: true }
  });
  return rows.length;
}

export async function addDrivers(names) {
  await ensureSeeded();
  await ensureCatalogBatch(getPrisma(), { drivers: normalizeList(names).map(toTitleCase) });
}

export async function renameDriver(oldName, nextName) {
  await ensureSeeded();
  const clean = toTitleCase(nextName);
  if (!clean) throw new Error("Tên tài xế không được để trống.");
  const prisma = getPrisma();

  await prisma.$transaction(async (tx) => {
    const driver = await tx.driver.findFirst({ where: { name: { equals: oldName, mode: "insensitive" } } });
    const duplicate = await tx.driver.findFirst({ where: { name: { equals: clean, mode: "insensitive" } } });
    if (duplicate && (!driver || duplicate.id !== driver.id)) throw new Error("Tài xế này đã có trong danh mục.");
    if (driver) await tx.driver.update({ where: { id: driver.id }, data: { name: clean } });
    else await tx.driver.create({ data: { name: clean } });
    await tx.routeDriver.updateMany({ where: { name: { equals: oldName, mode: "insensitive" } }, data: { name: clean } });
  });
  return { name: clean };
}

export async function deleteDriver(name) {
  await ensureSeeded();
  await getPrisma().driver.deleteMany({ where: { name: { equals: name, mode: "insensitive" } } });
}

export async function addLoaders(names) {
  await ensureSeeded();
  await ensureCatalogBatch(getPrisma(), { loaders: normalizeList(names).map(toTitleCase) });
}

export async function renameLoader(oldName, nextName) {
  await ensureSeeded();
  const clean = toTitleCase(nextName);
  if (!clean) throw new Error("Tên người lên hàng không được để trống.");
  const prisma = getPrisma();

  await prisma.$transaction(async (tx) => {
    const loader = await tx.loader.findFirst({ where: { name: { equals: oldName, mode: "insensitive" } } });
    const duplicate = await tx.loader.findFirst({ where: { name: { equals: clean, mode: "insensitive" } } });
    if (duplicate && (!loader || duplicate.id !== loader.id)) throw new Error("Tên này đã có trong danh mục lên hàng.");
    if (loader) await tx.loader.update({ where: { id: loader.id }, data: { name: clean } });
    else await tx.loader.create({ data: { name: clean } });
    await tx.routeLoader.updateMany({ where: { name: { equals: oldName, mode: "insensitive" } }, data: { name: clean } });
  });
  return { name: clean };
}

export async function deleteLoader(name) {
  await ensureSeeded();
  await getPrisma().loader.deleteMany({ where: { name: { equals: name, mode: "insensitive" } } });
}

export async function addVehicle(name, warehouse) {
  await ensureSeeded();
  await ensureCatalogBatch(getPrisma(), { vehicles: [{ name, warehouse }] });
}

export async function renameVehicle(oldName, nextName, warehouse) {
  await ensureSeeded();
  const clean = String(nextName || "").trim().toLocaleUpperCase("vi");
  if (!clean) throw new Error("Tên xe không được để trống.");
  const normalizedWarehouse = normalizeWarehouseId(warehouse);
  const prisma = getPrisma();

  await prisma.$transaction(async (tx) => {
    const vehicle = await tx.vehicle.findFirst({ where: { name: { equals: oldName, mode: "insensitive" } } });
    const duplicate = await tx.vehicle.findFirst({ where: { name: { equals: clean, mode: "insensitive" } } });
    if (duplicate && (!vehicle || duplicate.id !== vehicle.id)) throw new Error("Xe này đã có trong danh mục.");
    if (vehicle) await tx.vehicle.update({ where: { id: vehicle.id }, data: { name: clean, warehouse: normalizedWarehouse } });
    else await tx.vehicle.create({ data: { name: clean, warehouse: normalizedWarehouse } });
    await tx.route.updateMany({ where: { vehicle: { equals: oldName, mode: "insensitive" } }, data: { vehicle: clean, warehouse: normalizedWarehouse } });
  });
  return { name: clean, warehouse: normalizedWarehouse };
}

export async function deleteVehicle(name) {
  await ensureSeeded();
  await getPrisma().vehicle.deleteMany({ where: { name: { equals: name, mode: "insensitive" } } });
}

async function ensureBranch(client, name) {
  const clean = toTitleCase(name);
  if (!clean) return;
  const existing = await client.branch.findFirst({ where: { name: { equals: clean, mode: "insensitive" } } });
  if (!existing) await client.branch.create({ data: { name: clean } });
}

async function ensureDriver(client, name) {
  const clean = toTitleCase(name);
  if (!clean) return;
  const existing = await client.driver.findFirst({ where: { name: { equals: clean, mode: "insensitive" } } });
  if (!existing) await client.driver.create({ data: { name: clean } });
}

async function ensureVehicle(client, name, warehouse = DEFAULT_WAREHOUSE_ID) {
  const clean = String(name || "").trim().toLocaleUpperCase("vi");
  if (!clean) return;
  const existing = await client.vehicle.findFirst({ where: { name: { equals: clean, mode: "insensitive" } } });
  if (!existing) await client.vehicle.create({ data: { name: clean, warehouse: normalizeWarehouseId(warehouse) } });
}

async function refreshRouteTitle(client, routeId) {
  const branches = await client.routeBranch.findMany({
    where: { routeId },
    orderBy: { position: "asc" },
    select: { name: true }
  });
  await client.route.update({
    where: { id: routeId },
    data: { title: branches.map((branch) => branch.name).join(" - ") || "Tuyến mới" }
  });
}

async function getRouteById(client, id) {
  const route = await client.route.findUnique({
    where: { id },
    include: routeIncludes()
  });
  return route ? mapRoute(route) : null;
}

function routeIncludes() {
  return {
    branches: { orderBy: { position: "asc" } },
    drivers: { orderBy: { position: "asc" } },
    loaders: { orderBy: { position: "asc" } }
  };
}

function mapRoute(route) {
  return {
    id: route.id,
    date: route.date,
    title: route.title,
    vehicle: route.vehicle,
    warehouse: route.warehouse,
    sortOrder: Number(route.sortOrder),
    branches: route.branches.map((branch) => branch.name),
    driverIds: route.drivers.map((driver) => driver.name),
    loaders: (route.loaders || []).map((loader) => loader.name),
    vehicleId: route.vehicle
  };
}

function mapRouteRow(route) {
  const branches = parseJsonArray(route.branches);
  const drivers = parseJsonArray(route.drivers);
  const loaders = parseJsonArray(route.loaders);
  return {
    id: route.id,
    date: route.date,
    title: route.title,
    vehicle: route.vehicle,
    warehouse: route.warehouse,
    sortOrder: Number(route.sortOrder),
    branches,
    driverIds: drivers,
    loaders,
    vehicleId: route.vehicle
  };
}

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export const dbPath = "Prisma Postgres";
