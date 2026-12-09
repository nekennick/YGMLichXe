"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { parseManyNames, toTitleCase, normalizeText } from "@/lib/text";
import { DEFAULT_WAREHOUSE_ID, getWarehouse, isWarehouseId, WAREHOUSES } from "@/lib/warehouses";

const CATALOG_CACHE_KEY = "lich-xe-catalog-v2";

function today() {
  return formatDateInput(new Date());
}

function normalizeVehicle(vehicle) {
  const name = String(typeof vehicle === "string" ? vehicle : vehicle?.name || "").trim();
  if (!name) return null;
  const warehouse = typeof vehicle === "object" && isWarehouseId(vehicle?.warehouse)
    ? vehicle.warehouse
    : DEFAULT_WAREHOUSE_ID;
  return { name, warehouse };
}

function normalizeVehicles(vehicles) {
  return (Array.isArray(vehicles) ? vehicles : []).map(normalizeVehicle).filter(Boolean);
}

function getVehiclesForWarehouse(vehicles, warehouseId) {
  return vehicles.filter((vehicle) => vehicle.warehouse === warehouseId);
}

function readCatalogCache() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return {
      branches: Array.isArray(data.branches) ? data.branches : [],
      drivers: Array.isArray(data.drivers) ? data.drivers : [],
      loaders: Array.isArray(data.loaders) ? data.loaders : [],
      vehicles: normalizeVehicles(data.vehicles)
    };
  } catch {
    return null;
  }
}

function writeCatalogCache(catalog) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(catalog));
  } catch {
    // Local storage can be unavailable in private mode; the app still works from the API.
  }
}

async function readResponseError(response, fallback) {
  try {
    const data = await response.json();
    return data?.error || fallback;
  } catch {
    return fallback;
  }
}

export default function HomePage() {
  const [date, setDate] = useState(today());
  const [branches, setBranches] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [loaders, setLoaders] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [search, setSearch] = useState("");
  const [vehicleFilters, setVehicleFilters] = useState({});
  const [driverFilter, setDriverFilter] = useState("");
  const [editingRoute, setEditingRoute] = useState(null);
  const [routeForm, setRouteForm] = useState(null);
  const [branchInput, setBranchInput] = useState("");
  const [loaderSheet, setLoaderSheet] = useState(null);
  const [branchSuggestions, setBranchSuggestions] = useState([]);
  const [suggestionIndex, setSuggestionIndex] = useState(-1);
  const [branchManagerOpen, setBranchManagerOpen] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [newBranchName, setNewBranchName] = useState("");
  const [newDriverName, setNewDriverName] = useState("");
  const [newLoaderName, setNewLoaderName] = useState("");
  const [newVehicleName, setNewVehicleName] = useState("");
  const [newVehicleWarehouse, setNewVehicleWarehouse] = useState(DEFAULT_WAREHOUSE_ID);
  const [drag, setDrag] = useState(null);
  const [dropPreview, setDropPreview] = useState(null);
  const [capturingWarehouse, setCapturingWarehouse] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [managerBusy, setManagerBusy] = useState("");
  const [renamingBranch, setRenamingBranch] = useState(null);
  const [notice, setNotice] = useState("");
  const inputRef = useRef(null);
  const noticeTimerRef = useRef(null);
  const catalogCacheReadyRef = useRef(false);
  const catalogLoadSeqRef = useRef(0);
  const routeLoadSeqRef = useRef(0);
  const dropPreviewRef = useRef(null);
  const branchInputComposingRef = useRef(false);

  useEffect(() => {
    const cached = readCatalogCache();
    if (cached) {
      setBranches(cached.branches);
      setDrivers(cached.drivers);
      setLoaders(cached.loaders);
      setVehicles(cached.vehicles);
    }
    catalogCacheReadyRef.current = true;
    loadCatalog();
  }, []);

  useEffect(() => {
    if (!catalogCacheReadyRef.current) return;
    if (!branches.length && !drivers.length && !loaders.length && !vehicles.length) return;
    writeCatalogCache({ branches, drivers, loaders, vehicles });
  }, [branches, drivers, loaders, vehicles]);

  useEffect(() => {
    loadRoutes(date);
  }, [date]);

  useEffect(() => {
    dropPreviewRef.current = dropPreview;
  }, [dropPreview]);

  useEffect(() => {
    if (!drag) return undefined;

    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";

    function updatePreview(event) {
      event.preventDefault();
      const element = document.elementFromPoint(event.clientX, event.clientY);
      if (!element) return;

      if (drag.type === "route") {
        const row = element.closest("[data-route-id]");
        const targetId = row?.dataset.routeId;
        const targetWarehouse = row?.dataset.warehouseId;
        if (!row || !targetId || targetId === drag.sourceId || targetWarehouse !== drag.warehouse) {
          setDropPreview(null);
          return;
        }
        const rect = row.getBoundingClientRect();
        setDropPreview({
          type: "route",
          targetId,
          position: event.clientY < rect.top + rect.height / 2 ? "before" : "after"
        });
        return;
      }

      if (drag.type === "branch") {
        const token = element.closest("[data-branch-route-id]");
        const routeId = token?.dataset.branchRouteId;
        const targetIndex = Number(token?.dataset.branchIndex);
        if (!token || routeId !== drag.routeId || !Number.isInteger(targetIndex) || targetIndex === drag.sourceIndex) {
          setDropPreview(null);
          return;
        }
        const rect = token.getBoundingClientRect();
        setDropPreview({
          type: "branch",
          routeId,
          targetIndex,
          position: event.clientX < rect.left + rect.width / 2 ? "before" : "after"
        });
      }
    }

    function finishDrag(event) {
      event.preventDefault();
      const preview = dropPreviewRef.current;
      if (drag.type === "route" && preview?.type === "route") {
        reorderRoutes(drag.warehouse, drag.sourceId, preview.targetId, preview.position);
      }
      if (drag.type === "branch" && preview?.type === "branch") {
        const route = routes.find((item) => item.id === drag.routeId);
        if (route) reorderRouteBranches(route, drag.sourceIndex, preview.targetIndex, preview.position);
      }
      setDrag(null);
      setDropPreview(null);
    }

    document.addEventListener("pointermove", updatePreview, { passive: false });
    document.addEventListener("pointerup", finishDrag, { passive: false });
    document.addEventListener("pointercancel", finishDrag, { passive: false });

    return () => {
      document.removeEventListener("pointermove", updatePreview);
      document.removeEventListener("pointerup", finishDrag);
      document.removeEventListener("pointercancel", finishDrag);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
    };
  }, [drag]);

  async function loadCatalog() {
    const requestId = ++catalogLoadSeqRef.current;
    try {
      const response = await fetch("/api/catalog", { cache: "no-store" });
      if (!response.ok) throw new Error(`Load catalog failed: ${response.status}`);
      const data = await response.json();
      if (requestId !== catalogLoadSeqRef.current) return null;
      setBranches(Array.isArray(data.branches) ? data.branches : []);
      setDrivers(Array.isArray(data.drivers) ? data.drivers : []);
      setLoaders(sortByVietnameseName(Array.isArray(data.loaders) ? data.loaders : []));
      setVehicles(normalizeVehicles(data.vehicles));
      return data;
    } catch (error) {
      if (requestId === catalogLoadSeqRef.current) console.error(error);
      return null;
    }
  }

  async function loadRoutes(nextDate = date) {
    const requestId = ++routeLoadSeqRef.current;
    try {
      const response = await fetch(`/api/routes?date=${encodeURIComponent(nextDate)}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`Load routes failed: ${response.status}`);
      const data = await response.json();
      if (requestId !== routeLoadSeqRef.current) return null;
      setRoutes(
        (Array.isArray(data) ? data : []).map((route) => ({
          ...route,
          loaders: Array.isArray(route.loaders) ? route.loaders : [],
          warehouse: isWarehouseId(route.warehouse) ? route.warehouse : DEFAULT_WAREHOUSE_ID
        }))
      );
      return data;
    } catch (error) {
      if (requestId === routeLoadSeqRef.current) console.error(error);
      return null;
    }
  }

  function showNotice(message) {
    setNotice(message);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(""), 2400);
  }

  const routesByWarehouse = useMemo(() => {
    const query = normalizeText(search);
    return Object.fromEntries(
      WAREHOUSES.map((warehouse) => [
        warehouse.id,
        routes
          .filter((route) => {
            if (route.warehouse !== warehouse.id) return false;
            if (vehicleFilters[warehouse.id] && route.vehicleId !== vehicleFilters[warehouse.id]) return false;
            if (driverFilter && !route.driverIds.includes(driverFilter)) return false;
            if (!query) return true;
            return normalizeText([route.title, route.vehicleId, route.branches.join(" "), route.driverIds.join(" "), (route.loaders || []).join(" ")].join(" ")).includes(query);
          })
          .sort((first, second) => Number(first.sortOrder || 0) - Number(second.sortOrder || 0))
      ])
    );
  }, [routes, search, vehicleFilters, driverFilter]);

  function openNewRoute(warehouseId = DEFAULT_WAREHOUSE_ID) {
    const selectedWarehouseId = isWarehouseId(warehouseId) ? warehouseId : DEFAULT_WAREHOUSE_ID;
    const warehouseVehicles = getVehiclesForWarehouse(vehicles, selectedWarehouseId);
    setEditingRoute(null);
    setRouteForm({
      id: "",
      date,
      warehouse: selectedWarehouseId,
      branches: [],
      driverIds: [],
      loaders: [],
      vehicleId: warehouseVehicles[0]?.name || ""
    });
    setBranchInput("");
  }

  function openEditRoute(route) {
    setEditingRoute(route);
    setRouteForm({
      id: route.id,
      date: route.date,
      warehouse: isWarehouseId(route.warehouse) ? route.warehouse : DEFAULT_WAREHOUSE_ID,
      branches: [...route.branches],
      driverIds: [...route.driverIds],
      loaders: [...(route.loaders || [])],
      vehicleId: route.vehicleId
    });
    setBranchInput("");
  }

  function openLoaderSheet(route, index) {
    setLoaderSheet({
      routeId: route.id,
      routeIndex: index,
      warehouse: route.warehouse,
      title: route.title || route.branches.join(" - ") || `Tuyến ${index + 1}`,
      selected: [...(route.loaders || [])],
      saving: false
    });
  }

  function toggleLoaderInSheet(name) {
    setLoaderSheet((sheet) => {
      if (!sheet) return null;
      const key = normalizeText(name);
      const exists = sheet.selected.some((item) => normalizeText(item) === key);
      const nextSelected = exists
        ? sheet.selected.filter((item) => normalizeText(item) !== key)
        : mergeBranchNames(sheet.selected, [name]);
      return { ...sheet, selected: nextSelected };
    });
  }

  async function persistRouteLoaders(routeId, nextLoaders, { closeSheet = false } = {}) {
    const previousRoutes = routes;
    routeLoadSeqRef.current += 1;
    if (closeSheet) setLoaderSheet(null);
    setRoutes((items) =>
      items.map((item) => (item.id === routeId ? { ...item, loaders: nextLoaders } : item))
    );
    showNotice("Đang lưu người lên hàng...");

    try {
      const response = await fetch("/api/routes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: routeId, loaders: nextLoaders })
      });
      if (!response.ok) throw new Error(await readResponseError(response, "Không lưu được người lên hàng."));
      const updated = await response.json();
      setRoutes((items) => upsertRoute(items, updated));
      showNotice("Đã lưu người lên hàng");
    } catch (error) {
      setRoutes(previousRoutes);
      alert(error.message || "Không lưu được người lên hàng.");
    }
  }

  function switchLoaderSheetRoute(targetRoute, targetIndex) {
    if (!loaderSheet || !targetRoute) return;
    const currentRoute = routes.find((item) => item.id === loaderSheet.routeId);
    const currentLoaders = currentRoute?.loaders || [];
    const hasChanged =
      currentLoaders.length !== loaderSheet.selected.length ||
      currentLoaders.some((item, idx) => normalizeText(item) !== normalizeText(loaderSheet.selected[idx]));

    if (hasChanged) {
      persistRouteLoaders(loaderSheet.routeId, loaderSheet.selected);
    }

    setLoaderSheet({
      routeId: targetRoute.id,
      routeIndex: targetIndex,
      warehouse: targetRoute.warehouse,
      title: targetRoute.title || targetRoute.branches.join(" - ") || `Tuyến ${targetIndex + 1}`,
      selected: [...(targetRoute.loaders || [])],
      saving: false
    });
  }

  async function saveLoaderSheet(event) {
    event?.preventDefault();
    if (!loaderSheet || loaderSheet.saving) return;
    await persistRouteLoaders(loaderSheet.routeId, loaderSheet.selected, { closeSheet: true });
  }

  async function saveRoute(event) {
    event.preventDefault();
    if (isSaving) return;
    if (!routeForm.branches.length) {
      alert("Anh thêm ít nhất một chi nhánh cho tuyến nhé.");
      return;
    }

    const previousRoutes = routes;
    const savedDate = routeForm.date;
    const optimisticRoute = buildRouteFromForm(
      {
        ...routeForm,
        sortOrder: editingRoute?.sortOrder || Date.now()
      },
      Date.now()
    );

    routeLoadSeqRef.current += 1;
    setIsSaving(true);
    setRouteForm(null);
    setEditingRoute(null);
    setDate(savedDate);
    if (savedDate === date) {
      setRoutes((items) => upsertRoute(items, optimisticRoute));
    }
    showNotice("Đang lưu tuyến...");

    try {
      const payload = {
        ...routeForm,
        id: optimisticRoute.id,
        sortOrder: optimisticRoute.sortOrder
      };
      const response = await fetch("/api/routes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!response.ok) throw new Error("Không lưu được tuyến.");
      const savedRoute = await response.json();
      if (savedRoute?.date === date) {
        setRoutes((items) => upsertRoute(items, savedRoute));
      }
      showNotice("Đã lưu tuyến");
      await Promise.all([loadRoutes(savedDate), loadCatalog()]);
    } catch (error) {
      if (savedDate === date) setRoutes(previousRoutes);
      alert(error.message || "Không lưu được tuyến.");
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteRoute() {
    if (!editingRoute) return;
    if (!confirm(`Xóa ${editingRoute.branches.join(" - ")}?`)) return;
    await fetch(`/api/routes?id=${encodeURIComponent(editingRoute.id)}`, { method: "DELETE" });
    setRouteForm(null);
    await loadRoutes();
  }

  function addBranchesToForm() {
    const names = parseManyNames(branchInput);
    if (!names.length) return;
    setRouteForm((form) => ({ ...form, branches: mergeBranchNames(form.branches, names) }));
    setBranchInput("");
    setBranchSuggestions([]);
    setSuggestionIndex(-1);
  }

  function renderBranchSuggestions(value) {
    const query = normalizeText(value);
    if (!query) {
      setBranchSuggestions([]);
      return;
    }
    const used = new Set((routeForm?.branches || []).map(normalizeText));
    setBranchSuggestions(
      branches
        .filter((branch) => normalizeText(branch).includes(query))
        .filter((branch) => !used.has(normalizeText(branch)))
        .slice(0, 7)
    );
    setSuggestionIndex(-1);
  }

  function applyBranchSuggestion(branch) {
    if (branchInputComposingRef.current) return;
    setRouteForm((form) => ({ ...form, branches: mergeBranchNames(form.branches, [branch]) }));
    setBranchInput("");
    setBranchSuggestions([]);
    setSuggestionIndex(-1);
    setTimeout(() => inputRef.current?.focus(), 0);
  }

  function handleBranchInputKey(event) {
    if (event.nativeEvent?.isComposing || branchInputComposingRef.current) return;

    if (branchSuggestions.length) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setSuggestionIndex((index) => (index + 1) % branchSuggestions.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setSuggestionIndex((index) => (index <= 0 ? branchSuggestions.length - 1 : index - 1));
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setBranchSuggestions([]);
        setSuggestionIndex(-1);
        return;
      }
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (branchInput.trim()) addBranchesToForm();
    }
  }

  function removeBranchFromForm(index) {
    setRouteForm((form) => ({ ...form, branches: form.branches.filter((_, itemIndex) => itemIndex !== index) }));
  }

  function moveBranchInForm(sourceIndex, targetIndex, position = "before") {
    setRouteForm((form) => {
      const next = [...form.branches];
      const [branch] = next.splice(sourceIndex, 1);
      const adjusted = sourceIndex < targetIndex ? targetIndex - 1 : targetIndex;
      next.splice(adjusted + (position === "after" ? 1 : 0), 0, branch);
      return { ...form, branches: next };
    });
  }

  async function addBranchToCatalog() {
    if (!newBranchName.trim() || managerBusy) return;
    const previousBranches = branches;
    const nextBranches = sortByVietnameseName(mergeBranchNames(branches, parseManyNames(newBranchName)));
    catalogLoadSeqRef.current += 1;
    setManagerBusy("add");
    setBranches(nextBranches);
    setNewBranchName("");
    showNotice("Đang thêm chi nhánh...");

    try {
      const response = await fetch("/api/branches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names: newBranchName })
      });
      if (!response.ok) throw new Error("Không thêm được chi nhánh.");
      await loadCatalog();
      showNotice("Đã thêm chi nhánh");
    } catch (error) {
      setBranches(previousBranches);
      alert(error.message || "Không thêm được chi nhánh.");
    } finally {
      setManagerBusy("");
    }
  }

  async function renameBranch(oldName, input) {
    const name = toTitleCase(input.value);
    const busyKey = `rename:${oldName}`;
    if (!name || managerBusy) return;
    if (name === oldName) {
      input.value = oldName;
      showNotice("Tên chi nhánh chưa thay đổi");
      return;
    }

    const previousBranches = branches;
    const previousRoutes = routes;
    catalogLoadSeqRef.current += 1;
    routeLoadSeqRef.current += 1;
    setManagerBusy(busyKey);
    setRenamingBranch({ oldName, nextName: name });
    setBranches((items) => items.map((item) => (normalizeText(item) === normalizeText(oldName) ? name : item)));
    setRoutes((items) => renameBranchInRoutes(items, oldName, name));
    showNotice("Đang lưu chi nhánh...");

    try {
      const response = await fetch("/api/branches", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oldName, name })
      });
      if (!response.ok) throw new Error(await readResponseError(response, "Không lưu được chi nhánh."));
      await Promise.all([loadCatalog(), loadRoutes()]);
      showNotice("Đã lưu chi nhánh");
    } catch (error) {
      setBranches(previousBranches);
      setRoutes(previousRoutes);
      alert(error.message || "Không lưu được chi nhánh.");
    } finally {
      setManagerBusy("");
      setRenamingBranch(null);
    }
  }

  async function deleteBranch(name) {
    const busyKey = `delete:${name}`;
    if (managerBusy || !confirm(`Xóa "${name}" khỏi danh mục chi nhánh?`)) return;
    const previousBranches = branches;
    catalogLoadSeqRef.current += 1;
    setManagerBusy(busyKey);
    setBranches((items) => items.filter((item) => normalizeText(item) !== normalizeText(name)));
    showNotice("Đang xóa chi nhánh...");

    try {
      const response = await fetch(`/api/branches?name=${encodeURIComponent(name)}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Không xóa được chi nhánh.");
      await loadCatalog();
      showNotice("Đã xóa chi nhánh");
    } catch (error) {
      setBranches(previousBranches);
      alert(error.message || "Không xóa được chi nhánh.");
    } finally {
      setManagerBusy("");
    }
  }

  async function addDriversToCatalog() {
    if (!newDriverName.trim() || managerBusy) return;
    setManagerBusy("add-driver");
    try {
      const response = await fetch("/api/drivers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names: newDriverName })
      });
      if (!response.ok) throw new Error(await readResponseError(response, "Không thêm được tài xế."));
      setNewDriverName("");
      await loadCatalog();
      showNotice("Đã thêm tài xế");
    } catch (error) {
      alert(error.message || "Không thêm được tài xế.");
    } finally {
      setManagerBusy("");
    }
  }

  async function renameDriverInCatalog(oldName, input) {
    const name = toTitleCase(input.value);
    if (!name || managerBusy) return;
    if (name === oldName) return showNotice("Tên tài xế chưa thay đổi");
    setManagerBusy(`rename-driver:${oldName}`);
    try {
      const response = await fetch("/api/drivers", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oldName, name })
      });
      if (!response.ok) throw new Error(await readResponseError(response, "Không lưu được tài xế."));
      await Promise.all([loadCatalog(), loadRoutes()]);
      showNotice("Đã lưu tài xế");
    } catch (error) {
      alert(error.message || "Không lưu được tài xế.");
    } finally {
      setManagerBusy("");
    }
  }

  async function deleteDriverFromCatalog(name) {
    if (managerBusy || !confirm(`Xóa "${name}" khỏi danh mục tài xế? Lịch xe cũ vẫn được giữ nguyên.`)) return;
    setManagerBusy(`delete-driver:${name}`);
    try {
      const response = await fetch(`/api/drivers?name=${encodeURIComponent(name)}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await readResponseError(response, "Không xóa được tài xế."));
      await loadCatalog();
      showNotice("Đã xóa tài xế");
    } catch (error) {
      alert(error.message || "Không xóa được tài xế.");
    } finally {
      setManagerBusy("");
    }
  }

  async function addLoadersToCatalog() {
    if (!newLoaderName.trim() || managerBusy) return;
    setManagerBusy("add-loader");
    try {
      const response = await fetch("/api/loaders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names: newLoaderName })
      });
      if (!response.ok) throw new Error(await readResponseError(response, "Không thêm được người lên hàng."));
      setNewLoaderName("");
      await loadCatalog();
      showNotice("Đã thêm người lên hàng");
    } catch (error) {
      alert(error.message || "Không thêm được người lên hàng.");
    } finally {
      setManagerBusy("");
    }
  }

  async function renameLoaderInCatalog(oldName, input) {
    const name = toTitleCase(input.value);
    if (!name || managerBusy) return;
    if (name === oldName) return showNotice("Tên người lên hàng chưa thay đổi");
    setManagerBusy(`rename-loader:${oldName}`);
    try {
      const response = await fetch("/api/loaders", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oldName, name })
      });
      if (!response.ok) throw new Error(await readResponseError(response, "Không lưu được người lên hàng."));
      await Promise.all([loadCatalog(), loadRoutes()]);
      showNotice("Đã lưu người lên hàng");
    } catch (error) {
      alert(error.message || "Không lưu được người lên hàng.");
    } finally {
      setManagerBusy("");
    }
  }

  async function deleteLoaderFromCatalog(name) {
    if (managerBusy || !confirm(`Xóa "${name}" khỏi danh mục lên hàng? Lịch xe cũ vẫn được giữ nguyên.`)) return;
    setManagerBusy(`delete-loader:${name}`);
    try {
      const response = await fetch(`/api/loaders?name=${encodeURIComponent(name)}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await readResponseError(response, "Không xóa được người lên hàng."));
      await loadCatalog();
      showNotice("Đã xóa người lên hàng");
    } catch (error) {
      alert(error.message || "Không xóa được người lên hàng.");
    } finally {
      setManagerBusy("");
    }
  }

  async function addVehicleToCatalog() {
    if (!newVehicleName.trim() || managerBusy) return;
    setManagerBusy("add-vehicle");
    try {
      const response = await fetch("/api/vehicles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newVehicleName, warehouse: newVehicleWarehouse })
      });
      if (!response.ok) throw new Error(await readResponseError(response, "Không thêm được xe."));
      setNewVehicleName("");
      await loadCatalog();
      showNotice("Đã thêm xe");
    } catch (error) {
      alert(error.message || "Không thêm được xe.");
    } finally {
      setManagerBusy("");
    }
  }

  async function renameVehicleInCatalog(oldName, input, warehouse) {
    const name = String(input.value || "").trim().toLocaleUpperCase("vi");
    if (!name || managerBusy) return;
    setManagerBusy(`rename-vehicle:${oldName}`);
    try {
      const response = await fetch("/api/vehicles", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oldName, name, warehouse })
      });
      if (!response.ok) throw new Error(await readResponseError(response, "Không lưu được xe."));
      await Promise.all([loadCatalog(), loadRoutes()]);
      showNotice("Đã lưu xe");
    } catch (error) {
      alert(error.message || "Không lưu được xe.");
    } finally {
      setManagerBusy("");
    }
  }

  async function deleteVehicleFromCatalog(name) {
    if (managerBusy || !confirm(`Xóa "${name}" khỏi danh mục xe? Lịch xe cũ vẫn được giữ nguyên.`)) return;
    setManagerBusy(`delete-vehicle:${name}`);
    try {
      const response = await fetch(`/api/vehicles?name=${encodeURIComponent(name)}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await readResponseError(response, "Không xóa được xe."));
      await loadCatalog();
      showNotice("Đã xóa xe");
    } catch (error) {
      alert(error.message || "Không xóa được xe.");
    } finally {
      setManagerBusy("");
    }
  }

  async function reorderRoutes(warehouse, sourceId, targetId, position) {
    const ordered = routes
      .filter((route) => route.warehouse === warehouse)
      .sort((first, second) => Number(first.sortOrder || 0) - Number(second.sortOrder || 0));
    const sourceIndex = ordered.findIndex((route) => route.id === sourceId);
    const targetIndex = ordered.findIndex((route) => route.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return;
    const [source] = ordered.splice(sourceIndex, 1);
    const adjusted = sourceIndex < targetIndex ? targetIndex - 1 : targetIndex;
    ordered.splice(adjusted + (position === "after" ? 1 : 0), 0, source);
    const nextOrder = new Map(ordered.map((route, index) => [route.id, { ...route, sortOrder: Date.now() + index }]));
    setRoutes((items) => items.map((route) => nextOrder.get(route.id) || route));
    await fetch("/api/routes/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, warehouse, orderedIds: ordered.map((route) => route.id) })
    });
  }

  async function reorderRouteBranches(route, sourceIndex, targetIndex, position) {
    const next = [...route.branches];
    const [branch] = next.splice(sourceIndex, 1);
    const adjusted = sourceIndex < targetIndex ? targetIndex - 1 : targetIndex;
    next.splice(adjusted + (position === "after" ? 1 : 0), 0, branch);
    setRoutes((items) => items.map((item) => (item.id === route.id ? { ...item, branches: next } : item)));
    await fetch("/api/routes/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "branches", routeId: route.id, branches: next })
    });
    await loadRoutes();
  }

  async function captureScheduleImage(warehouse, warehouseRoutes) {
    if (!warehouseRoutes.length || capturingWarehouse) return;
    setCapturingWarehouse(warehouse.id);
    try {
      await document.fonts?.ready;
      const blob = await createScheduleImageBlob({
        routes: warehouseRoutes,
        dateLabel: formatDisplayDate(date),
        routeCount: warehouseRoutes.length,
        warehouseName: warehouse.name
      });
      const fileName = `lich-xe-${warehouse.slug}-${date}.png`;
      const file = new File([blob], fileName, { type: "image/png" });

      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `Lịch xe ${warehouse.name}`,
          text: `${warehouse.name} - ${formatDisplayDate(date)}`
        });
        return;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1200);
    } catch (error) {
      if (error?.name !== "AbortError") alert("Khong tao duoc anh lich xe.");
    } finally {
      setCapturingWarehouse("");
    }
  }

  const catalogBranches = branches.filter((branch) => !catalogSearch || normalizeText(branch).includes(normalizeText(catalogSearch)));
  const catalogDrivers = drivers.filter((driver) => !catalogSearch || normalizeText(driver).includes(normalizeText(catalogSearch)));
  const catalogLoaders = loaders.filter((loader) => !catalogSearch || normalizeText(loader).includes(normalizeText(catalogSearch)));
  const catalogVehicles = vehicles.filter((vehicle) => !catalogSearch || normalizeText(`${vehicle.name} ${getWarehouse(vehicle.warehouse).name}`).includes(normalizeText(catalogSearch)));
  const selectedRouteWarehouse = routeForm ? getWarehouse(routeForm.warehouse) : WAREHOUSES[0];
  const routeFormVehicles = routeForm ? getVehiclesForWarehouse(vehicles, selectedRouteWarehouse.id) : [];

  return (
    <div className="app-shell">
      {notice && <div className="toast" role="status">{notice}</div>}
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <TruckIcon />
          </span>
          <div>
            <p>Lịch xe kho Yagami</p>
            <h1>Lịch xe</h1>
          </div>
        </div>
        <div className="top-actions">
          <button className="icon-button" title="Quản lý danh mục" onClick={() => setBranchManagerOpen(true)}>
            <ListIcon />
          </button>
          <button className="primary-button" onClick={() => openNewRoute()}>
            <PlusIcon /> Thêm tuyến
          </button>
        </div>
      </header>

      <section className="control-strip" aria-label="Bộ lọc lịch xe">
        <div className="date-card">
          <button className="ghost-button" onClick={() => shiftDate(-1, date, setDate)} aria-label="Ngày trước">
            ‹
          </button>
          <label>
            <span>Ngày giao</span>
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          <button className="ghost-button" onClick={() => shiftDate(1, date, setDate)} aria-label="Ngày sau">
            ›
          </button>
        </div>
        <label className="search-field">
          <span>Tìm tuyến</span>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Chi nhánh, tài xế, xe..." />
        </label>
        <label>
          <span>Tài xế</span>
          <select value={driverFilter} onChange={(event) => setDriverFilter(event.target.value)}>
            <option value="">Tất cả tài xế</option>
            {drivers.map((driver) => (
              <option key={driver} value={driver}>{driver}</option>
            ))}
          </select>
        </label>
      </section>

      <main className="board warehouse-board" aria-label="Danh sách tuyến xe theo ngày">
        {WAREHOUSES.map((warehouse) => {
          const warehouseRoutes = routesByWarehouse[warehouse.id] || [];
          const warehouseVehicles = getVehiclesForWarehouse(vehicles, warehouse.id);
          const isCapturingThisWarehouse = capturingWarehouse === warehouse.id;

          return (
            <section className={`route-table-panel warehouse-panel ${warehouse.slug}`} key={warehouse.id} aria-labelledby={`warehouse-${warehouse.id}`}>
              <header className="route-table-header warehouse-table-header">
                <div className="warehouse-heading">
                  <p className="eyebrow">Lịch xe</p>
                  <h2 id={`warehouse-${warehouse.id}`}>{warehouse.name}</h2>
                  <small>{formatDisplayDate(date)}</small>
                </div>
                <label className="warehouse-vehicle-filter">
                  <span>Xe {warehouse.name}</span>
                  <select
                    value={vehicleFilters[warehouse.id] || ""}
                    onChange={(event) => setVehicleFilters((filters) => ({ ...filters, [warehouse.id]: event.target.value }))}
                  >
                    <option value="">Tất cả xe</option>
                    <optgroup label={warehouse.name}>
                      {warehouseVehicles.map((vehicle) => <option key={vehicle.name} value={vehicle.name}>{vehicle.name}</option>)}
                    </optgroup>
                  </select>
                </label>
                <button
                  type="button"
                  className="capture-button"
                  onClick={() => captureScheduleImage(warehouse, warehouseRoutes)}
                  disabled={!warehouseRoutes.length || Boolean(capturingWarehouse)}
                >
                  <CameraIcon />
                  {isCapturingThisWarehouse ? "Đang chụp" : "Chụp ảnh"}
                </button>
                <span>{warehouseRoutes.length} tuyến</span>
              </header>
              <div className="route-table" role="table" aria-label={`Tuyến xe ${warehouse.name}`}>
                <div className="route-table-head" role="row">
                  <span>Tuyến</span>
                  <span>Chi nhánh</span>
                  <span>Tài xế</span>
                  <span>Lên hàng</span>
                  <span>Xe</span>
                </div>
                {warehouseRoutes.length ? warehouseRoutes.map((route, index) => (
                  <RouteRow
                    key={route.id}
                    index={index}
                    route={route}
                    onEdit={() => openEditRoute(route)}
                    onEditLoaders={() => openLoaderSheet(route, index)}
                    drag={drag}
                    setDrag={setDrag}
                    dropPreview={dropPreview}
                  />
                )) : <div className="empty-column">Ngày này chưa có tuyến tại {warehouse.name}.</div>}
              </div>
            </section>
          );
        })}
      </main>

      {routeForm && (
        <div className="sheet-backdrop" onClick={() => setRouteForm(null)}>
          <section className="bottom-sheet" onClick={(event) => event.stopPropagation()}>
            <form onSubmit={saveRoute}>
              <div className="sheet-header">
                <div>
                  <p className="eyebrow">Điều phối tuyến</p>
                  <h2>{editingRoute ? "Sửa tuyến" : "Thêm tuyến"}</h2>
                </div>
                <button type="button" className="icon-button" onClick={() => setRouteForm(null)}><CloseIcon /></button>
              </div>
              <div className="form-grid route-form-grid">
                <label>
                  <span>Kho</span>
                  <select
                    value={routeForm.warehouse}
                    onChange={(event) => {
                      const warehouse = getWarehouse(event.target.value);
                      const warehouseVehicles = getVehiclesForWarehouse(vehicles, warehouse.id);
                      setRouteForm({ ...routeForm, warehouse: warehouse.id, vehicleId: warehouseVehicles[0]?.name || "" });
                    }}
                  >
                    {WAREHOUSES.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
                  </select>
                </label>
                <label>
                  <span>Ngày</span>
                  <input type="date" required value={routeForm.date} onChange={(event) => setRouteForm({ ...routeForm, date: event.target.value })} />
                </label>
                <label>
                  <span>Xe {selectedRouteWarehouse.name}</span>
                  <select required value={routeForm.vehicleId} onChange={(event) => setRouteForm({ ...routeForm, vehicleId: event.target.value })}>
                    <option value="">{routeFormVehicles.length ? "Chọn xe" : `Chưa có xe cho ${selectedRouteWarehouse.name}`}</option>
                    <optgroup label={selectedRouteWarehouse.name}>
                      {routeFormVehicles.map((vehicle) => <option key={vehicle.name} value={vehicle.name}>{vehicle.name}</option>)}
                    </optgroup>
                  </select>
                </label>
              </div>
              <div className="form-section">
                <div className="section-title">
                  <span>Chi nhánh theo thứ tự ghé</span>
                  <small>{routeForm.branches.length} điểm</small>
                </div>
                <div className="inline-adder">
                  <div className="branch-input-wrap">
                    {routeForm.branches.length > 0 && (
                      <div className="branch-entry-chips" aria-label="Chi nhánh đã chọn">
                        {routeForm.branches.map((branch, index) => (
                          <div className="branch-chip" key={`${branch}-${index}`}>
                            <span>{index + 1}. {branch}</span>
                            <button type="button" className="chip-button" onClick={() => moveBranchInForm(index, Math.max(index - 1, 0))}>↑</button>
                            <button type="button" className="chip-button" onClick={() => moveBranchInForm(index, Math.min(index + 1, routeForm.branches.length - 1), "after")}>↓</button>
                            <button type="button" className="chip-button" onClick={() => removeBranchFromForm(index)}>×</button>
                          </div>
                        ))}
                      </div>
                    )}
                    <input
                      ref={inputRef}
                      value={branchInput}
                      onFocus={() => renderBranchSuggestions(branchInput)}
                      onBlur={() => {
                        setBranchSuggestions([]);
                        setSuggestionIndex(-1);
                      }}
                      onCompositionStart={() => {
                        branchInputComposingRef.current = true;
                      }}
                      onCompositionEnd={(event) => {
                        branchInputComposingRef.current = false;
                        renderBranchSuggestions(event.currentTarget.value);
                      }}
                      onChange={(event) => {
                        setBranchInput(event.target.value);
                        if (!branchInputComposingRef.current) renderBranchSuggestions(event.target.value);
                      }}
                      onKeyDown={handleBranchInputKey}
                      placeholder="Nhập một chi nhánh rồi bấm Enter"
                      autoComplete="off"
                    />
                    {branchSuggestions.length > 0 && (
                      <div className="branch-suggestions" role="listbox">
                        {branchSuggestions.map((branch, index) => (
                          <button
                            key={branch}
                            type="button"
                            className={`branch-suggestion ${index === suggestionIndex ? "is-active" : ""}`}
                            onPointerDown={(event) => {
                              event.preventDefault();
                              applyBranchSuggestion(branch);
                            }}
                          >
                            {branch}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <small className="input-hint">Mỗi chi nhánh là một chip riêng. Gõ tên rồi bấm Enter, hoặc chạm gợi ý để thêm. Có thể dán nhiều chi nhánh bằng dấu phẩy, xuống dòng hoặc dấu " - ".</small>
              </div>
              <div className="form-section">
                <div className="section-title">
                  <span>Tài xế</span>
                  <small>Có thể chọn nhiều người</small>
                </div>
                <div className="check-grid">
                  {drivers.map((driver) => (
                    <label className="check-pill" key={driver}>
                      <input
                        type="checkbox"
                        checked={routeForm.driverIds.includes(driver)}
                        onChange={(event) => {
                          const next = event.target.checked
                            ? [...routeForm.driverIds, driver]
                            : routeForm.driverIds.filter((item) => item !== driver);
                          setRouteForm({ ...routeForm, driverIds: next });
                        }}
                      />
                      {driver}
                    </label>
                  ))}
                </div>
              </div>
              <div className="form-section">
                <div className="section-title">
                  <span>Lên hàng</span>
                  <small>Có thể chọn nhiều người</small>
                </div>
                {loaders.length > 0 ? (
                  <div className="check-grid">
                    {sortByVietnameseName(mergeBranchNames(loaders, routeForm.loaders || [])).map((loader) => {
                      const checked = (routeForm.loaders || []).some((item) => normalizeText(item) === normalizeText(loader));
                      return (
                        <label className="check-pill" key={loader}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(event) => {
                              setRouteForm((form) => ({
                                ...form,
                                loaders: event.target.checked
                                  ? mergeBranchNames(form.loaders || [], [loader])
                                  : (form.loaders || []).filter((item) => normalizeText(item) !== normalizeText(loader))
                              }));
                            }}
                          />
                          {loader}
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p className="loader-empty-hint">Chưa có danh sách người lên hàng. Vào menu Quản lý danh mục để thêm tên kế toán.</p>
                )}
              </div>
              <div className="sheet-actions">
                {editingRoute && <button type="button" className="danger-button" onClick={deleteRoute}>Xóa</button>}
                <button type="submit" className="primary-button" disabled={isSaving}>{isSaving ? "Đang lưu..." : "Lưu tuyến"}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {loaderSheet && (() => {
        const sheetRoutes = routesByWarehouse[loaderSheet.warehouse] || [];
        const currentSheetIdx = sheetRoutes.findIndex((item) => item.id === loaderSheet.routeId);
        const prevRoute = currentSheetIdx > 0 ? sheetRoutes[currentSheetIdx - 1] : null;
        const nextRoute = currentSheetIdx >= 0 && currentSheetIdx < sheetRoutes.length - 1 ? sheetRoutes[currentSheetIdx + 1] : null;
        const loaderOptions = sortByVietnameseName(mergeBranchNames(loaders, loaderSheet.selected));

        return (
          <div className="sheet-backdrop" onClick={() => setLoaderSheet(null)}>
            <section className="bottom-sheet loader-sheet" onClick={(event) => event.stopPropagation()}>
              <form onSubmit={saveLoaderSheet}>
                <div className="sheet-header loader-sheet-header">
                  <div>
                    <p className="eyebrow">Lên hàng • Tuyến {currentSheetIdx >= 0 ? currentSheetIdx + 1 : loaderSheet.routeIndex + 1}{sheetRoutes.length > 0 ? `/${sheetRoutes.length}` : ""}</p>
                    <h2>{loaderSheet.title}</h2>
                  </div>
                  <div className="loader-sheet-nav">
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Tuyến trước"
                      disabled={!prevRoute}
                      onClick={() => prevRoute && switchLoaderSheetRoute(prevRoute, currentSheetIdx - 1)}
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Tuyến tiếp theo"
                      disabled={!nextRoute}
                      onClick={() => nextRoute && switchLoaderSheetRoute(nextRoute, currentSheetIdx + 1)}
                    >
                      ›
                    </button>
                    <button type="button" className="icon-button" aria-label="Đóng" onClick={() => setLoaderSheet(null)}><CloseIcon /></button>
                  </div>
                </div>
                <div className="form-section">
                  <div className="section-title">
                    <span>Đang chọn</span>
                    <small>{loaderSheet.selected.length} người</small>
                  </div>
                  {loaderSheet.selected.length > 0 ? (
                    <div className="branch-entry-chips" aria-label="Người lên hàng đã chọn">
                      {loaderSheet.selected.map((loader) => (
                        <div className="branch-chip loader-chip" key={loader}>
                          <span>{loader}</span>
                          <button type="button" className="chip-button" onClick={() => toggleLoaderInSheet(loader)}>×</button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="loader-empty-hint">Chưa có người lên hàng. Chạm tên bên dưới để chọn.</p>
                  )}
                </div>
                <div className="form-section">
                  <div className="section-title">
                    <span>Danh sách lên hàng</span>
                    <small>Chạm để chọn / bỏ chọn</small>
                  </div>
                  {loaderOptions.length > 0 ? (
                    <div className="check-grid">
                      {loaderOptions.map((loader) => {
                        const active = loaderSheet.selected.some((item) => normalizeText(item) === normalizeText(loader));
                        return (
                          <button
                            key={loader}
                            type="button"
                            className={`loader-pill-option ${active ? "is-selected" : ""}`}
                            onClick={() => toggleLoaderInSheet(loader)}
                          >
                            {loader}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="loader-empty-hint">Chưa có tên nào trong danh mục Lên hàng. Anh vào menu Quản lý danh mục để thêm tên kế toán trước nhé.</p>
                  )}
                </div>
                <div className="sheet-actions loader-sheet-actions">
                  <button type="submit" className="primary-button" disabled={loaderSheet.saving}>Lưu</button>
                </div>
              </form>
            </section>
          </div>
        );
      })()}

      {branchManagerOpen && (
        <div className="dialog-backdrop">
          <section className="manager-dialog as-panel">
            <div className="sheet-header">
              <div>
                <p className="eyebrow">Danh mục</p>
                <h2>Quản lý danh mục</h2>
              </div>
              <button className="icon-button" onClick={() => setBranchManagerOpen(false)}><CloseIcon /></button>
            </div>
            <div className="manager-add">
              <label>
                <span>Thêm chi nhánh</span>
                <input value={newBranchName} disabled={managerBusy === "add"} onChange={(event) => setNewBranchName(event.target.value)} onKeyDown={(event) => event.key === "Enter" && addBranchToCatalog()} placeholder="Nhập tên chi nhánh mới" />
              </label>
              <button className="primary-button" onClick={addBranchToCatalog} disabled={Boolean(managerBusy)}>
                {managerBusy === "add" ? "Đang thêm" : "Thêm"}
              </button>
            </div>
            {managerBusy && <p className="manager-status">Đang xử lý, anh chờ chút nhé...</p>}
            <label className="manager-search">
              <span>Tìm trong danh mục</span>
              <input value={catalogSearch} onChange={(event) => setCatalogSearch(event.target.value)} placeholder="Tìm chi nhánh..." />
            </label>
            <div className="manager-list">
              {catalogBranches.map((branch) => {
                const isRenamingThisBranch =
                  managerBusy.startsWith("rename:") &&
                  renamingBranch &&
                  [renamingBranch.oldName, renamingBranch.nextName].some((name) => normalizeText(name) === normalizeText(branch));
                const isDeletingThisBranch = managerBusy === `delete:${branch}`;
                const isRowBusy = isRenamingThisBranch || isDeletingThisBranch;

                return (
                  <div className={`manager-row ${isRowBusy ? "is-busy" : ""}`} key={branch}>
                    <input className="manager-branch-input" defaultValue={branch} disabled={isRowBusy} />
                    <button className="manager-icon-button save" disabled={Boolean(managerBusy)} onClick={(event) => renameBranch(branch, event.currentTarget.parentElement.querySelector("input"))}>
                      {isRenamingThisBranch ? <SpinnerIcon /> : <CheckIcon />}
                    </button>
                    <button className="manager-icon-button delete" disabled={Boolean(managerBusy)} onClick={() => deleteBranch(branch)}>
                      {isDeletingThisBranch ? <SpinnerIcon /> : <CloseIcon />}
                    </button>
                  </div>
                );
              })}
            </div>
            <section className="catalog-manager-section">
              <h3>Tài xế</h3>
              <div className="manager-add">
                <label>
                  <span>Thêm tài xế</span>
                  <input value={newDriverName} disabled={Boolean(managerBusy)} onChange={(event) => setNewDriverName(event.target.value)} onKeyDown={(event) => event.key === "Enter" && addDriversToCatalog()} placeholder="Nhập tên tài xế" />
                </label>
                <button className="primary-button" onClick={addDriversToCatalog} disabled={Boolean(managerBusy)}>{managerBusy === "add-driver" ? "Đang thêm" : "Thêm"}</button>
              </div>
              <div className="manager-list compact">
                {catalogDrivers.map((driver) => {
                  const busy = managerBusy === `rename-driver:${driver}` || managerBusy === `delete-driver:${driver}`;
                  return <div className={`manager-row ${busy ? "is-busy" : ""}`} key={driver}>
                    <input className="manager-branch-input" defaultValue={driver} disabled={busy} />
                    <button className="manager-icon-button save" disabled={Boolean(managerBusy)} onClick={(event) => renameDriverInCatalog(driver, event.currentTarget.parentElement.querySelector("input"))}>{managerBusy === `rename-driver:${driver}` ? <SpinnerIcon /> : <CheckIcon />}</button>
                    <button className="manager-icon-button delete" disabled={Boolean(managerBusy)} onClick={() => deleteDriverFromCatalog(driver)}>{managerBusy === `delete-driver:${driver}` ? <SpinnerIcon /> : <CloseIcon />}</button>
                  </div>;
                })}
              </div>
            </section>
            <section className="catalog-manager-section">
              <h3>Lên hàng (Kế toán)</h3>
              <div className="manager-add">
                <label>
                  <span>Thêm người lên hàng</span>
                  <input value={newLoaderName} disabled={Boolean(managerBusy)} onChange={(event) => setNewLoaderName(event.target.value)} onKeyDown={(event) => event.key === "Enter" && addLoadersToCatalog()} placeholder="Nhập tên (vd: Ý, My, Thuý)" />
                </label>
                <button className="primary-button" onClick={addLoadersToCatalog} disabled={Boolean(managerBusy)}>{managerBusy === "add-loader" ? "Đang thêm" : "Thêm"}</button>
              </div>
              <div className="manager-list compact">
                {catalogLoaders.map((loader) => {
                  const busy = managerBusy === `rename-loader:${loader}` || managerBusy === `delete-loader:${loader}`;
                  return <div className={`manager-row ${busy ? "is-busy" : ""}`} key={loader}>
                    <input className="manager-branch-input" defaultValue={loader} disabled={busy} />
                    <button className="manager-icon-button save" disabled={Boolean(managerBusy)} onClick={(event) => renameLoaderInCatalog(loader, event.currentTarget.parentElement.querySelector("input"))}>{managerBusy === `rename-loader:${loader}` ? <SpinnerIcon /> : <CheckIcon />}</button>
                    <button className="manager-icon-button delete" disabled={Boolean(managerBusy)} onClick={() => deleteLoaderFromCatalog(loader)}>{managerBusy === `delete-loader:${loader}` ? <SpinnerIcon /> : <CloseIcon />}</button>
                  </div>;
                })}
              </div>
            </section>
            <section className="catalog-manager-section">
              <h3>Xe</h3>
              <div className="manager-add vehicle-manager-add">
                <label>
                  <span>Thêm xe</span>
                  <input value={newVehicleName} disabled={Boolean(managerBusy)} onChange={(event) => setNewVehicleName(event.target.value)} onKeyDown={(event) => event.key === "Enter" && addVehicleToCatalog()} placeholder="Ví dụ: HINO|66A-123.45" />
                </label>
                <label>
                  <span>Kho</span>
                  <select value={newVehicleWarehouse} disabled={Boolean(managerBusy)} onChange={(event) => setNewVehicleWarehouse(event.target.value)}>{WAREHOUSES.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select>
                </label>
                <button className="primary-button" onClick={addVehicleToCatalog} disabled={Boolean(managerBusy)}>{managerBusy === "add-vehicle" ? "Đang thêm" : "Thêm"}</button>
              </div>
              <div className="manager-list compact">
                {catalogVehicles.map((vehicle) => {
                  const busy = managerBusy === `rename-vehicle:${vehicle.name}` || managerBusy === `delete-vehicle:${vehicle.name}`;
                  return <div className={`manager-row vehicle-manager-row ${busy ? "is-busy" : ""}`} key={vehicle.name}>
                    <input className="manager-branch-input" defaultValue={vehicle.name} disabled={busy} />
                    <select defaultValue={vehicle.warehouse} disabled={busy}>{WAREHOUSES.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select>
                    <button className="manager-icon-button save" disabled={Boolean(managerBusy)} onClick={(event) => { const row = event.currentTarget.parentElement; renameVehicleInCatalog(vehicle.name, row.querySelector("input"), row.querySelector("select").value); }}>{managerBusy === `rename-vehicle:${vehicle.name}` ? <SpinnerIcon /> : <CheckIcon />}</button>
                    <button className="manager-icon-button delete" disabled={Boolean(managerBusy)} onClick={() => deleteVehicleFromCatalog(vehicle.name)}>{managerBusy === `delete-vehicle:${vehicle.name}` ? <SpinnerIcon /> : <CloseIcon />}</button>
                  </div>;
                })}
              </div>
            </section>
          </section>
        </div>
      )}
    </div>
  );
}

function RouteRow({ route, index, onEdit, onEditLoaders, drag, setDrag, dropPreview }) {
  function previewClass(id, branchIndex = null) {
    if (!dropPreview) return "";
    if (branchIndex === null && dropPreview.type === "route" && dropPreview.targetId === id) return `is-drop-target drop-${dropPreview.position}`;
    if (dropPreview.type === "branch" && dropPreview.routeId === id && dropPreview.targetIndex === branchIndex) return `is-drop-target drop-${dropPreview.position}`;
    return "";
  }

  return (
    <div
      className={`route-row ${previewClass(route.id)} ${drag?.type === "route" && drag.sourceId === route.id ? "is-dragging" : ""}`}
      data-route-id={route.id}
      data-warehouse-id={route.warehouse}
      role="row"
      onClick={onEdit}
    >
      <div className="route-cell route-name" data-label="Tuyến">
        <button
          type="button"
          className={`route-drag-handle ${drag?.type === "route" && drag.sourceId === route.id ? "is-dragging" : ""}`}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setDrag({ type: "route", sourceId: route.id, warehouse: route.warehouse });
          }}
        >
          <ListIcon />
        </button>
        <strong>Tuyến {index + 1}</strong>
      </div>
      <div className="route-cell branch-cell" data-label="Chi nhánh">
        {route.branches.map((branch, branchIndex) => (
          <span
            key={`${branch}-${branchIndex}`}
            className={`branch-token ${previewClass(route.id, branchIndex)} ${drag?.type === "branch" && drag.routeId === route.id && drag.sourceIndex === branchIndex ? "is-dragging" : ""}`}
            data-branch-route-id={route.id}
            data-branch-index={branchIndex}
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setDrag({ type: "branch", routeId: route.id, sourceIndex: branchIndex });
            }}
          >
            {branch}
          </span>
        ))}
      </div>
      <div className="route-cell" data-label="Tài xế">{route.driverIds.join(" + ") || "Chưa chọn tài xế"}</div>
      <div
        className="route-cell loader-cell"
        data-label="Lên hàng"
        onClick={(event) => {
          event.stopPropagation();
          onEditLoaders();
        }}
      >
        {route.loaders?.length ? (
          <>
            {route.loaders.map((loader, loaderIndex) => (
              <span key={`${loader}-${loaderIndex}`} className="loader-token">
                {loader}
              </span>
            ))}
            <button
              type="button"
              className="loader-add-pill is-compact"
              aria-label="Thêm người lên hàng"
              onClick={(event) => {
                event.stopPropagation();
                onEditLoaders();
              }}
            >
              +
            </button>
          </>
        ) : (
          <button
            type="button"
            className="loader-add-pill"
            aria-label="Thêm người lên hàng"
            onClick={(event) => {
              event.stopPropagation();
              onEditLoaders();
            }}
          >
            +
          </button>
        )}
      </div>
      <div className="route-cell vehicle-cell" data-label="Xe">{renderVehicleName(route.vehicleId || "Chưa chọn xe")}</div>
    </div>
  );
}

function renderVehicleName(value) {
  const sections = getVehicleNameSections(value);
  if (sections.length < 2) return <span className="vehicle-name-main">{sections[0] || ""}</span>;
  return (
    <span className="vehicle-name-wrap">
      <span className="vehicle-name-main">{sections[0]}</span>
      {sections.slice(1).map((section, index) => <span key={`${section}-${index}`} className="vehicle-plate">{section}</span>)}
    </span>
  );
}

function getVehicleNameSections(value) {
  const text = String(value || "").trim();
  const delimiterIndex = text.indexOf("|");
  if (delimiterIndex >= 0) {
    return [text.slice(0, delimiterIndex + 1).trim(), text.slice(delimiterIndex + 1).trim()].filter(Boolean);
  }
  const plateMatch = text.match(/^(.+?)(\s*\(.+\))$/);
  return plateMatch ? [plateMatch[1].trim(), plateMatch[2].trim()] : [text];
}

function shiftDate(amount, value, setDate) {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + amount);
  setDate(formatDateInput(date));
}

function formatDateInput(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function createClientId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `route-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function buildRouteFromForm(form, fallbackSortOrder) {
  const branches = (form.branches || []).map(toTitleCase).filter(Boolean);
  const driverIds = (form.driverIds || []).map(toTitleCase).filter(Boolean);
  const loaders = (form.loaders || []).map(toTitleCase).filter(Boolean);
  const vehicleId = String(form.vehicleId || "").trim().toLocaleUpperCase("vi");
  return {
    id: form.id || createClientId(),
    date: form.date,
    warehouse: isWarehouseId(form.warehouse) ? form.warehouse : DEFAULT_WAREHOUSE_ID,
    title: branches.join(" - ") || "Tuyến mới",
    vehicle: vehicleId,
    sortOrder: Number(form.sortOrder || fallbackSortOrder || Date.now()),
    branches,
    driverIds,
    loaders,
    vehicleId
  };
}

function mergeBranchNames(current, nextNames) {
  const seen = new Set((current || []).map(normalizeText));
  const merged = [...(current || [])];
  nextNames.forEach((name) => {
    const clean = toTitleCase(name);
    const key = normalizeText(clean);
    if (clean && !seen.has(key)) {
      seen.add(key);
      merged.push(clean);
    }
  });
  return merged;
}

function sortByVietnameseName(items) {
  return [...items].sort((first, second) => first.localeCompare(second, "vi"));
}

function renameBranchInRoutes(items, oldName, nextName) {
  const oldKey = normalizeText(oldName);
  return items.map((route) => {
    const branches = route.branches.map((branch) => (normalizeText(branch) === oldKey ? nextName : branch));
    return {
      ...route,
      branches,
      title: branches.join(" - ")
    };
  });
}

function upsertRoute(items, route) {
  const next = [...items.filter((item) => item.id !== route.id), route];
  return next.sort((first, second) => Number(first.sortOrder || 0) - Number(second.sortOrder || 0));
}

function formatDisplayDate(value) {
  return new Intl.DateTimeFormat("vi-VN", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).format(new Date(`${value}T00:00:00`));
}

function createScheduleImageBlob({ routes, dateLabel, routeCount, warehouseName }) {
  const width = 1400;
  const margin = 48;
  const contentWidth = width - margin * 2;
  const columns = {
    route: 124,
    branch: 480,
    driver: 210,
    loader: 290,
    vehicle: 200
  };
  const palette = {
    bg: "#f7f3ea",
    card: "#fffaf1",
    white: "#ffffff",
    ink: "#17211f",
    muted: "#63706b",
    line: "#ddd4c3",
    softLine: "#eee5d6",
    primary: "#0f5f6a",
    primaryStrong: "#08444c",
    primarySoft: "#d9ecec",
    loaderBg: "#eaf5f5",
    loaderBorder: "#9bc7ca"
  };

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  ctx.font = "700 28px Inter, system-ui, sans-serif";

  const rowLayouts = routes.map((route, index) => {
    const branchLines = layoutChips(ctx, route.branches, columns.branch - 48);
    const driverLines = wrapText(ctx, route.driverIds.join(" + ") || "Chưa chọn tài xế", columns.driver - 36, "500 28px Inter, system-ui, sans-serif");
    const loaderLines = layoutChips(ctx, route.loaders || [], columns.loader - 40);
    const vehicleLines = wrapVehicleText(ctx, route.vehicleId || "Chưa chọn xe", columns.vehicle - 36, "900 24px Inter, system-ui, sans-serif");
    const contentHeight = Math.max(
      112,
      branchLines.height + 40,
      driverLines.length * 34 + 42,
      loaderLines.height ? loaderLines.height + 40 : 0,
      vehicleLines.length * 30 + 42
    );
    return { route, index, branchLines, driverLines, loaderLines, vehicleLines, height: contentHeight };
  });

  const headerHeight = 150;
  const tableHeadHeight = 58;
  const totalRowsHeight = rowLayouts.reduce((sum, row) => sum + row.height, 0);
  const height = margin + headerHeight + tableHeadHeight + totalRowsHeight + margin;

  canvas.width = width;
  canvas.height = height;

  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  roundRect(ctx, margin, margin, contentWidth, height - margin * 2, 10);
  ctx.fillStyle = palette.card;
  ctx.fill();
  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = palette.card;
  ctx.fillRect(margin + 1, margin + 1, contentWidth - 2, headerHeight - 1);
  ctx.fillStyle = palette.muted;
  ctx.font = "800 24px Inter, system-ui, sans-serif";
  ctx.fillText(`LỊCH XE ${String(warehouseName || "").toLocaleUpperCase("vi")}`, margin + 32, margin + 48);
  ctx.fillStyle = palette.ink;
  ctx.font = "900 42px Inter, system-ui, sans-serif";
  ctx.fillText(capitalizeFirst(dateLabel), margin + 32, margin + 102);

  const badgeText = `${routeCount} tuyến`;
  ctx.font = "900 24px Inter, system-ui, sans-serif";
  const badgeWidth = ctx.measureText(badgeText).width + 42;
  roundRect(ctx, width - margin - badgeWidth - 32, margin + 42, badgeWidth, 54, 999);
  ctx.fillStyle = palette.primarySoft;
  ctx.fill();
  ctx.fillStyle = palette.primaryStrong;
  ctx.fillText(badgeText, width - margin - badgeWidth - 11, margin + 77);

  let y = margin + headerHeight;
  ctx.strokeStyle = palette.line;
  ctx.beginPath();
  ctx.moveTo(margin, y);
  ctx.lineTo(width - margin, y);
  ctx.stroke();

  drawTableHead(ctx, margin, y, columns, tableHeadHeight, palette);
  y += tableHeadHeight;

  rowLayouts.forEach((layout) => {
    drawScheduleRow(ctx, margin, y, columns, layout, palette);
    y += layout.height;
  });

  ctx.save();
  ctx.globalAlpha = 0.26;
  ctx.fillStyle = palette.primaryStrong;
  ctx.font = "800 24px Inter, system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("Powered by Khoa Trần", width - margin, height - 18);
  ctx.restore();

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Canvas export failed"));
    }, "image/png", 0.96);
  });
}

function drawTableHead(ctx, x, y, columns, height, palette) {
  const labels = ["Tuyến", "Chi nhánh", "Tài xế", "Lên hàng", "Xe"];
  const widths = [columns.route, columns.branch, columns.driver, columns.loader, columns.vehicle];
  ctx.fillStyle = "#f4efe5";
  ctx.fillRect(x, y, widths.reduce((sum, width) => sum + width, 0), height);
  ctx.font = "900 20px Inter, system-ui, sans-serif";
  ctx.fillStyle = palette.muted;

  let cursor = x;
  labels.forEach((label, index) => {
    ctx.fillText(label.toUpperCase(), cursor + 18, y + 37);
    cursor += widths[index];
    if (index < labels.length - 1) drawVerticalLine(ctx, cursor, y, height, palette.line);
  });
}

function drawScheduleRow(ctx, x, y, columns, layout, palette) {
  const widths = [columns.route, columns.branch, columns.driver, columns.loader, columns.vehicle];
  const totalWidth = widths.reduce((sum, width) => sum + width, 0);
  ctx.fillStyle = layout.index % 2 ? "#fffdf8" : palette.white;
  ctx.fillRect(x, y, totalWidth, layout.height);

  let cursor = x;
  widths.slice(0, -1).forEach((width) => {
    cursor += width;
    drawVerticalLine(ctx, cursor, y, layout.height, palette.softLine);
  });
  drawHorizontalLine(ctx, x, y + layout.height, totalWidth, palette.softLine);

  ctx.fillStyle = "#f7f2e8";
  ctx.fillRect(x, y, columns.route, layout.height);
  ctx.fillStyle = palette.ink;
  ctx.font = "900 28px Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`Tuyến ${layout.index + 1}`, x + columns.route / 2, y + Math.min(70, layout.height / 2 + 10));
  ctx.textAlign = "left";

  drawChips(ctx, layout.branchLines.lines, x + columns.route + 24, y + 28, palette);
  drawWrappedCell(ctx, layout.driverLines, x + columns.route + columns.branch + 18, y + 44, "500 28px Inter, system-ui, sans-serif", palette.ink);
  if (layout.loaderLines.lines.length) {
    drawChips(
      ctx,
      layout.loaderLines.lines,
      x + columns.route + columns.branch + columns.driver + 20,
      y + 28,
      palette,
      {
        fill: palette.loaderBg,
        stroke: palette.loaderBorder,
        text: palette.primaryStrong
      }
    );
  }
  drawWrappedCell(
    ctx,
    layout.vehicleLines,
    x + columns.route + columns.branch + columns.driver + columns.loader + 18,
    y + 42,
    "900 24px Inter, system-ui, sans-serif",
    palette.primaryStrong,
    30
  );
}

function drawChips(ctx, lines, x, y, palette, colors = {}) {
  const fill = colors.fill || palette.card;
  const stroke = colors.stroke || palette.line;
  const text = colors.text || palette.ink;
  let cursorY = y;
  lines.forEach((line) => {
    let cursorX = x;
    line.forEach((chip) => {
      roundRect(ctx, cursorX, cursorY, chip.width, 42, 999);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = text;
      ctx.font = "800 25px Inter, system-ui, sans-serif";
      ctx.fillText(chip.label, cursorX + 20, cursorY + 28);
      cursorX += chip.width + 12;
    });
    cursorY += 54;
  });
}

function drawWrappedCell(ctx, lines, x, y, font, color, lineHeight = 34) {
  ctx.font = font;
  ctx.fillStyle = color;
  lines.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight));
}

function layoutChips(ctx, labels, maxWidth) {
  ctx.font = "800 25px Inter, system-ui, sans-serif";
  const lines = [];
  let line = [];
  let lineWidth = 0;
  labels.forEach((label) => {
    const width = Math.ceil(ctx.measureText(label).width + 40);
    if (line.length && lineWidth + width + 12 > maxWidth) {
      lines.push(line);
      line = [];
      lineWidth = 0;
    }
    line.push({ label, width });
    lineWidth += width + (line.length > 1 ? 12 : 0);
  });
  if (line.length) lines.push(line);
  return { lines, height: Math.max(42, lines.length * 54 - 12) };
}

function wrapText(ctx, text, maxWidth, font) {
  ctx.font = font;
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  words.forEach((word) => {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  });
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function wrapVehicleText(ctx, text, maxWidth, font) {
  return getVehicleNameSections(text)
    .map((section, index) => index === 0 ? section.replace(/\|\s*$/, "") : section)
    .flatMap((section) => wrapTextWithLongTokens(ctx, section, maxWidth, font));
}

function wrapTextWithLongTokens(ctx, text, maxWidth, font) {
  const lines = wrapText(ctx, text, maxWidth, font);
  return lines.flatMap((line) => (ctx.measureText(line).width > maxWidth ? breakLongText(ctx, line, maxWidth) : line));
}

function breakLongText(ctx, text, maxWidth) {
  const chunks = [];
  let chunk = "";
  String(text).split("").forEach((char) => {
    const next = `${chunk}${char}`;
    if (chunk && ctx.measureText(next).width > maxWidth) {
      chunks.push(chunk);
      chunk = char;
    } else {
      chunk = next;
    }
  });
  if (chunk) chunks.push(chunk);
  return chunks.length ? chunks : [""];
}

function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawVerticalLine(ctx, x, y, height, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y + height);
  ctx.stroke();
}

function drawHorizontalLine(ctx, x, y, width, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + width, y);
  ctx.stroke();
}

function capitalizeFirst(value) {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : "";
}

function TruckIcon() {
  return <svg viewBox="0 0 24 24"><path d="M4 7.5h9.5v7H4z" /><path d="M13.5 10h3.2l2.6 2.8v1.7h-5.8z" /><path d="M7 17.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm9.5 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" /></svg>;
}

function PlusIcon() {
  return <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>;
}

function CloseIcon() {
  return <svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12" /></svg>;
}

function CheckIcon() {
  return <svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6" /></svg>;
}

function CameraIcon() {
  return <svg viewBox="0 0 24 24"><path d="M4 8.5h3l1.5-2h7l1.5 2h3v10H4z" /><path d="M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" /></svg>;
}

function SpinnerIcon() {
  return <svg className="spinner-icon" viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 9 9" /></svg>;
}

function ListIcon() {
  return <svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16" /></svg>;
}
