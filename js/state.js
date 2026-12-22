// ============================================================================
// NutriTrack Pro — Camada de Estado, Datas (dd/mm/aaaa) e Migração (state.js)
// ============================================================================

const NT_STORAGE_KEY = "nutritrack_mateus_v5_state";
const NT_IDB_NAME = "nutritrack_pro_db";
const NT_IDB_VERSION = 2;
const NT_IDB_STORE = "kv";
const NT_IDB_BARCODE_STORE = "barcodeCache";
const NT_IDB_KEY = "state_latest";
let _ntIdbPromise = null;

function _openNTIdb() {
  if (_ntIdbPromise) return _ntIdbPromise;
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  _ntIdbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(NT_IDB_NAME, NT_IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(NT_IDB_STORE)) {
          db.createObjectStore(NT_IDB_STORE);
        }
        if (!db.objectStoreNames.contains(NT_IDB_BARCODE_STORE)) {
          db.createObjectStore(NT_IDB_BARCODE_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (e) {
      resolve(null);
    }
  });
  return _ntIdbPromise;
}

function idbGetBarcode(ean) {
  if (!ean) return Promise.resolve(null);
  return _openNTIdb().then((db) => {
    if (!db || !db.objectStoreNames.contains(NT_IDB_BARCODE_STORE)) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(NT_IDB_BARCODE_STORE, "readonly");
        const req = tx.objectStore(NT_IDB_BARCODE_STORE).get(String(ean));
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  });
}

function idbSetBarcode(ean, data) {
  if (!ean || !data) return Promise.resolve(false);
  return _openNTIdb().then((db) => {
    if (!db || !db.objectStoreNames.contains(NT_IDB_BARCODE_STORE)) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(NT_IDB_BARCODE_STORE, "readwrite");
        tx.objectStore(NT_IDB_BARCODE_STORE).put(data, String(ean));
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  });
}

function idbMirrorState(val) {
  _openNTIdb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(NT_IDB_STORE, "readwrite");
      tx.objectStore(NT_IDB_STORE).put(val, NT_IDB_KEY);
    } catch (e) {}
  });
}

function idbReadState() {
  return _openNTIdb().then((db) => {
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(NT_IDB_STORE, "readonly");
        const req = tx.objectStore(NT_IDB_STORE).get(NT_IDB_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  });
}

let _idbHydrating = false;

function idbHydrateIfLocalEmpty() {
  _idbHydrating = true;
  idbReadState().then((saved) => {
    _idbHydrating = false;
    if (saved && saved.version) {
      STATE = saved;
      safeSetJSON(NT_STORAGE_KEY, STATE);
      loadState();
      if (typeof renderAll === "function") renderAll();
      if (typeof showToast === "function") {
        showToast("Dados recuperados do backup interno (IndexedDB)");
      }
    } else {
      idbMirrorState(STATE);
    }
  });
}

function safeGetJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed !== null && parsed !== undefined ? parsed : fallback;
  } catch (e) {
    return fallback;
  }
}

let _lastStorageErrorToastTs = 0;

function safeSetJSON(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
    return true;
  } catch (e) {
    console.error("[NutriTrack] Erro ao salvar no localStorage:", e);
    if (Date.now() - _lastStorageErrorToastTs > 5000 && typeof showToast === "function") {
      _lastStorageErrorToastTs = Date.now();
      const msg = e && e.name === "QuotaExceededError"
        ? "Armazenamento cheio! Exporte um backup .JSON."
        : "Falha ao salvar dados no celular. Faça um backup.";
      showToast(msg);
    }
    return false;
  }
}

function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === "function") {
      navigator.storage.persist().catch(() => {});
    }
  } catch (e) {}
}

function makeClientId(prefix = "nt") {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

// --- Utilitários Canônicos de Data (Formato oficial: dd/mm/aaaa) ---
function todayBR() {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function isValidBRDate(str) {
  if (!str || typeof str !== "string") return false;
  const m = str.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return false;
  const dd = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  const yyyy = parseInt(m[3], 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || yyyy < 2020 || yyyy > 2100) return false;
  const dt = new Date(yyyy, mm - 1, dd, 12, 0, 0);
  return dt.getFullYear() === yyyy && dt.getMonth() === mm - 1 && dt.getDate() === dd;
}

function brToIso(dateBR) {
  if (!dateBR || typeof dateBR !== "string") return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateBR)) return dateBR;
  const parts = dateBR.trim().split("/");
  if (parts.length !== 3) return "";
  return `${parts[2]}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
}

function isoToBR(iso) {
  if (!iso || typeof iso !== "string") return "";
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(iso)) return iso;
  const parts = iso.trim().split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2].padStart(2, "0")}/${parts[1].padStart(2, "0")}/${parts[0]}`;
}

function brToTimestamp(dateBR) {
  const iso = brToIso(dateBR);
  if (!iso) return Date.now();
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0).getTime();
}

function timestampToBR(ts) {
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function shortBR(dateBR) {
  if (!dateBR) return "";
  const parts = dateBR.split("/");
  return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : dateBR;
}

function addDaysBR(dateBR, deltaDays) {
  const ts = brToTimestamp(dateBR);
  const d = new Date(ts);
  d.setDate(d.getDate() + deltaDays);
  return timestampToBR(d.getTime());
}

function detectCurrentPeriod() {
  const hr = new Date().getHours();
  if (hr < 12) return "manha";
  if (hr < 18) return "tarde";
  return "noite";
}

// Normaliza combo garantindo yieldGrams (Peso Total Pronto da receita/combo)
function normalizeCombo(combo, idx = 0) {
  const items = Array.isArray(combo.items)
    ? combo.items.map(it => ({ id: it.id, g: Math.max(0.1, parseFloat(it.g) || 0) }))
    : [];
  const rawSum = Math.round(items.reduce((acc, it) => acc + it.g, 0));
  const yieldGrams = parseFloat(combo.yieldGrams) > 0 ? Math.round(parseFloat(combo.yieldGrams)) : Math.max(1, rawSum);
  return {
    id: combo.id || `combo_${idx}_${Date.now()}`,
    client_id: combo.client_id || makeClientId("ntc"),
    name: combo.name || `Combo ${idx + 1}`,
    meal: combo.meal || "Almoço",
    yieldGrams: yieldGrams,
    default: Boolean(combo.default),
    items: items
  };
}

// Normaliza pesagem / análise corporal
function normalizeWeightEntry(w, idx = 0) {
  const dateBR = w.date && isValidBRDate(w.date)
    ? w.date
    : (w.iso ? isoToBR(w.iso) : todayBR());
  const iso = brToIso(dateBR);
  return {
    id: w.id || `w_${Date.now()}_${idx}`,
    client_id: w.client_id || makeClientId("ntw"),
    date: dateBR,
    iso: iso,
    ts: brToTimestamp(dateBR),
    etapa: w.etapa || "Etapa 4",
    w: Math.round((parseFloat(w.w) || 70.2) * 100) / 100,
    period: ["manha", "tarde", "noite"].includes(w.period) ? w.period : "noite",
    waist: w.waist !== null && w.waist !== undefined && w.waist !== "" ? Math.round(parseFloat(w.waist) * 10) / 10 : null,
    bf: w.bf !== null && w.bf !== undefined && w.bf !== "" ? Math.round(parseFloat(w.bf) * 10) / 10 : null,
    notes: w.notes || ""
  };
}

function buildInitialState() {
  const defaultProfile = window.NT_DATA.profiles.find(p => p.id === "cut_train") || window.NT_DATA.profiles[0];
  const defaultTarget = {
    id: defaultProfile.id,
    name: defaultProfile.name,
    kcal: defaultProfile.kcal,
    p: defaultProfile.p,
    c: defaultProfile.c,
    g: defaultProfile.g,
    f: defaultProfile.f || 25
  };

  // Migração automática caso o usuário já tenha dados na v4.2
  const legacyCustomFoods = safeGetJSON("nt_custom_foods", []);
  const legacyTarget = safeGetJSON("nt_target", null);
  const legacyCombos = safeGetJSON("nt_combos", null);
  const legacyDaily = safeGetJSON("nt_daily", []);
  const legacyDayKey = localStorage.getItem("nt_current_day_key") || "";
  const legacyWeights = safeGetJSON("nt_weights_v42", []);

  // 1. Alimentos customizados
  const customFoods = Array.isArray(legacyCustomFoods)
    ? legacyCustomFoods.map((cf, i) => {
        const kcal = parseFloat(cf.kcal) || 0;
        const p = parseFloat(cf.p) || 0;
        const eff = kcal > 0 ? Math.round((p / kcal) * 1000) / 10 : 0;
        return {
          id: cf.id || `cust_${Date.now()}_${i}`,
          client_id: cf.client_id || makeClientId("ntf"),
          name: cf.name || "Alimento Customizado",
          cat: cf.cat || "7. Refeição Social / Estimada",
          medida: cf.medida || "Porção 100g",
          pesoBase: parseFloat(cf.pesoBase) || 100,
          kcal: kcal,
          p: p,
          c: parseFloat(cf.c) || 0,
          g: parseFloat(cf.g) || 0,
          f: parseFloat(cf.f) || 0,
          eff: eff,
          q1: eff >= 19.0,
          src: cf.src || "Seu Item",
          tbca: false,
          custom: true
        };
      })
    : [];

  // 2. Combos: preserva os 5 combos padrão oficiais atualizados (com Mix Vegetais e Leite Desnatado) + quaisquer combos extras criados pelo usuário
  const defaultCombos = window.NT_DATA.defaultCombos.map((c, i) => normalizeCombo(c, i));
  let combos = [...defaultCombos];
  if (Array.isArray(legacyCombos) && legacyCombos.length > 5) {
    legacyCombos.slice(5).forEach((lc, idx) => {
      combos.push(normalizeCombo(lc, 100 + idx));
    });
  }

  // 3. Pesagens: usa as 51 pesagens reais oficiais + quaisquer pesagens novas pós 02/09/2026
  const seedWeights = window.NT_DATA.officialWeights.map((w, i) => normalizeWeightEntry(w, i));
  const seedDates = new Set(seedWeights.map(x => x.iso));
  if (Array.isArray(legacyWeights)) {
    legacyWeights.forEach((lw, idx) => {
      if (lw && lw.iso && lw.iso > "2026-09-02" && !seedDates.has(lw.iso)) {
        seedWeights.push(normalizeWeightEntry(lw, 200 + idx));
      }
    });
  }
  seedWeights.sort((a, b) => a.ts - b.ts);

  // 4. Logs por data (dd/mm/aaaa)
  const logsByDate = {};
  if (Array.isArray(legacyDaily) && legacyDaily.length > 0) {
    const targetDateBR = legacyDayKey && /^\d{4}-\d{2}-\d{2}$/.test(legacyDayKey)
      ? isoToBR(legacyDayKey)
      : todayBR();
    logsByDate[targetDateBR] = legacyDaily.map((it, idx) => ({
      id: it.id || Date.now() + idx,
      client_id: makeClientId("ntl"),
      date: targetDateBR,
      meal: it.meal || "Almoço",
      foodId: it.foodId,
      grams: parseFloat(it.grams) || 100,
      note: it.note || "",
      createdAt: new Date().toISOString()
    }));
  }

  // 5. Meta ativa
  const activeTarget = legacyTarget && typeof legacyTarget.kcal === "number"
    ? {
        id: legacyTarget.id || "custom",
        name: legacyTarget.name || `🎯 Meta (${legacyTarget.kcal} kcal)`,
        kcal: legacyTarget.kcal,
        p: legacyTarget.p || 165,
        c: legacyTarget.c || 116,
        g: legacyTarget.g || 41,
        f: legacyTarget.f || 25
      }
    : defaultTarget;

  return {
    version: "5.0",
    theme: "dark",
    activeTarget: activeTarget,
    targetsByDate: {},
    logsByDate: logsByDate,
    wellnessByDate: {},
    customFoods: customFoods,
    combos: combos,
    weights: seedWeights,
    // Estrutura já preparada para a Etapa 2 (Sincronização Excel Desktop/Mobile)
    syncQueue: [],
    configDirty: false,
    lastSyncAt: null,
    lastExcelMtime: null,
    serverUrl: ""
  };
}

let STATE = null;
let ALL_FOODS = [];

function rebuildAllFoods() {
  ALL_FOODS = [...(STATE.customFoods || []), ...window.NT_DATA.foods];
}

function loadState() {
  const existing = safeGetJSON(NT_STORAGE_KEY, null);
  if (existing && existing.version) {
    STATE = existing;
    if (!STATE.logsByDate || typeof STATE.logsByDate !== "object") STATE.logsByDate = {};
    if (!STATE.wellnessByDate || typeof STATE.wellnessByDate !== "object") STATE.wellnessByDate = {};
    if (!STATE.targetsByDate || typeof STATE.targetsByDate !== "object") STATE.targetsByDate = {};
    if (!Array.isArray(STATE.customFoods)) STATE.customFoods = [];
    if (!Array.isArray(STATE.combos) || STATE.combos.length === 0) {
      STATE.combos = window.NT_DATA.defaultCombos.map((c, i) => normalizeCombo(c, i));
    } else {
      STATE.combos = STATE.combos.map((c, i) => normalizeCombo(c, i));
    }
    if (!Array.isArray(STATE.weights) || STATE.weights.length === 0) {
      STATE.weights = window.NT_DATA.officialWeights.map((w, i) => normalizeWeightEntry(w, i));
    } else {
      STATE.weights = STATE.weights.map((w, i) => normalizeWeightEntry(w, i)).sort((a, b) => a.ts - b.ts);
    }
    if (!Array.isArray(STATE.syncQueue)) STATE.syncQueue = [];
  } else {
    STATE = buildInitialState();
    saveState(true);
  }
  rebuildAllFoods();
  if (typeof idbHydrateIfLocalEmpty === "function" && !existing) {
    idbHydrateIfLocalEmpty();
  }
  return STATE;
}

function saveState(skipIdb = false) {
  if (!skipIdb && !_idbHydrating) {
    idbMirrorState(STATE);
  }
  return safeSetJSON(NT_STORAGE_KEY, STATE);
}

function findFood(foodId) {
  return ALL_FOODS.find(f => f.id === foodId) || null;
}

function getTargetForDate(dateBR) {
  return STATE.targetsByDate[dateBR] || STATE.activeTarget;
}

function getLogsForDate(dateBR) {
  return STATE.logsByDate[dateBR] || [];
}

function buildFoodSnapshot(food) {
  if (!food || typeof food !== "object") return null;
  return {
    name: food.name || "",
    kcal: Number(food.kcal) || 0,
    p: Number(food.p) || 0,
    c: Number(food.c) || 0,
    g: Number(food.g) || 0,
    f: Number(food.f) || 0
  };
}

function getWellnessForDate(dateBR, create = false) {
  if (!STATE.wellnessByDate || typeof STATE.wellnessByDate !== "object") STATE.wellnessByDate = {};
  if (STATE.wellnessByDate[dateBR]) return STATE.wellnessByDate[dateBR];
  const emptyObj = {
    workoutType: "",      // "" | "musculacao" | "corrida" | "ambos" | "descanso"
    intensity: "",        // "" | "leve" | "moderado" | "intenso"
    durationMin: null,    // ex: 45, 60
    runKm: null,          // ex: 5.0
    waterMl: 0,
    sleepH: null,         // ex: 7, 7.5
    energy: null,         // 1..5
    hunger: null          // 1..5
  };
  if (create) {
    STATE.wellnessByDate[dateBR] = emptyObj;
    return STATE.wellnessByDate[dateBR];
  }
  return emptyObj;
}

function getConsistencyStats(days = 14) {
  const baseBR = window.ACTIVE_DATE_BR || todayBR();
  let loggedDays = 0;
  let proteinOkDays = 0;
  for (let i = 0; i < days; i++) {
    const d = addDaysBR(baseBR, -i);
    const tot = computeDayTotals(d);
    const tgt = getTargetForDate(d);
    if (tot.count > 0) {
      loggedDays++;
      if (tgt.p > 0 && tot.p >= tgt.p * 0.9) proteinOkDays++;
    }
  }
  return {
    days,
    loggedDays,
    loggedPct: Math.round((loggedDays / days) * 100),
    proteinOkDays,
    proteinPct: Math.round((proteinOkDays / days) * 100)
  };
}

function computeDayTotals(dateBR) {
  const items = getLogsForDate(dateBR);
  let kcal = 0, p = 0, c = 0, g = 0, f = 0;
  items.forEach(it => {
    const food = findFood(it.foodId) || it.foodSnapshot;
    if (food) {
      const m = (parseFloat(it.grams) || 0) / 100;
      kcal += (food.kcal || 0) * m;
      p += (food.p || 0) * m;
      c += (food.c || 0) * m;
      g += (food.g || 0) * m;
      f += (food.f || 0) * m;
    }
  });
  return { kcal, p, c, g, f, count: items.length };
}

// Enfileira operação para futura sincronização com Excel (compactação inteligente)
function queueSyncOp(entity, op, item, isNew = false) {
  if (!Array.isArray(STATE.syncQueue)) STATE.syncQueue = [];
  const cid = item.client_id || makeClientId("nt");
  const idx = STATE.syncQueue.findIndex(q => q.entity === entity && q.client_id === cid);
  if (op === "delete" && idx >= 0 && STATE.syncQueue[idx].isNew) {
    STATE.syncQueue.splice(idx, 1);
    return;
  }
  const entry = {
    opId: makeClientId("op"),
    entity: entity,
    op: op,
    isNew: idx >= 0 ? STATE.syncQueue[idx].isNew : isNew,
    client_id: cid,
    payload: item,
    updatedAt: new Date().toISOString()
  };
  if (idx >= 0) STATE.syncQueue[idx] = entry;
  else STATE.syncQueue.push(entry);
}
