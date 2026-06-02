/**
 * 持久化存储模块 — localStorage + IndexedDB
 * Persistence layer — localStorage (metadata) + IndexedDB (model binaries)
 */

function saveJSON(key, data) {
  try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* quota */ }
}
function loadJSON(key, fallback) {
  try { const r = localStorage.getItem(key); return r ? JSON.parse(r) : fallback; } catch { return fallback; }
}

// ═══════════════════════════════════════════════
//  IndexedDB — 模型二进制文件
// ═══════════════════════════════════════════════
const DB_NAME = "yolo-models";
const DB_VERSION = 1;
const STORE_NAME = "files";

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveModelFile(file) {
  const db = await openDB();
  const id = crypto.randomUUID();
  const bytes = await file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put({ id, bytes });
    tx.oncomplete = () => { db.close(); resolve(id); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function loadModelFile(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => {
      db.close();
      if (!req.result) { resolve(null); return; }
      const blob = new Blob([req.result.bytes], { type: "application/octet-stream" });
      resolve({ url: URL.createObjectURL(blob) });
    };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

export async function deleteModelFile(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

function clearModelFilesDB() {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
  });
}

// ═══════════════════════════════════════════════
//  localStorage
// ═══════════════════════════════════════════════

// ─── 当前配置 ─────────────────────────────────

export function saveCurrentConfig(cfg) {
  saveJSON("cfg-task", cfg.task);
  saveJSON("cfg-model", cfg.model);
  saveJSON("cfg-backend", cfg.backend);
  saveJSON("cfg-threads", cfg.numThreads);
  saveJSON("cfg-imgsz", cfg.imgszType);
  saveJSON("cfg-score-threshold", cfg.scoreThreshold);
}

export function loadCurrentConfig() {
  return {
    task: loadJSON("cfg-task", "detect"),
    model: loadJSON("cfg-model", "yolo26n"),
    backend: loadJSON("cfg-backend", "wasm"),
    numThreads: loadJSON("cfg-threads", 1),
    imgszType: loadJSON("cfg-imgsz", "dynamic"),
    scoreThreshold: loadJSON("cfg-score-threshold", 0.45),
  };
}

// ─── 自定义模型元数据 ──────────────────────────

export function saveCustomModelsMeta(meta) { saveJSON("custom-models", meta); }
export function loadCustomModelsMeta() { return loadJSON("custom-models", []); }

// ─── 自定义类别 ────────────────────────────────

export function saveCustomClasses(map) {
  const obj = {};
  for (const [k, v] of map) obj[k] = v;
  saveJSON("custom-classes", obj);
}
export function loadCustomClasses() { return loadJSON("custom-classes", {}); }

// ─── 类别过滤器 ────────────────────────────────
// key: model name, value: number[] of enabled class indices (null = all enabled)

export function saveClassFilter(key, arr) {
  const all = loadJSON("class-filters", {});
  if (arr === null) {
    delete all[key];
  } else {
    all[key] = arr;
  }
  saveJSON("class-filters", all);
}
export function loadClassFilter(key) {
  const all = loadJSON("class-filters", {});
  const val = all[key];
  return Array.isArray(val) ? val : null;
}

// ─── 内置模型缓存 ────────────────────────────

const BUILTIN_CACHE_PREFIX = "builtin:";

export async function saveBuiltinModelCache(name, bytes) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put({ id: BUILTIN_CACHE_PREFIX + name, bytes });
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function loadBuiltinModelCache(name) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(BUILTIN_CACHE_PREFIX + name);
    req.onsuccess = () => {
      db.close();
      if (!req.result) { resolve(null); return; }
      const blob = new Blob([req.result.bytes], { type: "application/octet-stream" });
      resolve({ url: URL.createObjectURL(blob) });
    };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

export async function deleteBuiltinModelCache(name) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(BUILTIN_CACHE_PREFIX + name);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export function saveCachedBuiltinNames(names) { saveJSON("cached-builtin-names", names); }
export function loadCachedBuiltinNames() { return loadJSON("cached-builtin-names", []); }

// ─── 板块折叠状态 ────────────────────────────

export function saveSectionCollapsed(collapsed) {
  saveJSON("section-collapsed", collapsed);
}
export function loadSectionCollapsed() {
  return loadJSON("section-collapsed", {});
}

// ─── 全部清除 ─────────────────────────────────
export async function clearAllStorage() {
  const keys = ["lang", "cfg-task", "cfg-model", "cfg-backend", "cfg-threads",
    "cfg-imgsz", "cfg-score-threshold", "custom-models", "custom-classes", "class-filters", "cached-builtin-names", "split-right-ratio", "theme", "section-collapsed", "panel-visible"];
  for (const k of keys) localStorage.removeItem(k);
  await clearModelFilesDB();
}
