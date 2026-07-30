export const WAREHOUSES = [
  {
    id: "CAO_LANH",
    name: "Kho Cao Lãnh",
    slug: "kho-cao-lanh"
  },
  {
    id: "BINH_DUONG",
    name: "Kho Bình Dương",
    slug: "kho-binh-duong"
  }
];

export const DEFAULT_WAREHOUSE_ID = WAREHOUSES[0].id;

export function getWarehouse(warehouseId) {
  return WAREHOUSES.find((warehouse) => warehouse.id === warehouseId) || WAREHOUSES[0];
}

export function isWarehouseId(warehouseId) {
  return WAREHOUSES.some((warehouse) => warehouse.id === warehouseId);
}

export function normalizeWarehouseId(warehouseId) {
  if (warehouseId === undefined || warehouseId === null || warehouseId === "") return DEFAULT_WAREHOUSE_ID;
  if (!isWarehouseId(warehouseId)) throw new Error("Kho không hợp lệ.");
  return warehouseId;
}
