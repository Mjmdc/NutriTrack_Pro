// ============================================================================
// NutriTrack Pro — Controlador Principal de Interface e Fluxos v6.0 (app.js)
// ============================================================================

window.ACTIVE_DATE_BR = todayBR();

let activeTabId = "home";
let activeLancarView = "foods"; // "foods" | "combos"
let selectedFoodId = "f1";
let selectedLancarCat = "ALL";
let selectedDbFilter = "ALL";
let stagedItems = [];
let salvaMetaFraction = 0.5; // 25%, 50% ou 100%
let hudMode = "remain"; // "remain" | "eaten" (H1)

let selectedWeightPeriod = "noite";
let selectedWeightWindow = 360;

// Modais de Combos / Porções / Edição de Item / Batch 2
let editingComboIdx = null;
let modalComboWorkingItems = [];
let pendingDeleteComboIdx = null;
let portionComboIdx = null;
let editingLogRef = null; // { dateBR, logKey }
let launchInputMode = "grams"; // "grams" | "p" | "c" | "g" (L1)
let editingCustomFoodId = null; // B1
let pendingFoodBarcode = ""; // L6
let pendingFoodSrc = "Seu Item"; // L6
let barcodeStream = null;
let barcodeScanTimer = null;
let barcodeScanActive = false;

window.addEventListener("pagehide", () => {
  if (typeof stopBarcodeCamera === "function") stopBarcodeCamera();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && typeof stopBarcodeCamera === "function") stopBarcodeCamera();
});

// Chips limpos na aba Lançar (zero emojis)
const LANCAR_CHIPS = [
  { id: "ALL", label: "Todos" },
  { id: "Q1", label: "Q1 Proteína" },
  { id: "FREQ", label: "Frequentes" },
  { id: "CUSTOM", label: "Meus" },
  { id: "TBCA", label: "TBCA" },
  { id: "1. Proteína Magra Base", label: "Magras" },
  { id: "2. Proteína Moderada & Lácteos", label: "Lácteos" },
  { id: "3. Suplementos", label: "Suplementos" },
  { id: "4. Carboidrato Base", label: "Carbos" },
  { id: "5. Vegetais & Fibras", label: "Vegetais" },
  { id: "6. Gorduras Adicionadas", label: "Gorduras" },
  { id: "7. Refeição Social / Estimada", label: "Social" }
];

const SVG_SUN = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="4"/><line x1="12" y1="20" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="6.34" y2="6.34"/><line x1="17.66" y1="17.66" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="4" y2="12"/><line x1="20" y1="12" x2="22" y2="12"/><line x1="4.93" y1="19.07" x2="6.34" y2="17.66"/><line x1="17.66" y1="6.34" x2="19.07" y2="4.93"/></svg>`;
const SVG_MOON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;

function cleanDisplayText(str) {
  if (!str) return "";
  return String(str)
    .replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\s]+/u, "")
    .replace(/\s*•\s*/g, " · ")
    .trim();
}

function notifyStateMutated() {
  if (typeof updateSyncUI === "function") updateSyncUI();
}

window.addEventListener("DOMContentLoaded", () => {
  loadState();
  window.ACTIVE_DATE_BR = todayBR();
  if (ALL_FOODS.length > 0 && !findFood(selectedFoodId)) {
    selectedFoodId = ALL_FOODS[0].id;
  }
  applySavedTheme();
  renderLancarChips();
  renderDbFilterChips();
  initWeightInputDefaults();
  renderAll();
  if (typeof initSyncClient === "function") initSyncClient();
});

function hapticTap(pattern = 12) {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch (e) {}
}

function showToast(msg) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.innerText = msg;
  t.classList.add("show");
  clearTimeout(window._ntToastTimer);
  window._ntToastTimer = setTimeout(() => t.classList.remove("show"), 2400);
}

function showUndoToast(msg, onUndo) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.innerHTML = `${escapeHtml(msg)} <button type="button" class="toast-undo-btn" id="btn-toast-undo">Desfazer</button>`;
  t.classList.add("show");
  const btn = document.getElementById("btn-toast-undo");
  if (btn) {
    btn.onclick = () => {
      clearTimeout(window._ntToastTimer);
      t.classList.remove("show");
      hapticTap(16);
      if (typeof onUndo === "function") onUndo();
    };
  }
  clearTimeout(window._ntToastTimer);
  window._ntToastTimer = setTimeout(() => t.classList.remove("show"), 4200);
}

function toggleHudMode() {
  hudMode = hudMode === "remain" ? "eaten" : "remain";
  hapticTap(12);
  renderHUD();
}

// --- Tema Dark / Light Persistido ---
function applySavedTheme() {
  const isLight = STATE.theme === "light";
  document.body.classList.toggle("light", isLight);
  const btn = document.getElementById("btn-theme");
  if (btn) btn.innerHTML = isLight ? SVG_MOON : SVG_SUN;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute("content", isLight ? "#F4F4F6" : "#09090B");
}

function toggleTheme() {
  STATE.theme = STATE.theme === "light" ? "dark" : "light";
  saveState();
  applySavedTheme();
  renderDailyKcalChart(window.ACTIVE_DATE_BR);
  if (activeTabId === "peso") {
    renderFullWeightChart(selectedWeightWindow, renderWeightHistoryList);
  }
}

// --- Navegação entre as 4 Abas ---
function switchTab(tabId, btnEl) {
  activeTabId = tabId;
  document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));

  const panel = document.getElementById("tab-" + tabId);
  if (panel) panel.classList.add("active");
  if (btnEl) {
    btnEl.classList.add("active");
  } else {
    const matchBtn = document.querySelector(`.tab-btn[data-tab="${tabId}"]`);
    if (matchBtn) matchBtn.classList.add("active");
  }

  if (tabId === "home") {
    requestAnimationFrame(() => renderDailyKcalChart(window.ACTIVE_DATE_BR));
  } else if (tabId === "peso") {
    requestAnimationFrame(() => renderFullWeightChart(selectedWeightWindow, renderWeightHistoryList));
  }
}

// Sub-abas dentro de Lançar: Alimentos | Combos
function switchLancarView(view) {
  activeLancarView = view === "combos" ? "combos" : "foods";
  document.querySelectorAll("#lancar-subtabs .seg-btn").forEach(b => {
    b.classList.toggle("active", b.getAttribute("data-view") === activeLancarView);
  });
  const foodsEl = document.getElementById("lancar-view-foods");
  const combosEl = document.getElementById("lancar-view-combos");
  if (foodsEl) foodsEl.style.display = activeLancarView === "foods" ? "block" : "none";
  if (combosEl) combosEl.style.display = activeLancarView === "combos" ? "block" : "none";
}

// Atalho [ + ] nos acordeões de refeição na Home
function jumpToLaunchMeal(mealName, event) {
  if (event) event.stopPropagation();
  const sel = document.getElementById("sel-meal");
  if (sel) sel.value = mealName;
  switchLancarView("foods");
  switchTab("lancar");
  const searchInp = document.getElementById("food-search");
  if (searchInp) searchInp.focus();
}

// --- Controle de Data Ativa (Formato dd/mm/aaaa) ---
function shiftActiveDate(deltaDays) {
  window.ACTIVE_DATE_BR = addDaysBR(window.ACTIVE_DATE_BR, deltaDays);
  renderDateBars();
  renderHUD();
}

function goTodayDate() {
  window.ACTIVE_DATE_BR = todayBR();
  renderDateBars();
  renderHUD();
}

function openDatePickerPrompt() {
  const inp = document.getElementById("hidden-date-picker");
  if (inp) {
    inp.value = brToIso(window.ACTIVE_DATE_BR);
    if (typeof inp.showPicker === "function") {
      inp.showPicker();
      return;
    }
    inp.click();
  }
}

function onNativeDatePicked(val) {
  if (!val) return;
  window.ACTIVE_DATE_BR = isoToBR(val);
  renderDateBars();
  renderHUD();
}

function renderDateBars() {
  const isToday = window.ACTIVE_DATE_BR === todayBR();
  const lblHome = document.getElementById("active-date-label");
  const btnJumpToday = document.getElementById("btn-jump-today");
  const pillLancar = document.getElementById("lancar-date-pill");

  if (lblHome) {
    lblHome.innerText = isToday ? `Hoje · ${shortBR(window.ACTIVE_DATE_BR)}` : window.ACTIVE_DATE_BR;
  }
  if (btnJumpToday) {
    btnJumpToday.style.display = isToday ? "none" : "inline-block";
  }
  if (pillLancar) {
    pillLancar.style.display = isToday ? "none" : "inline-block";
    pillLancar.innerText = shortBR(window.ACTIVE_DATE_BR);
  }
}

function renderAll() {
  renderDateBars();
  renderHUD();
  filterFoods();
  renderStaging();
  renderCombos();
  renderDBList();
  if (activeTabId === "peso") {
    renderFullWeightChart(selectedWeightWindow, renderWeightHistoryList);
  } else {
    renderBodyAnalysisCard();
  }
  notifyStateMutated();
}

// ============================================================================
// ABA 1: HOJE (HUD + SALVA-META Q1 + 5 REFEIÇÕES + GRÁFICO 14 DIAS)
// ============================================================================
function renderHUD() {
  const dateBR = window.ACTIVE_DATE_BR;
  const tgt = getTargetForDate(dateBR);
  const cur = computeDayTotals(dateBR);

  const pillKcal = document.getElementById("pill-kcal");
  if (pillKcal) pillKcal.innerText = `${tgt.kcal} kcal`;

  const profNameEl = document.getElementById("hud-profile-name");
  if (profNameEl) profNameEl.innerText = cleanDisplayText(tgt.name || "Meta");

  document.getElementById("target-p-val").innerText = tgt.p;
  document.getElementById("target-c-val").innerText = tgt.c;
  document.getElementById("target-g-val").innerText = tgt.g;

  const eatenKcal = Math.round(cur.kcal);
  const diffKcal = Math.round(tgt.kcal - cur.kcal);
  const hudTitleEl = document.getElementById("hud-status-title");
  const hudRemainEl = document.getElementById("hud-remain");
  const hudSubEl = document.getElementById("hud-eaten-sub");
  const barKcalEl = document.getElementById("bar-kcal");

  if (hudMode === "eaten") {
    if (hudTitleEl) hudTitleEl.innerHTML = 'Consumido <span class="hud-mode-hint">· tocar p/ alternar</span>';
    if (hudRemainEl) {
      hudRemainEl.classList.toggle("over", diffKcal < 0);
      hudRemainEl.innerHTML = `${eatenKcal} <span class="unit">kcal</span>`;
    }
    if (hudSubEl) hudSubEl.innerText = diffKcal >= 0 ? `Faltam ${diffKcal} kcal` : `Acima ${Math.abs(diffKcal)} kcal`;
    if (barKcalEl) barKcalEl.classList.toggle("over", diffKcal < 0);
  } else if (diffKcal >= 0) {
    if (hudTitleEl) hudTitleEl.innerHTML = 'Restante <span class="hud-mode-hint">· tocar p/ alternar</span>';
    if (hudRemainEl) {
      hudRemainEl.classList.remove("over");
      hudRemainEl.innerHTML = `${diffKcal} <span class="unit">kcal</span>`;
    }
    if (barKcalEl) barKcalEl.classList.remove("over");
    if (hudSubEl) hudSubEl.innerText = `${eatenKcal} / ${tgt.kcal}`;
  } else {
    if (hudTitleEl) hudTitleEl.innerHTML = 'Acima da meta <span class="hud-mode-hint">· tocar p/ alternar</span>';
    if (hudRemainEl) {
      hudRemainEl.classList.add("over");
      hudRemainEl.innerHTML = `${diffKcal} <span class="unit">kcal</span>`;
    }
    if (barKcalEl) barKcalEl.classList.add("over");
    if (hudSubEl) hudSubEl.innerText = `${eatenKcal} / ${tgt.kcal}`;
  }
  if (barKcalEl) {
    barKcalEl.style.width = tgt.kcal > 0 ? Math.min(100, (cur.kcal / tgt.kcal) * 100) + "%" : "0%";
  }

  document.getElementById("hud-p").innerText = Math.round(cur.p);
  document.getElementById("bar-p").style.width = tgt.p > 0 ? Math.min(100, (cur.p / tgt.p) * 100) + "%" : "0%";

  document.getElementById("hud-c").innerText = Math.round(cur.c);
  document.getElementById("bar-c").style.width = tgt.c > 0 ? Math.min(100, (cur.c / tgt.c) * 100) + "%" : "0%";

  document.getElementById("hud-g").innerText = Math.round(cur.g);
  document.getElementById("bar-g").style.width = tgt.g > 0 ? Math.min(100, (cur.g / tgt.g) * 100) + "%" : "0%";

  const targetFiber = tgt.f || 25;
  const fiberEl = document.getElementById("hud-fiber-txt");
  if (fiberEl) {
    fiberEl.innerText = `${cur.f.toFixed(1)} / ${targetFiber}g`;
  }

  const todayTxtEl = document.getElementById("txt-today-kcal");
  if (todayTxtEl) {
    todayTxtEl.innerText = `${shortBR(dateBR)}: ${eatenKcal} kcal`;
  }

  renderSalvaMetaQ1(tgt, cur);
  renderCheckinBox(dateBR);
  renderConsistencyPill();
  renderMealsList(dateBR);
  renderDailyKcalChart(dateBR);
}

// Consistência 14d (%) sem culpa / streak binário (H5)
function renderConsistencyPill() {
  const el = document.getElementById("consistency-pill");
  if (!el || typeof getConsistencyStats !== "function") return;
  const st = getConsistencyStats(14);
  el.innerText = `${st.loggedDays}/14d (${st.loggedPct}%) · P ${st.proteinPct}%`;
}

// Check-in Diário Leve 10s (H4 + B3 simplificado)
function renderCheckinBox(dateBR) {
  const body = document.getElementById("checkin-body");
  const sumEl = document.getElementById("checkin-summary");
  if (!body || typeof getWellnessForDate !== "function") return;
  const w = getWellnessForDate(dateBR);

  const typeLabels = { musculacao: "Musc.", corrida: "Corrida", ambos: "Ambos", descanso: "Descanso" };
  const parts = [];
  if (w.workoutType) {
    let t = typeLabels[w.workoutType] || w.workoutType;
    if (w.durationMin) t += ` ${w.durationMin}m`;
    if (w.runKm) t += ` ${w.runKm}km`;
    if (w.intensity) t += ` (${w.intensity})`;
    parts.push(t);
  }
  if (w.waterMl > 0) parts.push(`${(w.waterMl / 1000).toFixed(2).replace(".", ",")}L`);
  if (w.sleepH) parts.push(`${w.sleepH}h sono`);
  if (sumEl) sumEl.innerText = parts.length ? parts.join(" · ") : "Treino · Água · Sono";

  const wTypes = [
    ["musculacao", "Musculação"],
    ["corrida", "Corrida"],
    ["ambos", "Ambos"],
    ["descanso", "Descanso"]
  ];
  const ints = [["leve", "Leve"], ["moderado", "Moderado"], ["intenso", "Intenso"]];
  const durs = [30, 45, 60, 90];
  const sleeps = [6, 6.5, 7, 7.5, 8];

  body.innerHTML = `
    <div class="checkin-row">
      <div class="checkin-label"><span>Treino do dia</span></div>
      <div class="checkin-chips">
        ${wTypes.map(([k, l]) => `<button type="button" class="chk-chip ${w.workoutType === k ? "active" : ""}" onclick="setWellnessField('${dateBR}','workoutType','${k}')">${l}</button>`).join("")}
      </div>
    </div>
    ${w.workoutType && w.workoutType !== "descanso" ? `
    <div class="checkin-row">
      <div class="checkin-label"><span>Intensidade</span></div>
      <div class="checkin-chips">
        ${ints.map(([k, l]) => `<button type="button" class="chk-chip ${w.intensity === k ? "active" : ""}" onclick="setWellnessField('${dateBR}','intensity','${k}')">${l}</button>`).join("")}
      </div>
    </div>
    <div class="checkin-row">
      <div class="checkin-label"><span>Duração (min)</span><span class="mono">${w.durationMin ? w.durationMin + " min" : "—"}</span></div>
      <div class="checkin-chips">
        ${durs.map(m => `<button type="button" class="chk-chip mono ${w.durationMin === m ? "active" : ""}" onclick="setWellnessField('${dateBR}','durationMin',${m})">${m}m</button>`).join("")}
        ${(w.workoutType === "corrida" || w.workoutType === "ambos") ? `<input type="number" step="0.1" min="0" class="checkin-inline-input mono" placeholder="km" value="${w.runKm || ""}" onchange="setWellnessNumber('${dateBR}','runKm',this.value)">` : ""}
      </div>
    </div>` : ""}
    <div class="checkin-row">
      <div class="checkin-label"><span>Água</span><span class="mono" style="color:var(--water-color);">${w.waterMl || 0} ml</span></div>
      <div class="checkin-chips">
        <button type="button" class="chk-chip active-water mono" onclick="addWaterMl('${dateBR}', 250)">+250ml</button>
        <button type="button" class="chk-chip active-water mono" onclick="addWaterMl('${dateBR}', 500)">+500ml</button>
        ${w.waterMl >= 250 ? `<button type="button" class="chk-chip mono" onclick="addWaterMl('${dateBR}', -250)">-250</button>` : ""}
      </div>
    </div>
    <div class="checkin-row">
      <div class="checkin-label"><span>Sono</span><span class="mono">${w.sleepH ? w.sleepH + " h" : "—"}</span></div>
      <div class="checkin-chips">
        ${sleeps.map(h => `<button type="button" class="chk-chip mono ${w.sleepH === h ? "active" : ""}" onclick="setWellnessField('${dateBR}','sleepH',${h})">${h}h</button>`).join("")}
      </div>
    </div>
    <div class="checkin-row" style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
      <div>
        <div class="checkin-label"><span>Energia</span></div>
        <div class="checkin-chips">
          ${[1,2,3,4,5].map(n => `<button type="button" class="chk-chip mono ${w.energy === n ? "active" : ""}" onclick="setWellnessField('${dateBR}','energy',${n})">${n}</button>`).join("")}
        </div>
      </div>
      <div>
        <div class="checkin-label"><span>Fome</span></div>
        <div class="checkin-chips">
          ${[1,2,3,4,5].map(n => `<button type="button" class="chk-chip mono ${w.hunger === n ? "active" : ""}" onclick="setWellnessField('${dateBR}','hunger',${n})">${n}</button>`).join("")}
        </div>
      </div>
    </div>
  `;
}

function setWellnessField(dateBR, field, val) {
  const w = getWellnessForDate(dateBR, true);
  w[field] = w[field] === val ? (field === "waterMl" ? 0 : (typeof val === "number" ? null : "")) : val;
  if (field === "workoutType") {
    if (!w.workoutType || w.workoutType === "descanso") {
      w.intensity = "";
      w.durationMin = null;
      w.runKm = null;
    } else if (w.workoutType === "musculacao") {
      w.runKm = null;
    }
  }
  STATE.configDirty = true;
  hapticTap(12);
  saveState();
  renderCheckinBox(dateBR);
  notifyStateMutated();
}

function setWellnessNumber(dateBR, field, raw) {
  const w = getWellnessForDate(dateBR, true);
  const num = parseFloat(raw);
  w[field] = isNaN(num) || num <= 0 ? null : Math.round(num * 10) / 10;
  STATE.configDirty = true;
  saveState();
  renderCheckinBox(dateBR);
  notifyStateMutated();
}

function addWaterMl(dateBR, delta) {
  const w = getWellnessForDate(dateBR, true);
  w.waterMl = Math.max(0, (w.waterMl || 0) + delta);
  STATE.configDirty = true;
  hapticTap(12);
  saveState();
  renderCheckinBox(dateBR);
  notifyStateMutated();
}

// Motor "Salva-Meta de Proteína" (Quadrante 1 >= 19g P / 100 kcal)
function setSalvaMetaFraction(frac, ev) {
  if (ev) ev.stopPropagation();
  salvaMetaFraction = frac;
  renderHUD();
}

function renderSalvaMetaQ1(tgt, cur) {
  const box = document.getElementById("salva-meta-box");
  if (!box) return;

  const deficitP = tgt.p - cur.p;
  const saldoKcal = tgt.kcal - cur.kcal;

  if (deficitP < 6) {
    box.style.display = "none";
    return;
  }

  box.style.display = "block";
  const summaryEl = document.getElementById("salva-meta-summary");
  if (summaryEl) {
    summaryEl.innerText = `Faltam ${Math.round(deficitP)}g P · Ver Q1`;
  }

  const targetCoverP = deficitP * salvaMetaFraction;
  const q1Candidates = ["f1", "f5", "f8", "f6", "f33", "f19", "tbca_20", "tbca_01"]
    .map(id => findFood(id))
    .filter(Boolean);

  const listEl = document.getElementById("salva-meta-list");
  if (!listEl) return;

  document.querySelectorAll("#salva-frac-group .seg-btn").forEach(b => {
    b.classList.toggle("active", parseFloat(b.getAttribute("data-frac")) === salvaMetaFraction);
  });

  let html = "";
  q1Candidates.slice(0, 5).forEach(f => {
    if (f.p <= 0) return;
    const gramsNeeded = Math.max(5, Math.round((targetCoverP / f.p) * 100));
    const kcalCost = Math.round((gramsNeeded / 100) * f.kcal);
    const fitsBudget = kcalCost <= Math.max(0, saldoKcal);
    html += `
      <div class="food-item">
        <div style="min-width:0;">
          <div class="food-item-name" style="font-size:13px;">${f.name}</div>
          <div class="food-item-sub mono">
            <b>${gramsNeeded}g</b> · +${Math.round(targetCoverP)}g P · ${kcalCost} kcal ·
            ${fitsBudget ? '<span style="color:var(--p-color);">cabe no saldo</span>' : '<span style="color:var(--c-color);">excede saldo</span>'}
          </div>
        </div>
        <button type="button" class="btn-sm" onclick="quickLaunchSalvaMeta('${f.id}', ${gramsNeeded})">+ Lançar</button>
      </div>
    `;
  });
  listEl.innerHTML = html;
}

function quickLaunchSalvaMeta(foodId, grams) {
  const f = findFood(foodId);
  if (!f) return;
  const dateBR = window.ACTIVE_DATE_BR;
  if (!STATE.logsByDate[dateBR]) STATE.logsByDate[dateBR] = [];
  if (!STATE.targetsByDate[dateBR]) STATE.targetsByDate[dateBR] = { ...STATE.activeTarget };

  const entry = {
    id: Date.now() + Math.random(),
    client_id: makeClientId("ntl"),
    date: dateBR,
    meal: "Jantar / Ceia",
    foodId: f.id,
    foodSnapshot: typeof buildFoodSnapshot === "function" ? buildFoodSnapshot(f) : null,
    grams: grams,
    note: "Salva-Meta Q1",
    createdAt: new Date().toISOString()
  };
  STATE.logsByDate[dateBR].push(entry);
  queueSyncOp("log", "upsert", entry, true);
  saveState();
  renderHUD();
  notifyStateMutated();
  showToast(`+${grams}g de ${f.name} em Jantar / Ceia`);
}

// Renderiza os 5 Acordeões de Refeição
function renderMealsList(dateBR) {
  const container = document.getElementById("meals-list");
  if (!container) return;
  container.innerHTML = "";

  const dayLogs = getLogsForDate(dateBR);

  window.NT_DATA.meals.forEach(mealName => {
    const items = dayLogs.filter(x => x.meal === mealName);
    let mKcal = 0, mP = 0, mC = 0, mG = 0;
    let itemsHtml = "";

    items.forEach(it => {
      const f = findFood(it.foodId) || it.foodSnapshot;
      if (f) {
        const ratio = (parseFloat(it.grams) || 0) / 100;
        const ikcal = Math.round((f.kcal || 0) * ratio);
        const ip = Math.round((f.p || 0) * ratio * 10) / 10;
        mKcal += (f.kcal || 0) * ratio;
        mP += (f.p || 0) * ratio;
        mC += (f.c || 0) * ratio;
        mG += (f.g || 0) * ratio;
        const isQuick = it.origem === "quick_add" || String(it.foodId || "").startsWith("quick_");
        const noteStr = it.note && !(isQuick && it.note === "Quick Add") ? ` · ${escapeHtml(it.note)}` : "";
        const subMeta = isQuick && Number(it.grams) === 100
          ? `Quick Add${noteStr}`
          : `${it.grams}g${noteStr}`;
        const logKey = String(it.client_id || it.id);
        itemsHtml += `
          <div class="food-item">
            <div class="food-item-clickable" onclick="openEditLogModal('${dateBR}', '${logKey}')">
              <div class="food-item-name">${escapeHtml(f.name || "Alimento")}${isQuick ? '<span class="quick-tag">Rápido</span>' : ""}</div>
              <div class="food-item-sub mono">${subMeta}</div>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
              <span class="mono" style="font-size:12px; font-weight:700;">${ikcal} <span style="font-weight:500; color:var(--text-muted);">kcal</span> · <span style="color:var(--p-color);">${ip.toFixed(1)}P</span></span>
              <button type="button" class="btn-del" onclick="delLogItem('${dateBR}', '${logKey}')" aria-label="Remover">×</button>
            </div>
          </div>
        `;
      }
    });

    const box = document.createElement("div");
    box.className = "meal-box" + (items.length > 0 ? " open" : "");
    box.innerHTML = `
      <div class="meal-header" onclick="this.parentElement.classList.toggle('open')">
        <div style="min-width:0;">
          <div class="meal-title">${mealName}</div>
          ${items.length > 0 ? `<div class="meal-meta mono">C ${Math.round(mC)}g · G ${Math.round(mG)}g</div>` : ""}
        </div>
        <div class="meal-right">
          <span class="meal-summary mono">${Math.round(mKcal)} kcal · ${Math.round(mP)}g P</span>
          <button type="button" class="btn-meal-add" title="Lançar em ${mealName}" onclick="jumpToLaunchMeal('${mealName}', event)">+</button>
        </div>
      </div>
      <div class="meal-content">
        ${itemsHtml || `<div class="meal-empty-actions">
          <span style="color:var(--text-muted); font-size:12px;">Nenhum item.</span>
          <button type="button" class="btn-mini-pill" onclick="copyMealFromYesterday('${dateBR}', '${mealName}')">+ Repetir ontem</button>
        </div>`}
      </div>
    `;
    container.appendChild(box);
  });
}

function copyMealFromYesterday(dateBR, mealName) {
  const yestBR = addDaysBR(dateBR, -1);
  const prevItems = getLogsForDate(yestBR).filter(x => x.meal === mealName);
  if (prevItems.length === 0) {
    showToast(`Nada em ${mealName} ontem (${shortBR(yestBR)})`);
    return;
  }
  if (!STATE.logsByDate[dateBR]) STATE.logsByDate[dateBR] = [];
  if (!STATE.targetsByDate[dateBR]) STATE.targetsByDate[dateBR] = { ...STATE.activeTarget };
  prevItems.forEach(src => {
    const cloned = {
      ...src,
      id: Date.now() + Math.random(),
      client_id: makeClientId("ntl"),
      date: dateBR,
      createdAt: new Date().toISOString()
    };
    STATE.logsByDate[dateBR].push(cloned);
    queueSyncOp("log", "upsert", cloned, true);
  });
  hapticTap([18, 30, 18]);
  saveState();
  renderHUD();
  notifyStateMutated();
  showToast(`${prevItems.length} item(ns) copiado(s) de ontem`);
}

function delLogItem(dateBR, logKey) {
  const arr = STATE.logsByDate[dateBR] || [];
  const match = (x) => String(x.client_id || x.id) === String(logKey);
  const idx = arr.findIndex(match);
  const target = idx >= 0 ? arr[idx] : null;
  if (!target) return;
  STATE.logsByDate[dateBR] = arr.filter(x => !match(x));
  queueSyncOp("log", "delete", target, false);
  hapticTap(30);
  saveState();
  renderHUD();
  notifyStateMutated();
  const f = findFood(target.foodId) || target.foodSnapshot;
  showUndoToast(`Removido: ${f ? f.name : "item"}`, () => {
    if (!STATE.logsByDate[dateBR]) STATE.logsByDate[dateBR] = [];
    STATE.logsByDate[dateBR].splice(Math.min(idx, STATE.logsByDate[dateBR].length), 0, target);
    queueSyncOp("log", "upsert", target, true);
    saveState();
    renderHUD();
    notifyStateMutated();
  });
}

function openEditLogModal(dateBR, logKey) {
  const arr = STATE.logsByDate[dateBR] || [];
  const item = arr.find(x => String(x.client_id || x.id) === String(logKey));
  if (!item) return;
  const f = findFood(item.foodId) || item.foodSnapshot;
  editingLogRef = { dateBR, logKey };
  document.getElementById("edit-log-food-name").innerText = f ? f.name : item.foodId;
  document.getElementById("inp-edit-log-grams").value = item.grams;
  document.getElementById("sel-edit-log-meal").value = item.meal;
  document.getElementById("edit-log-modal").classList.add("open");
}

function closeEditLogModal(e) {
  if (!e || e.target === document.getElementById("edit-log-modal")) {
    document.getElementById("edit-log-modal").classList.remove("open");
    editingLogRef = null;
  }
}

function confirmEditLogItem() {
  if (!editingLogRef) return;
  const newG = parseFloat(document.getElementById("inp-edit-log-grams").value);
  const newMeal = document.getElementById("sel-edit-log-meal").value;
  if (!newG || newG <= 0) return showToast("Informe uma quantidade válida em gramas");

  const arr = STATE.logsByDate[editingLogRef.dateBR] || [];
  const item = arr.find(x => String(x.client_id || x.id) === String(editingLogRef.logKey));
  if (item) {
    item.grams = Math.round(newG * 10) / 10;
    item.meal = newMeal;
    queueSyncOp("log", "upsert", item, false);
    saveState();
    renderHUD();
    notifyStateMutated();
    showToast("Item atualizado");
  }
  document.getElementById("edit-log-modal").classList.remove("open");
  editingLogRef = null;
}

// ============================================================================
// ABA 2: LANÇAR (LISTA CORRIDA + BOTTOM SHEET + CESTA FLUTUANTE + COMBOS)
// ============================================================================
function renderLancarChips() {
  const row = document.getElementById("lancar-chips-row");
  if (!row) return;
  row.innerHTML = "";
  LANCAR_CHIPS.forEach(ch => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip" + (selectedLancarCat === ch.id ? " active" : "");
    btn.innerText = ch.label;
    btn.onclick = () => {
      selectedLancarCat = ch.id;
      renderLancarChips();
      filterFoods();
    };
    row.appendChild(btn);
  });
}

function getFoodFrequencyMap() {
  const freq = {};
  Object.values(STATE.logsByDate || {}).forEach(dayItems => {
    (dayItems || []).forEach(it => {
      freq[it.foodId] = (freq[it.foodId] || 0) + 1;
    });
  });
  return freq;
}

function matchesCategoryChip(food, chipId) {
  if (chipId === "ALL" || chipId === "FREQ") return true;
  if (chipId === "Q1") return Boolean(food.q1);
  if (chipId === "TBCA") return Boolean(food.tbca);
  if (chipId === "CUSTOM") return Boolean(food.custom);
  return food.cat === chipId;
}

function normalizeSearchText(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function matchesSearchTokens(food, rawQuery) {
  const nq = normalizeSearchText(rawQuery);
  if (!nq) return true;
  const hay = normalizeSearchText(`${food.name || ""} ${food.cat || ""} ${food.src || ""}`);
  const tokens = nq.split(/\s+/).filter(Boolean);
  return tokens.every(tok => hay.includes(tok));
}

function clearFoodSearch() {
  const inp = document.getElementById("food-search");
  if (inp) {
    inp.value = "";
    inp.focus();
  }
  filterFoods();
}

function filterFoods() {
  const rawQ = (document.getElementById("food-search")?.value || "").trim();
  const q = rawQ.toLowerCase();
  const clearBtn = document.getElementById("food-search-clear");
  if (clearBtn) clearBtn.classList.toggle("show", rawQ.length > 0);
  const div = document.getElementById("search-results");
  if (!div) return;
  div.innerHTML = "";

  let matches = ALL_FOODS.filter(f => {
    if (!matchesCategoryChip(f, selectedLancarCat)) return false;
    return matchesSearchTokens(f, rawQ);
  });

  // L2 (adaptado): sempre colocar itens mais usados no topo (sem pré-preencher gramas)
  const freq = getFoodFrequencyMap();
  const hasLogs = Object.keys(freq).length > 0;
  if (selectedLancarCat === "FREQ") {
    if (hasLogs) {
      matches = [...matches].sort((a, b) => (freq[b.id] || 0) - (freq[a.id] || 0));
    } else {
      matches = matches.filter(f => !f.tbca);
    }
  } else if (!rawQ && hasLogs) {
    matches = [...matches].sort((a, b) => (freq[b.id] || 0) - (freq[a.id] || 0));
  }

  if (matches.length === 0) {
    div.innerHTML = `
      <div style="padding:16px; font-size:13px; color:var(--text-muted); display:flex; justify-content:space-between; align-items:center; gap:10px;">
        <span>Nenhum alimento encontrado.</span>
        <button type="button" class="btn-sm" id="btn-empty-add-food">+ Cadastrar</button>
      </div>
    `;
    const btnAdd = document.getElementById("btn-empty-add-food");
    if (btnAdd) btnAdd.onclick = () => openAddFoodModal(rawQ);
    return;
  }

  const limit = q ? 50 : 40;
  matches.slice(0, limit).forEach(f => {
    const row = document.createElement("div");
    row.className = "food-row";
    row.innerHTML = `
      <div class="food-row-main">
        <div class="food-row-title">
          <span>${escapeHtml(f.name)}</span>
          ${f.q1 ? '<span class="q1-tag">Q1</span>' : ""}
          ${f.tbca ? '<span class="tbca-tag">TBCA</span>' : ""}
          ${f.custom ? '<span class="custom-tag">Meu</span>' : ""}
        </div>
        <div class="food-row-macros mono">
          P ${f.p}g · C ${f.c}g · G ${f.g}g · ${escapeHtml(f.medida || "100g")}
        </div>
      </div>
      <div class="food-row-kcal mono">
        ${Math.round(f.kcal)}
        <span>kcal/100g</span>
      </div>
    `;
    row.onclick = () => openLaunchFoodModal(f.id);
    div.appendChild(row);
  });
}

// Bottom Sheet: Lançar Alimento (com L1 Log by Macro)
function openLaunchFoodModal(foodId) {
  const f = findFood(foodId);
  if (!f) return;
  selectedFoodId = f.id;
  launchInputMode = "grams";

  document.getElementById("launch-food-name").innerText = f.name;
  const tags = [];
  if (f.q1) tags.push(`Q1 (${f.eff}g P/100kcal)`);
  if (f.medida) tags.push(f.medida);
  document.getElementById("launch-food-meta").innerText = tags.join(" · ") || "Base 100g";

  const mainMealSel = document.getElementById("sel-meal");
  const sheetMealSel = document.getElementById("sel-launch-meal");
  if (mainMealSel && sheetMealSel) {
    sheetMealSel.value = mainMealSel.value;
  }

  document.querySelectorAll("#launch-mode-group .seg-btn").forEach(btn => {
    const m = btn.getAttribute("data-mode");
    btn.classList.toggle("active", m === "grams");
    btn.disabled = m !== "grams" && !(parseFloat(f[m]) > 0);
  });
  syncLaunchModeUI();

  const gramsInp = document.getElementById("food-grams");
  if (gramsInp) {
    gramsInp.value = f.pesoBase && f.pesoBase > 0 ? f.pesoBase : 100;
  }

  updateLiveFoodPreview();
  document.getElementById("launch-food-modal").classList.add("open");
}

function closeLaunchFoodModal(e) {
  if (!e || e.target === document.getElementById("launch-food-modal")) {
    document.getElementById("launch-food-modal").classList.remove("open");
  }
}

function syncMealFromSheet(mealVal) {
  const mainSel = document.getElementById("sel-meal");
  if (mainSel) mainSel.value = mealVal;
}

function syncLaunchModeUI() {
  const suffixMap = { grams: "g", p: "g P", c: "g C", g: "g G" };
  const labelMap = {
    grams: "Quantidade",
    p: "Meta de Proteína (g)",
    c: "Meta de Carbo (g)",
    g: "Meta de Gordura (g)"
  };
  const sufEl = document.getElementById("launch-input-suffix");
  const lblEl = document.getElementById("launch-qty-label");
  const qGrams = document.getElementById("launch-quick-grams");
  const qMacros = document.getElementById("launch-quick-macros");
  if (sufEl) sufEl.innerText = suffixMap[launchInputMode] || "g";
  if (lblEl) lblEl.innerText = labelMap[launchInputMode] || "Quantidade";
  if (qGrams) qGrams.style.display = launchInputMode === "grams" ? "flex" : "none";
  if (qMacros) qMacros.style.display = launchInputMode === "grams" ? "none" : "flex";
}

function getResolvedLaunchGrams(f) {
  const raw = parseFloat(document.getElementById("food-grams")?.value);
  if (!f || isNaN(raw) || raw <= 0) return 0;
  if (launchInputMode === "grams") return Math.round(raw * 10) / 10;
  const per100 = parseFloat(f[launchInputMode]) || 0;
  if (per100 <= 0) return 0;
  return Math.round(((raw / per100) * 100) * 10) / 10;
}

function setLaunchInputMode(mode) {
  const f = findFood(selectedFoodId);
  if (!f) return;
  if (mode !== "grams" && !(parseFloat(f[mode]) > 0)) {
    showToast("Este alimento tem 0g desse macro por 100g");
    return;
  }
  const curGrams = getResolvedLaunchGrams(f);
  launchInputMode = mode;
  document.querySelectorAll("#launch-mode-group .seg-btn").forEach(btn => {
    btn.classList.toggle("active", btn.getAttribute("data-mode") === mode);
  });
  syncLaunchModeUI();

  const inp = document.getElementById("food-grams");
  if (inp) {
    if (curGrams > 0) {
      if (mode === "grams") {
        inp.value = Math.round(curGrams * 10) / 10;
      } else {
        const macroVal = (curGrams * (parseFloat(f[mode]) || 0)) / 100;
        inp.value = Math.max(1, Math.round(macroVal * 10) / 10);
      }
    }
    inp.focus();
    inp.select();
  }
  hapticTap(10);
  updateLiveFoodPreview();
}

function setGrams(val) {
  const inp = document.getElementById("food-grams");
  if (inp) inp.value = val;
  updateLiveFoodPreview();
}

function adjustGrams(delta) {
  const inp = document.getElementById("food-grams");
  if (!inp) return;
  const cur = parseFloat(inp.value) || 0;
  inp.value = Math.max(5, Math.round((cur + delta) * 10) / 10);
  updateLiveFoodPreview();
}

function adjustLaunchMacro(delta) {
  const inp = document.getElementById("food-grams");
  if (!inp) return;
  const cur = parseFloat(inp.value) || 0;
  inp.value = Math.max(1, Math.round((cur + delta) * 10) / 10);
  updateLiveFoodPreview();
}

function updateLiveFoodPreview() {
  const f = findFood(selectedFoodId);
  const g = getResolvedLaunchGrams(f);
  const prevEl = document.getElementById("live-food-preview");
  const btnMedida = document.getElementById("btn-quick-medida");
  const equivEl = document.getElementById("launch-equiv-hint");

  if (!f || !prevEl) return;

  if (btnMedida) {
    if (f.pesoBase && f.pesoBase !== 100) {
      btnMedida.style.display = "inline-block";
      btnMedida.innerText = `${f.medida} (${f.pesoBase}g)`;
      btnMedida.onclick = () => setGrams(f.pesoBase);
    } else {
      btnMedida.style.display = "none";
    }
  }

  if (equivEl) {
    if (launchInputMode !== "grams") {
      equivEl.classList.add("show");
      const per100 = parseFloat(f[launchInputMode]) || 0;
      const macroShort = { p: "P", c: "C", g: "G" }[launchInputMode] || "";
      if (g > 0) {
        equivEl.innerHTML = `<span>Equivale a <b>${g}g</b> do alimento</span><span style="opacity:0.8;">${per100}g ${macroShort}/100g</span>`;
      } else {
        equivEl.innerHTML = `<span style="color:var(--c-color);">Digite um valor maior que 0</span><span>${per100}g ${macroShort}/100g</span>`;
      }
    } else {
      equivEl.classList.remove("show");
      equivEl.innerHTML = "";
    }
  }

  const r = g / 100;
  const kcal = Math.round(f.kcal * r);
  const p = (f.p * r).toFixed(1);
  const c = (f.c * r).toFixed(1);
  const fat = (f.g * r).toFixed(1);

  prevEl.innerHTML = `
    <div class="live-preview-kcal">${kcal} <span style="font-size:12px; font-weight:600; color:var(--text-muted);">kcal${launchInputMode !== "grams" && g > 0 ? ` · ${g}g` : ""}</span></div>
    <div class="live-preview-macros">
      <span style="color:var(--p-color)">${p}P</span>
      <span style="color:var(--c-color)">${c}C</span>
      <span style="color:var(--g-color)">${fat}G</span>
    </div>
  `;
}

// Lançar 1 item direto (permanece na aba Lançar — Regra de Ouro)
function directLaunchSelectedFood() {
  const f = findFood(selectedFoodId);
  if (!f) return;
  const g = getResolvedLaunchGrams(f);
  if (!g || g <= 0) {
    return showToast(launchInputMode === "grams" ? "Insira o peso em gramas" : "Insira um valor de macro válido (> 0)");
  }

  const meal = document.getElementById("sel-launch-meal")?.value || document.getElementById("sel-meal").value;
  const dateBR = window.ACTIVE_DATE_BR;
  if (!STATE.logsByDate[dateBR]) STATE.logsByDate[dateBR] = [];
  if (!STATE.targetsByDate[dateBR]) STATE.targetsByDate[dateBR] = { ...STATE.activeTarget };

  const entry = {
    id: Date.now() + Math.random(),
    client_id: makeClientId("ntl"),
    date: dateBR,
    meal: meal,
    foodId: f.id,
    foodSnapshot: typeof buildFoodSnapshot === "function" ? buildFoodSnapshot(f) : null,
    grams: Math.round(g * 10) / 10,
    note: "",
    createdAt: new Date().toISOString()
  };
  STATE.logsByDate[dateBR].push(entry);
  queueSyncOp("log", "upsert", entry, true);
  hapticTap(16);
  saveState();
  renderHUD();
  notifyStateMutated();
  closeLaunchFoodModal();
  showToast(`${f.name} (${entry.grams}g) em ${meal}`);
}

// Cesta de Seleção Múltipla (Staging Flutuante + Bottom Sheet)
function stageSelectedFood() {
  const f = findFood(selectedFoodId);
  if (!f) return;
  const g = getResolvedLaunchGrams(f);
  if (!g || g <= 0) {
    return showToast(launchInputMode === "grams" ? "Insira o peso em gramas" : "Insira um valor de macro válido (> 0)");
  }

  stagedItems.push({
    uid: makeClientId("stg"),
    foodId: f.id,
    grams: Math.round(g * 10) / 10
  });
  hapticTap(12);
  renderStaging();
  closeLaunchFoodModal();
  showToast(`${f.name} (${g}g) na cesta`);
}

// ============================================================================
// L3: QUICK ADD (Kcal / Macros Avulsos)
// ============================================================================
function openQuickAddModal() {
  const mainMeal = document.getElementById("sel-meal")?.value || "Almoço";
  const qaMeal = document.getElementById("qa-meal");
  if (qaMeal) qaMeal.value = mainMeal;
  document.getElementById("qa-name").value = "";
  const kcalEl = document.getElementById("qa-kcal");
  kcalEl.value = "";
  kcalEl.placeholder = "0";
  document.getElementById("qa-p").value = "";
  document.getElementById("qa-c").value = "";
  document.getElementById("qa-g").value = "";
  document.getElementById("quick-add-modal").classList.add("open");
  setTimeout(() => kcalEl.focus(), 80);
}

function closeQuickAddModal(e) {
  if (!e || e.target === document.getElementById("quick-add-modal")) {
    document.getElementById("quick-add-modal").classList.remove("open");
  }
}

function updateQuickAddKcalPlaceholder() {
  const p = parseFloat(document.getElementById("qa-p")?.value) || 0;
  const c = parseFloat(document.getElementById("qa-c")?.value) || 0;
  const g = parseFloat(document.getElementById("qa-g")?.value) || 0;
  const est = Math.round(p * 4 + c * 4 + g * 9);
  const kcalEl = document.getElementById("qa-kcal");
  if (kcalEl) kcalEl.placeholder = est > 0 ? String(est) : "0";
}

function confirmQuickAdd() {
  const meal = document.getElementById("qa-meal")?.value || document.getElementById("sel-meal")?.value || "Almoço";
  const name = (document.getElementById("qa-name")?.value || "").trim() || "Lançamento rápido";
  const p = Math.max(0, parseFloat(document.getElementById("qa-p")?.value) || 0);
  const c = Math.max(0, parseFloat(document.getElementById("qa-c")?.value) || 0);
  const g = Math.max(0, parseFloat(document.getElementById("qa-g")?.value) || 0);
  const rawKcal = document.getElementById("qa-kcal")?.value;
  let kcal = parseFloat(rawKcal);
  if (isNaN(kcal) || rawKcal === "") {
    kcal = Math.round(p * 4 + c * 4 + g * 9);
  }
  if ((isNaN(kcal) || kcal <= 0) && p <= 0 && c <= 0 && g <= 0) {
    return showToast("Informe calorias ou macros");
  }

  const dateBR = window.ACTIVE_DATE_BR;
  if (!STATE.logsByDate[dateBR]) STATE.logsByDate[dateBR] = [];
  if (!STATE.targetsByDate[dateBR]) STATE.targetsByDate[dateBR] = { ...STATE.activeTarget };

  const quickId = Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 5);
  const entry = {
    id: Date.now() + Math.random(),
    client_id: makeClientId("ntl"),
    date: dateBR,
    meal: meal,
    foodId: "quick_" + quickId,
    grams: 100,
    origem: "quick_add",
    foodSnapshot: {
      name: name,
      kcal: Math.round(Math.max(0, kcal) * 10) / 10,
      p: Math.round(p * 10) / 10,
      c: Math.round(c * 10) / 10,
      g: Math.round(g * 10) / 10,
      f: 0
    },
    note: "Quick Add",
    createdAt: new Date().toISOString()
  };

  STATE.logsByDate[dateBR].push(entry);
  queueSyncOp("log", "upsert", entry, true);
  hapticTap(16);
  saveState();
  renderHUD();
  notifyStateMutated();
  closeQuickAddModal();
  showToast(`${name} (${Math.round(entry.foodSnapshot.kcal)} kcal) em ${meal}`);
}

// ============================================================================
// L6: SCANNER DE CÓDIGO DE BARRAS EAN-13 (CÂMERA + CACHE IDB + OPEN FOOD FACTS)
// ============================================================================
function setBarcodeStatus(msg) {
  const el = document.getElementById("barcode-status");
  if (el) el.innerText = msg;
}

function stopBarcodeCamera() {
  barcodeScanActive = false;
  if (barcodeScanTimer) {
    clearTimeout(barcodeScanTimer);
    barcodeScanTimer = null;
  }
  if (barcodeStream) {
    try {
      barcodeStream.getTracks().forEach(track => track.stop());
    } catch (e) {}
    barcodeStream = null;
  }
  const vid = document.getElementById("barcode-video");
  if (vid) {
    try { vid.pause(); } catch (e) {}
    vid.srcObject = null;
  }
}

function openBarcodeModal() {
  const modal = document.getElementById("barcode-modal");
  const inp = document.getElementById("inp-manual-ean");
  const nf = document.getElementById("barcode-notfound-actions");
  if (inp) inp.value = "";
  if (nf) nf.style.display = "none";
  if (modal) modal.classList.add("open");
  startBarcodeCamera();
}

function closeBarcodeModal(e) {
  if (!e || e.target === document.getElementById("barcode-modal")) {
    stopBarcodeCamera();
    const modal = document.getElementById("barcode-modal");
    if (modal) modal.classList.remove("open");
  }
}

async function startBarcodeCamera() {
  stopBarcodeCamera();
  const viewport = document.getElementById("barcode-viewport");
  const vid = document.getElementById("barcode-video");

  const hasDetector = typeof window.BarcodeDetector !== "undefined";
  const hasMedia = Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  if (!hasDetector) {
    if (viewport) viewport.style.display = "none";
    setBarcodeStatus("Leitor nativo (BarcodeDetector) não suportado neste navegador. Digite o código EAN-13 abaixo.");
    const inp = document.getElementById("inp-manual-ean");
    if (inp) setTimeout(() => inp.focus(), 80);
    return;
  }

  if (!hasMedia) {
    if (viewport) viewport.style.display = "none";
    setBarcodeStatus("Câmera indisponível neste contexto (use HTTPS ou digite o código EAN-13 abaixo).");
    return;
  }

  if (viewport) viewport.style.display = "block";
  setBarcodeStatus("Abrindo câmera traseira...");

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false
    });
    // Verifica se o modal ainda está aberto e a aba visível
    const modal = document.getElementById("barcode-modal");
    if (!modal || !modal.classList.contains("open") || document.hidden) {
      stream.getTracks().forEach(t => t.stop());
      return;
    }

    barcodeStream = stream;
    vid.srcObject = stream;
    await vid.play();

    if (!modal.classList.contains("open") || document.hidden || barcodeStream !== stream) {
      stopBarcodeCamera();
      return;
    }

    let detector;
    try {
      detector = new BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a"] });
    } catch (e) {
      detector = new BarcodeDetector();
    }

    barcodeScanActive = true;
    setBarcodeStatus("Aponte a câmera para o código de barras EAN-13 / EAN-8 / UPC-A...");

    const scanStep = async () => {
      if (!barcodeScanActive || !vid || vid.readyState < 2) {
        if (barcodeScanActive) barcodeScanTimer = setTimeout(scanStep, 220);
        return;
      }
      try {
        const codes = await detector.detect(vid);
        if (codes && codes.length > 0 && codes[0].rawValue) {
          const detected = String(codes[0].rawValue).replace(/\D/g, "");
          if (detected.length >= 8) {
            hapticTap([20, 40, 20]);
            stopBarcodeCamera();
            const inp = document.getElementById("inp-manual-ean");
            if (inp) inp.value = detected;
            lookupBarcodeEAN(detected);
            return;
          }
        }
      } catch (e) {}
      if (barcodeScanActive) {
        barcodeScanTimer = setTimeout(scanStep, 200);
      }
    };

    barcodeScanTimer = setTimeout(scanStep, 250);
  } catch (err) {
    if (viewport) viewport.style.display = "none";
    setBarcodeStatus("Não foi possível acessar a câmera. Digite o código EAN manualmente abaixo.");
    const inp = document.getElementById("inp-manual-ean");
    if (inp) setTimeout(() => inp.focus(), 80);
  }
}

function showBarcodeManualFallback(ean, msg) {
  setBarcodeStatus(msg);
  const nf = document.getElementById("barcode-notfound-actions");
  const btn = document.getElementById("btn-barcode-manual-add");
  if (nf && btn) {
    nf.style.display = "block";
    btn.onclick = () => {
      closeBarcodeModal();
      openAddFoodModal("", {
        name: "",
        barcode: ean,
        src: "EAN Manual"
      });
    };
  }
}

async function lookupBarcodeEAN(codeArg) {
  const raw = codeArg !== undefined ? String(codeArg) : (document.getElementById("inp-manual-ean")?.value || "");
  const ean = raw.replace(/\D/g, "").trim();
  if (ean.length < 8 || ean.length > 14) {
    setBarcodeStatus("Informe um código EAN válido (8 a 14 dígitos).");
    return;
  }

  const nf = document.getElementById("barcode-notfound-actions");
  if (nf) nf.style.display = "none";

  // (a1) Cache local em STATE.customFoods / ALL_FOODS
  const localMatch = (STATE.customFoods || []).find(f => String(f.barcode || "") === ean)
    || ALL_FOODS.find(f => String(f.barcode || "") === ean);
  if (localMatch) {
    closeBarcodeModal();
    openLaunchFoodModal(localMatch.id);
    showToast(`Encontrado na sua base: ${localMatch.name}`);
    return;
  }

  // (a2) Cache local IndexedDB (barcodeCache)
  if (typeof idbGetBarcode === "function") {
    const cached = await idbGetBarcode(ean);
    if (cached && cached.name) {
      closeBarcodeModal();
      openAddFoodModal("", { ...cached, barcode: ean });
      showToast(`EAN ${ean} carregado do cache local`);
      return;
    }
  }

  // (b) Consulta Open Food Facts v2 se online
  if (navigator.onLine === false) {
    showBarcodeManualFallback(ean, `Sem internet para consultar EAN ${ean}. Você pode cadastrar manualmente.`);
    return;
  }

  setBarcodeStatus(`Consultando EAN ${ean} no Open Food Facts...`);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(ean)}.json`, {
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    if (!res.ok) {
      showBarcodeManualFallback(ean, `EAN ${ean} não encontrado no Open Food Facts (HTTP ${res.status}).`);
      return;
    }
    const data = await res.json();
    if (!data || data.status !== 1 || !data.product) {
      showBarcodeManualFallback(ean, `Produto EAN ${ean} não encontrado na base pública.`);
      return;
    }

    const prod = data.product;
    const nutr = prod.nutriments || {};
    const baseName = (prod.product_name_pt || prod.product_name || prod.generic_name || `Produto ${ean}`).trim();
    const brand = (prod.brands || "").split(",")[0].trim();
    const fullName = brand && !baseName.toLowerCase().includes(brand.toLowerCase())
      ? `${baseName} (${brand})`
      : baseName;

    const rawKcal = nutr["energy-kcal_100g"] ?? nutr["energy-kcal"];
    const rawKj = nutr["energy-kj_100g"] ?? nutr["energy_100g"];
    const kcal = rawKcal !== undefined && rawKcal !== null && rawKcal !== ""
      ? parseFloat(rawKcal)
      : (rawKj ? parseFloat(rawKj) / 4.184 : 0);
    const p = parseFloat(nutr.proteins_100g ?? nutr.proteins ?? 0) || 0;
    const c = parseFloat(nutr.carbohydrates_100g ?? nutr.carbohydrates ?? 0) || 0;
    const g = parseFloat(nutr.fat_100g ?? nutr.fat ?? 0) || 0;
    const f = parseFloat(nutr.fiber_100g ?? nutr.fiber ?? 0) || 0;

    const productObj = {
      barcode: ean,
      name: fullName,
      kcal: Math.round((isNaN(kcal) ? 0 : kcal) * 10) / 10,
      p: Math.round(p * 10) / 10,
      c: Math.round(c * 10) / 10,
      g: Math.round(g * 10) / 10,
      f: Math.round(f * 10) / 10,
      src: "Open Food Facts"
    };

    if (typeof idbSetBarcode === "function") {
      idbSetBarcode(ean, productObj);
    }

    closeBarcodeModal();
    openAddFoodModal("", productObj);
    showToast(`EAN ${ean} encontrado — confira antes de salvar`);
  } catch (err) {
    clearTimeout(timeoutId);
    showBarcodeManualFallback(ean, `Falha/tempo esgotado ao consultar EAN ${ean}. Cadastre manualmente.`);
  }
}

function removeStagedItem(uid) {
  stagedItems = stagedItems.filter(x => x.uid !== uid);
  renderStaging();
  if (stagedItems.length === 0) closeStagingModal();
}

function openStagingModal() {
  if (stagedItems.length === 0) return;
  renderStaging();
  document.getElementById("staging-modal").classList.add("open");
}

function closeStagingModal(e) {
  if (!e || e.target === document.getElementById("staging-modal")) {
    document.getElementById("staging-modal").classList.remove("open");
  }
}

function renderStaging() {
  const bar = document.getElementById("staging-bar");
  const listEl = document.getElementById("staging-list");
  const countEl = document.getElementById("staging-count");
  const totalsEl = document.getElementById("staging-totals");
  const modalTotalsEl = document.getElementById("staging-modal-totals");

  if (countEl) countEl.innerText = stagedItems.length;

  if (stagedItems.length === 0) {
    if (bar) bar.classList.remove("visible");
    if (listEl) listEl.innerHTML = "";
    if (totalsEl) totalsEl.innerText = "0 kcal";
    if (modalTotalsEl) modalTotalsEl.innerText = "0 kcal";
    return;
  }

  let totKcal = 0, totP = 0, totGrams = 0;
  let html = "";
  stagedItems.forEach(st => {
    const f = findFood(st.foodId);
    if (f) {
      const r = st.grams / 100;
      const k = Math.round(f.kcal * r);
      const p = Math.round(f.p * r * 10) / 10;
      totKcal += f.kcal * r;
      totP += f.p * r;
      totGrams += st.grams;
      html += `
        <div class="food-item">
          <div>
            <div class="food-item-name">${escapeHtml(f.name)}</div>
            <div class="food-item-sub mono">${st.grams}g</div>
          </div>
          <div style="display:flex; align-items:center; gap:6px;">
            <span class="mono" style="font-size:12px; font-weight:700;">${k} kcal · ${p.toFixed(1)}P</span>
            <button type="button" class="btn-del" onclick="removeStagedItem('${st.uid}')">×</button>
          </div>
        </div>
      `;
    }
  });

  if (bar) bar.classList.add("visible");
  if (listEl) listEl.innerHTML = html;
  if (totalsEl) totalsEl.innerText = `${Math.round(totKcal)} kcal · ${totP.toFixed(0)}g P`;
  if (modalTotalsEl) modalTotalsEl.innerText = `${Math.round(totGrams)}g · ${Math.round(totKcal)} kcal · ${totP.toFixed(1)}g P`;
}

function commitStagedFoods() {
  if (stagedItems.length === 0) return;
  const meal = document.getElementById("sel-meal").value;
  const dateBR = window.ACTIVE_DATE_BR;
  if (!STATE.logsByDate[dateBR]) STATE.logsByDate[dateBR] = [];
  if (!STATE.targetsByDate[dateBR]) STATE.targetsByDate[dateBR] = { ...STATE.activeTarget };

  stagedItems.forEach(st => {
    const f = findFood(st.foodId);
    const entry = {
      id: Date.now() + Math.random(),
      client_id: makeClientId("ntl"),
      date: dateBR,
      meal: meal,
      foodId: st.foodId,
      foodSnapshot: typeof buildFoodSnapshot === "function" ? buildFoodSnapshot(f) : null,
      grams: st.grams,
      note: "",
      createdAt: new Date().toISOString()
    };
    STATE.logsByDate[dateBR].push(entry);
    queueSyncOp("log", "upsert", entry, true);
  });

  const count = stagedItems.length;
  stagedItems = [];
  saveState();
  renderStaging();
  renderHUD();
  notifyStateMutated();
  closeStagingModal();
  showToast(`${count} item(ns) lançado(s) em ${meal}`);
}

// ============================================================================
// COMBOS & RECEITAS: SALVAR, EDITAR E LANÇAR PORÇÃO PELO PESO PRONTO (g)
// ============================================================================
function computeComboStats(combo) {
  let kcal = 0, p = 0, c = 0, g = 0, rawGrams = 0;
  (combo.items || []).forEach(it => {
    const f = findFood(it.id);
    if (f) {
      const m = (parseFloat(it.g) || 0) / 100;
      kcal += f.kcal * m;
      p += f.p * m;
      c += f.c * m;
      g += f.g * m;
      rawGrams += parseFloat(it.g) || 0;
    }
  });
  const yieldGrams = parseFloat(combo.yieldGrams) > 0 ? Math.round(parseFloat(combo.yieldGrams)) : Math.max(1, Math.round(rawGrams));
  return { kcal, p, c, g, rawGrams: Math.round(rawGrams), yieldGrams };
}

function renderCombos() {
  const div = document.getElementById("combos-list");
  if (!div) return;
  div.innerHTML = "";

  STATE.combos.forEach((combo, idx) => {
    const st = computeComboStats(combo);
    const card = document.createElement("div");
    card.className = "combo-card";

    const mainBtn = document.createElement("button");
    mainBtn.type = "button";
    mainBtn.className = "combo-card-main";
    mainBtn.innerHTML = `
      <div class="combo-card-title">${escapeHtml(cleanDisplayText(combo.name))}</div>
      <div class="combo-card-sub mono">
        ${combo.meal} · <b>${Math.round(st.kcal)} kcal</b> · <span style="color:var(--p-color)">${st.p.toFixed(1)}g P</span> · ${st.yieldGrams}g
      </div>
    `;
    mainBtn.onclick = () => launchComboByGrams(idx, st.yieldGrams, combo.meal);

    const actions = document.createElement("div");
    actions.className = "combo-card-actions";

    const portionBtn = document.createElement("button");
    portionBtn.type = "button";
    portionBtn.className = "btn-sm";
    portionBtn.innerText = "Porção";
    portionBtn.onclick = (e) => openComboPortionModal(idx, e);

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn-sm";
    editBtn.innerText = "Editar";
    editBtn.onclick = (e) => openEditComboModal(idx, e);

    actions.appendChild(portionBtn);
    actions.appendChild(editBtn);
    card.appendChild(mainBtn);
    card.appendChild(actions);
    div.appendChild(card);
  });
}

function openSaveComboModal() {
  if (stagedItems.length === 0) {
    return showToast("Adicione pelo menos 1 item na cesta");
  }
  closeStagingModal();
  editingComboIdx = null;
  modalComboWorkingItems = stagedItems.map(st => ({ id: st.foodId, g: st.grams }));
  const rawSum = Math.round(modalComboWorkingItems.reduce((a, b) => a + b.g, 0));

  document.getElementById("combo-modal-title-txt").innerText = "Salvar novo combo";
  document.getElementById("inp-combo-name").value = "";
  document.getElementById("sel-combo-meal").value = document.getElementById("sel-meal").value;
  document.getElementById("inp-combo-yield").value = rawSum;
  document.getElementById("btn-combo-modal-delete").style.display = "none";
  renderComboModalWorkingList();
  document.getElementById("combo-modal").classList.add("open");
}

function openEditComboModal(idx, ev) {
  if (ev) ev.stopPropagation();
  const combo = STATE.combos[idx];
  if (!combo) return;

  editingComboIdx = idx;
  modalComboWorkingItems = combo.items.map(it => ({ id: it.id, g: it.g }));
  const st = computeComboStats(combo);

  document.getElementById("combo-modal-title-txt").innerText = "Editar combo";
  document.getElementById("inp-combo-name").value = cleanDisplayText(combo.name);
  document.getElementById("sel-combo-meal").value = combo.meal;
  document.getElementById("inp-combo-yield").value = st.yieldGrams;
  document.getElementById("btn-combo-modal-delete").style.display = "block";
  renderComboModalWorkingList();
  document.getElementById("combo-modal").classList.add("open");
}

function triggerDeleteFromEditCombo() {
  if (editingComboIdx === null) return;
  const idx = editingComboIdx;
  closeComboModal();
  requestDeleteCombo(idx);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function updateComboModalPreview() {
  const summaryEl = document.getElementById("combo-modal-preview");
  if (!summaryEl) return;
  let totK = 0, totP = 0, rawSum = 0;
  modalComboWorkingItems.forEach((it) => {
    const f = findFood(it.id);
    if (!f) return;
    const r = it.g / 100;
    totK += f.kcal * r;
    totP += f.p * r;
    rawSum += it.g;
  });
  const yieldVal = parseFloat(document.getElementById("inp-combo-yield")?.value) || rawSum;
  const kcalPer100Ready = yieldVal > 0 ? Math.round((totK / yieldVal) * 100) : 0;
  summaryEl.innerHTML = `
    <div><b>Soma:</b> ${Math.round(rawSum)}g · <b>Total:</b> ${Math.round(totK)} kcal · ${totP.toFixed(1)}g P</div>
    <div style="margin-top:2px;"><b>Densidade pronta:</b> ${kcalPer100Ready} kcal / 100g</div>
  `;
}

function renderComboModalWorkingList() {
  const container = document.getElementById("combo-modal-items-list");
  if (!container) return;

  let html = "";
  modalComboWorkingItems.forEach((it, i) => {
    const f = findFood(it.id);
    if (!f) return;
    html += `
      <div class="food-item" style="padding:8px 0;">
        <div style="flex:1; font-size:13px; font-weight:600;">${escapeHtml(f.name)}</div>
        <div style="display:flex; align-items:center; gap:6px;">
          <input type="number" class="mono" style="width:76px; margin:0; padding:6px 8px; font-size:15px; text-align:right;" value="${it.g}" min="1" oninput="updateComboWorkingItemGrams(${i}, this.value)">
          <span style="font-size:11px; color:var(--text-muted);">g</span>
          ${modalComboWorkingItems.length > 1 ? `<button type="button" class="btn-del" onclick="removeComboWorkingItem(${i})">×</button>` : ""}
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
  updateComboModalPreview();
}

function updateComboWorkingItemGrams(itemIdx, val) {
  const g = parseFloat(val);
  if (g > 0 && modalComboWorkingItems[itemIdx]) {
    modalComboWorkingItems[itemIdx].g = Math.round(g * 10) / 10;
    updateComboModalPreview();
  }
}

function removeComboWorkingItem(itemIdx) {
  if (modalComboWorkingItems.length <= 1) return;
  modalComboWorkingItems.splice(itemIdx, 1);
  renderComboModalWorkingList();
}

function syncYieldWithRawSum() {
  const rawSum = Math.round(modalComboWorkingItems.reduce((a, b) => a + (parseFloat(b.g) || 0), 0));
  document.getElementById("inp-combo-yield").value = Math.max(1, rawSum);
  renderComboModalWorkingList();
}

function closeComboModal(e) {
  if (!e || e.target === document.getElementById("combo-modal")) {
    document.getElementById("combo-modal").classList.remove("open");
    editingComboIdx = null;
  }
}

function confirmSaveCombo() {
  const name = (document.getElementById("inp-combo-name")?.value || "").trim();
  const meal = document.getElementById("sel-combo-meal")?.value || "Almoço";
  const rawSum = Math.round(modalComboWorkingItems.reduce((a, b) => a + (parseFloat(b.g) || 0), 0));
  const yieldVal = parseFloat(document.getElementById("inp-combo-yield")?.value) || rawSum;

  if (!name) return showToast("Dê um nome para o combo");
  if (modalComboWorkingItems.length === 0) return showToast("O combo precisa de pelo menos 1 item");

  if (editingComboIdx !== null && STATE.combos[editingComboIdx]) {
    STATE.combos[editingComboIdx] = normalizeCombo({
      ...STATE.combos[editingComboIdx],
      name: name,
      meal: meal,
      yieldGrams: Math.max(1, Math.round(yieldVal)),
      items: modalComboWorkingItems
    }, editingComboIdx);
    STATE.configDirty = true;
    saveState();
    renderCombos();
    notifyStateMutated();
    document.getElementById("combo-modal").classList.remove("open");
    showToast(`Combo "${name}" atualizado`);
  } else {
    const newCombo = normalizeCombo({
      id: "combo_" + Date.now(),
      client_id: makeClientId("ntc"),
      name: name,
      meal: meal,
      yieldGrams: Math.max(1, Math.round(yieldVal)),
      default: false,
      items: modalComboWorkingItems
    }, STATE.combos.length);
    STATE.combos.push(newCombo);
    STATE.configDirty = true;
    saveState();
    renderCombos();
    notifyStateMutated();
    document.getElementById("combo-modal").classList.remove("open");
    showToast(`Combo "${name}" salvo`);
  }
}

// Sheet 6: Porção do Combo pelo Peso Pronto (g)
function openComboPortionModal(idx, ev) {
  if (ev) ev.stopPropagation();
  const combo = STATE.combos[idx];
  if (!combo) return;

  portionComboIdx = idx;
  const st = computeComboStats(combo);

  document.getElementById("portion-combo-title").innerText = cleanDisplayText(combo.name);
  document.getElementById("portion-combo-subtitle").innerText =
    `Receita pronta: ${st.yieldGrams}g (${Math.round(st.kcal)} kcal · ${st.p.toFixed(1)}g P)`;
  document.getElementById("sel-portion-meal").value = combo.meal;
  document.getElementById("inp-portion-grams").value = st.yieldGrams;

  updateComboPortionPreview();
  document.getElementById("portion-modal").classList.add("open");
}

function closePortionModal(e) {
  if (!e || e.target === document.getElementById("portion-modal")) {
    document.getElementById("portion-modal").classList.remove("open");
    portionComboIdx = null;
  }
}

function setComboPortionFraction(frac) {
  if (portionComboIdx === null) return;
  const combo = STATE.combos[portionComboIdx];
  if (!combo) return;
  const st = computeComboStats(combo);
  document.getElementById("inp-portion-grams").value = Math.max(1, Math.round(st.yieldGrams * frac));
  updateComboPortionPreview();
}

function adjustComboPortionGrams(delta) {
  const inp = document.getElementById("inp-portion-grams");
  if (!inp) return;
  const cur = parseFloat(inp.value) || 0;
  inp.value = Math.max(5, Math.round(cur + delta));
  updateComboPortionPreview();
}

function updateComboPortionPreview() {
  if (portionComboIdx === null) return;
  const combo = STATE.combos[portionComboIdx];
  if (!combo) return;

  const st = computeComboStats(combo);
  const eatenG = Math.max(0, parseFloat(document.getElementById("inp-portion-grams")?.value) || 0);
  const factor = st.yieldGrams > 0 ? eatenG / st.yieldGrams : 0;
  const pct = factor * 100;

  const pKcal = Math.round(st.kcal * factor);
  const pProt = (st.p * factor).toFixed(1);
  const pCarb = (st.c * factor).toFixed(1);
  const pFat = (st.g * factor).toFixed(1);

  const scaledParts = combo.items.map(it => {
    const f = findFood(it.id);
    const sg = Math.round(it.g * factor * 10) / 10;
    return f ? `${escapeHtml(f.name)} (${sg}g)` : `${sg}g`;
  });

  const box = document.getElementById("portion-live-preview");
  if (box) {
    box.innerHTML = `
      <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
        <span><b>${pct.toFixed(0)}%</b> (${eatenG}g / ${st.yieldGrams}g)</span>
        <span style="color:var(--p-color); font-weight:700;">${pKcal} kcal · ${pProt}g P</span>
      </div>
      <div style="font-size:11px; color:var(--text-muted); margin-bottom:6px;">
        P ${pProt}g · C ${pCarb}g · G ${pFat}g
      </div>
      <div style="font-size:11px; color:var(--text-muted); border-top:1px solid var(--border); padding-top:6px;">
        ${scaledParts.join(" + ")}
      </div>
    `;
  }
}

function confirmLaunchComboPortion() {
  if (portionComboIdx === null) return;
  const eatenG = parseFloat(document.getElementById("inp-portion-grams")?.value);
  const meal = document.getElementById("sel-portion-meal")?.value || "Almoço";
  if (!eatenG || eatenG <= 0) return showToast("Informe os gramas consumidos");

  launchComboByGrams(portionComboIdx, eatenG, meal);
  document.getElementById("portion-modal").classList.remove("open");
  portionComboIdx = null;
}

function launchComboByGrams(idx, eatenReadyGrams, targetMeal) {
  const combo = STATE.combos[idx];
  if (!combo) return;

  const st = computeComboStats(combo);
  const factor = st.yieldGrams > 0 ? eatenReadyGrams / st.yieldGrams : 1;
  const pct = Math.round(factor * 100);
  const isPartial = Math.abs(factor - 1) > 0.005;
  const dateBR = window.ACTIVE_DATE_BR;
  const meal = targetMeal || combo.meal;
  const cleanName = cleanDisplayText(combo.name);

  if (!STATE.logsByDate[dateBR]) STATE.logsByDate[dateBR] = [];
  if (!STATE.targetsByDate[dateBR]) STATE.targetsByDate[dateBR] = { ...STATE.activeTarget };

  const noteStr = isPartial
    ? `${cleanName} (${eatenReadyGrams}g de ${st.yieldGrams}g · ${pct}%)`
    : `${cleanName} (100%)`;

  combo.items.forEach(it => {
    const f = findFood(it.id);
    const scaledGrams = Math.max(0.5, Math.round(it.g * factor * 10) / 10);
    const entry = {
      id: Date.now() + Math.random(),
      client_id: makeClientId("ntl"),
      date: dateBR,
      meal: meal,
      foodId: it.id,
      foodSnapshot: typeof buildFoodSnapshot === "function" ? buildFoodSnapshot(f) : null,
      grams: scaledGrams,
      note: noteStr,
      createdAt: new Date().toISOString()
    };
    STATE.logsByDate[dateBR].push(entry);
    queueSyncOp("log", "upsert", entry, true);
  });

  saveState();
  renderHUD();
  notifyStateMutated();
  showToast(
    isPartial
      ? `${eatenReadyGrams}g (${pct}%) de ${cleanName} em ${meal}`
      : `${cleanName} lançado em ${meal}`
  );
}

// Excluir Combo
function requestDeleteCombo(idx, e) {
  if (e) e.stopPropagation();
  pendingDeleteComboIdx = idx;
  const c = STATE.combos[idx];
  if (!c) return;
  document.getElementById("del-combo-name-txt").innerText = `"${cleanDisplayText(c.name)}"`;
  document.getElementById("del-combo-modal").classList.add("open");
}

function closeDeleteComboModal(e) {
  if (!e || e.target === document.getElementById("del-combo-modal")) {
    document.getElementById("del-combo-modal").classList.remove("open");
    pendingDeleteComboIdx = null;
  }
}

function confirmDeleteCombo() {
  if (pendingDeleteComboIdx === null) return;
  const removed = STATE.combos[pendingDeleteComboIdx];
  STATE.combos.splice(pendingDeleteComboIdx, 1);
  STATE.configDirty = true;
  saveState();
  renderCombos();
  notifyStateMutated();
  document.getElementById("del-combo-modal").classList.remove("open");
  pendingDeleteComboIdx = null;
  if (removed) showToast(`Combo "${cleanDisplayText(removed.name)}" excluído`);
}

// ============================================================================
// MODAL DE METAS (8 PERFIS OFICIAIS + MANUAL)
// ============================================================================
function openTargetModal() {
  renderProfileOptions();
  const cur = getTargetForDate(window.ACTIVE_DATE_BR);
  document.getElementById("inp-custom-kcal").value = cur.kcal;
  document.getElementById("inp-custom-p").value = cur.p;
  document.getElementById("inp-custom-c").value = cur.c;
  document.getElementById("inp-custom-g").value = cur.g;
  document.getElementById("inp-custom-f").value = cur.f || 25;
  document.getElementById("target-modal").classList.add("open");
}

function closeTargetModal(e) {
  if (!e || e.target === document.getElementById("target-modal")) {
    document.getElementById("target-modal").classList.remove("open");
  }
}

function applySelectedTarget(targetObj) {
  STATE.activeTarget = { ...targetObj };
  STATE.targetsByDate[window.ACTIVE_DATE_BR] = { ...targetObj };
  STATE.configDirty = true;
  saveState();
  document.getElementById("target-modal").classList.remove("open");
  renderHUD();
  notifyStateMutated();
  showToast(`Meta: ${targetObj.kcal} kcal (${targetObj.p}g P)`);
}

function renderProfileOptions() {
  const container = document.getElementById("profiles-list");
  if (!container) return;
  container.innerHTML = "";
  const cur = getTargetForDate(window.ACTIVE_DATE_BR);

  let lastRegime = "";
  window.NT_DATA.profiles.forEach(p => {
    if (p.regime !== lastRegime) {
      lastRegime = p.regime;
      const hdr = document.createElement("div");
      hdr.className = "section-title";
      hdr.style.margin = "12px 0 8px";
      hdr.innerText = p.regime;
      container.appendChild(hdr);
    }
    const isCur = cur.id === p.id || (cur.kcal === p.kcal && cur.p === p.p && cur.c === p.c);
    const div = document.createElement("div");
    div.className = "profile-opt" + (isCur ? " active" : "");
    div.innerHTML = `
      <div class="profile-opt-title">
        <span>${cleanDisplayText(p.name)}</span>
        <span class="mono">${p.kcal} kcal</span>
      </div>
      <div class="profile-opt-desc mono">P ${p.p}g · C ${p.c}g · G ${p.g}g · Fib ${p.f}g — ${p.desc}</div>
    `;
    div.onclick = () => applySelectedTarget({
      id: p.id,
      name: cleanDisplayText(p.name),
      kcal: p.kcal,
      p: p.p,
      c: p.c,
      g: p.g,
      f: p.f || 25
    });
    container.appendChild(div);
  });
}

function saveCustomTarget() {
  const k = parseInt(document.getElementById("inp-custom-kcal").value, 10);
  const p = parseInt(document.getElementById("inp-custom-p").value, 10) || 0;
  const c = parseInt(document.getElementById("inp-custom-c").value, 10) || 0;
  const g = parseInt(document.getElementById("inp-custom-g").value, 10) || 0;
  const f = parseInt(document.getElementById("inp-custom-f").value, 10) || 25;
  if (!k || k < 500) return showToast("Meta mínima de 500 kcal");

  applySelectedTarget({
    id: "custom",
    name: `Meta Manual (${k} kcal)`,
    kcal: k,
    p: p,
    c: c,
    g: g,
    f: f
  });
}

// ============================================================================
// ABA 3: PESO & ANÁLISE CORPORAL (BOTTOM SHEET PARA REGISTRO)
// ============================================================================
function initWeightInputDefaults() {
  const dateInp = document.getElementById("inp-weight-date");
  if (dateInp) dateInp.value = todayBR();
  selectWeightPeriod(detectCurrentPeriod());
}

function openWeightModal() {
  initWeightInputDefaults();
  document.getElementById("weight-modal").classList.add("open");
  const wInp = document.getElementById("new-weight");
  if (wInp) setTimeout(() => wInp.focus(), 100);
}

function closeWeightModal(e) {
  if (!e || e.target === document.getElementById("weight-modal")) {
    document.getElementById("weight-modal").classList.remove("open");
  }
}

function selectWeightPeriod(period) {
  selectedWeightPeriod = period;
  document.querySelectorAll("#period-selector .seg-btn").forEach(btn => {
    btn.classList.toggle("active", btn.getAttribute("data-period") === period);
  });
}

function selectWeightWindow(days) {
  selectedWeightWindow = days;
  document.querySelectorAll("#window-selector .seg-btn").forEach(btn => {
    btn.classList.toggle("active", parseInt(btn.getAttribute("data-win"), 10) === days);
  });
  renderFullWeightChart(selectedWeightWindow, renderWeightHistoryList);
}

function toggleExtraBodyInputs() {
  const box = document.getElementById("extra-body-inputs");
  if (!box) return;
  box.style.display = box.style.display === "none" ? "flex" : "none";
}

function addWeight() {
  const val = parseFloat(document.getElementById("new-weight")?.value);
  if (!val || val <= 30 || val >= 250) return showToast("Insira um peso válido em kg");

  const rawDate = (document.getElementById("inp-weight-date")?.value || "").trim();
  const dateBR = isValidBRDate(rawDate) ? rawDate : todayBR();

  const waistVal = parseFloat(document.getElementById("inp-weight-waist")?.value);
  const bfVal = parseFloat(document.getElementById("inp-weight-bf")?.value);

  const newEntry = normalizeWeightEntry({
    date: dateBR,
    w: val,
    period: selectedWeightPeriod,
    etapa: "Etapa 4",
    waist: !isNaN(waistVal) && waistVal > 40 ? waistVal : null,
    bf: !isNaN(bfVal) && bfVal > 3 && bfVal < 50 ? bfVal : null
  });

  const existingIdx = STATE.weights.findIndex(
    x => x.date === dateBR && x.period === selectedWeightPeriod
  );
  if (existingIdx >= 0) {
    newEntry.id = STATE.weights[existingIdx].id;
    newEntry.client_id = STATE.weights[existingIdx].client_id;
    STATE.weights[existingIdx] = newEntry;
    queueSyncOp("weight", "upsert", newEntry, false);
  } else {
    STATE.weights.push(newEntry);
    queueSyncOp("weight", "upsert", newEntry, true);
  }

  STATE.weights.sort((a, b) => a.ts - b.ts);
  saveState();

  document.getElementById("new-weight").value = "";
  if (document.getElementById("inp-weight-waist")) document.getElementById("inp-weight-waist").value = "";
  if (document.getElementById("inp-weight-bf")) document.getElementById("inp-weight-bf").value = "";

  closeWeightModal();
  renderFullWeightChart(selectedWeightWindow, renderWeightHistoryList);
  notifyStateMutated();
  const pMeta = getPeriodMeta(selectedWeightPeriod, false);
  showToast(`${newEntry.w.toFixed(2)} kg (${pMeta.label}) salvo`);
}

function deleteWeightEntry(id) {
  if (STATE.weights.length <= 1) {
    return showToast("Mantenha pelo menos 1 registro no histórico");
  }
  const target = STATE.weights.find(x => String(x.id) === String(id));
  STATE.weights = STATE.weights.filter(x => String(x.id) !== String(id));
  if (target) queueSyncOp("weight", "delete", target, false);
  saveState();
  renderFullWeightChart(selectedWeightWindow, renderWeightHistoryList);
  notifyStateMutated();
  showToast("Pesagem removida");
}

function renderWeightHistoryList(windowData, isLight) {
  const listEl = document.getElementById("weight-history-list");
  const countEl = document.getElementById("weight-count-label");
  if (countEl) countEl.innerText = windowData.length;
  if (!listEl) return;

  const bio = window.NT_DATA.biometrics;
  const reversed = [...windowData].reverse();
  let html = "";
  reversed.forEach(item => {
    const pMeta = getPeriodMeta(item.period, isLight);
    const extras = [];
    if (item.waist) {
      const rce = (item.waist / bio.heightCm).toFixed(3);
      extras.push(`Cint ${item.waist}cm · RCE ${rce}`);
    }
    if (item.bf) extras.push(`${item.bf}% BF`);
    html += `
      <div class="food-item">
        <div>
          <div style="display:flex; align-items:center; gap:8px;">
            <span class="dot" style="background:${pMeta.color}"></span>
            <span class="mono" style="font-weight:700;">${item.date}</span>
            <span style="font-size:11px; color:var(--text-muted);">${pMeta.label}</span>
          </div>
          ${extras.length ? `<div class="mono" style="font-size:11px; color:var(--text-muted); margin-left:16px; margin-top:2px;">${extras.join(" · ")}</div>` : ""}
        </div>
        <div style="display:flex; align-items:center; gap:6px;">
          <span class="mono" style="font-weight:700;">${item.w.toFixed(2)} kg</span>
          <button type="button" class="btn-del" onclick="deleteWeightEntry('${item.id}')" aria-label="Excluir">×</button>
        </div>
      </div>
    `;
  });
  listEl.innerHTML = html || '<div style="color:var(--text-muted); font-size:12px; padding:10px 0;">Nenhuma pesagem nesta janela.</div>';
}

// ============================================================================
// ABA 4: BASE DE ALIMENTOS (BOTTOM SHEET NOVO / EDITAR ALIMENTO CUSTOM — B1)
// ============================================================================
function openAddFoodModal(prefillName = "", prefillObj = null) {
  editingCustomFoodId = null;
  pendingFoodBarcode = (prefillObj && prefillObj.barcode) ? String(prefillObj.barcode) : "";
  pendingFoodSrc = (prefillObj && prefillObj.src) ? String(prefillObj.src) : "Seu Item";

  clearPastedFoodBox();

  const titleEl = document.getElementById("add-food-modal-title");
  if (titleEl) {
    titleEl.innerText = pendingFoodBarcode
      ? `Novo alimento · EAN ${pendingFoodBarcode}`
      : "Novo alimento (por 100g)";
  }
  const pasteWrap = document.getElementById("gemini-paste-wrap");
  if (pasteWrap) pasteWrap.style.display = "block";
  const btnSave = document.getElementById("btn-save-custom-food");
  const btnSaveLaunch = document.getElementById("btn-save-launch-custom-food");
  if (btnSave) btnSave.innerText = "Salvar";
  if (btnSaveLaunch) btnSaveLaunch.innerText = "Salvar e lançar";

  if (prefillObj && typeof prefillObj === "object") {
    if (prefillObj.name) document.getElementById("new-food-name").value = prefillObj.name;
    if (prefillObj.cat) document.getElementById("new-food-cat").value = prefillObj.cat;
    if (prefillObj.kcal !== undefined) document.getElementById("new-food-kcal").value = prefillObj.kcal;
    if (prefillObj.p !== undefined) document.getElementById("new-food-p").value = prefillObj.p;
    if (prefillObj.c !== undefined) document.getElementById("new-food-c").value = prefillObj.c;
    if (prefillObj.g !== undefined) document.getElementById("new-food-g").value = prefillObj.g;
    if (prefillObj.f !== undefined) document.getElementById("new-food-f").value = prefillObj.f;
    updateParsedFoodQ1Preview();
  } else if (prefillName) {
    document.getElementById("new-food-name").value = prefillName;
  }

  document.getElementById("add-food-modal").classList.add("open");
}

function openEditCustomFoodModal(foodId, ev) {
  if (ev) ev.stopPropagation();
  const target = (STATE.customFoods || []).find(x => x.id === foodId);
  if (!target) return;

  editingCustomFoodId = target.id;
  pendingFoodBarcode = target.barcode || "";
  pendingFoodSrc = target.src || "Seu Item";

  clearPastedFoodBox();

  const titleEl = document.getElementById("add-food-modal-title");
  if (titleEl) titleEl.innerText = "Editar alimento (por 100g)";
  const pasteWrap = document.getElementById("gemini-paste-wrap");
  if (pasteWrap) pasteWrap.style.display = "none";
  const btnSave = document.getElementById("btn-save-custom-food");
  const btnSaveLaunch = document.getElementById("btn-save-launch-custom-food");
  if (btnSave) btnSave.innerText = "Atualizar";
  if (btnSaveLaunch) btnSaveLaunch.innerText = "Atualizar e lançar";

  document.getElementById("new-food-name").value = target.name || "";
  document.getElementById("new-food-cat").value = target.cat || "7. Refeição Social / Estimada";
  document.getElementById("new-food-kcal").value = target.kcal ?? "";
  document.getElementById("new-food-p").value = target.p ?? 0;
  document.getElementById("new-food-c").value = target.c ?? 0;
  document.getElementById("new-food-g").value = target.g ?? 0;
  document.getElementById("new-food-f").value = target.f ?? 0;
  updateParsedFoodQ1Preview();

  document.getElementById("add-food-modal").classList.add("open");
}

function closeAddFoodModal(e) {
  if (!e || e.target === document.getElementById("add-food-modal")) {
    document.getElementById("add-food-modal").classList.remove("open");
    editingCustomFoodId = null;
    pendingFoodBarcode = "";
    pendingFoodSrc = "Seu Item";
  }
}

function clearPastedFoodBox() {
  document.getElementById("gemini-paste-input").value = "";
  document.getElementById("new-food-name").value = "";
  document.getElementById("new-food-kcal").value = "";
  document.getElementById("new-food-p").value = "";
  document.getElementById("new-food-c").value = "";
  document.getElementById("new-food-g").value = "";
  document.getElementById("new-food-f").value = "";
  const badgeEl = document.getElementById("parsed-q1-badge");
  if (badgeEl) badgeEl.innerHTML = "";
}

function extractNumBR(str) {
  if (typeof str === "number") return str;
  if (!str) return 0;
  const m = String(str).replace(",", ".").match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : 0;
}

function parsePastedFoodText(showFeedbackIfEmpty = false) {
  const raw = (document.getElementById("gemini-paste-input")?.value || "").trim();
  if (!raw) {
    if (showFeedbackIfEmpty) showToast("Cole o texto do Gemini ou preencha abaixo");
    return;
  }

  let name = "";
  let kcal = null, p = null, c = null, g = null, f = 0;

  try {
    const jm = raw.match(/\{[\s\S]*\}/);
    if (jm) {
      const obj = JSON.parse(jm[0]);
      if (obj.kcal !== undefined || obj.calorias !== undefined) {
        name = obj.name || obj.nome || "";
        kcal = extractNumBR(obj.kcal ?? obj.calorias);
        p = extractNumBR(obj.p ?? obj.prot ?? obj.proteina);
        c = extractNumBR(obj.c ?? obj.carb ?? obj.carboidrato);
        g = extractNumBR(obj.g ?? obj.gord ?? obj.gordura);
        f = extractNumBR(obj.f ?? obj.fibra ?? obj.fibras ?? 0);
      }
    }
  } catch (e) {}

  if (kcal === null || isNaN(kcal)) {
    const cleanLine = raw.split(/\r?\n/).map(l => l.trim()).find(l => l.includes("|") || l.includes(";")) || raw;
    const sep = cleanLine.includes("|") ? "|" : (cleanLine.includes(";") ? ";" : null);
    if (sep) {
      const parts = cleanLine.split(sep).map(s => s.trim()).filter(Boolean);
      if (parts.length >= 5) {
        name = parts[0].replace(/^[-*•\d.)\s]+/, "").trim();
        kcal = extractNumBR(parts[1]);
        p = extractNumBR(parts[2]);
        c = extractNumBR(parts[3]);
        g = extractNumBR(parts[4]);
        if (parts[5]) f = extractNumBR(parts[5]);
      } else if (parts.length === 4) {
        kcal = extractNumBR(parts[0]);
        p = extractNumBR(parts[1]);
        c = extractNumBR(parts[2]);
        g = extractNumBR(parts[3]);
      }
    }
  }

  if (kcal === null || isNaN(kcal)) {
    const kcalM = raw.match(/(?:kcal|calorias|energia)\s*[:=]\s*([\d.,]+)/i);
    const pM = raw.match(/(?:prot(?:e[íi]nas?)?|p)\s*[:=]\s*([\d.,]+)/i);
    const cM = raw.match(/(?:carb(?:oidratos?)?|c)\s*[:=]\s*([\d.,]+)/i);
    const gM = raw.match(/(?:gord(?:uras?)?|lip[íi]dios|g)\s*[:=]\s*([\d.,]+)/i);
    const nameM = raw.match(/(?:nome|alimento|produto|item)\s*[:=]\s*([^\n|,;]+)/i);
    if (kcalM || pM) {
      name = nameM ? nameM[1].trim() : "";
      kcal = kcalM ? extractNumBR(kcalM[1]) : 0;
      p = pM ? extractNumBR(pM[1]) : 0;
      c = cM ? extractNumBR(cM[1]) : 0;
      g = gM ? extractNumBR(gM[1]) : 0;
    }
  }

  if (kcal === null || isNaN(kcal)) {
    const normalized = raw.replace(/,/g, ".");
    const nums = normalized.match(/\d+(\.\d+)?/g);
    if (nums && nums.length >= 4) {
      let filtered = [...nums];
      if (/100\s*g/i.test(normalized) && filtered.length >= 5 && filtered[0] === "100") {
        filtered.shift();
      }
      kcal = parseFloat(filtered[0]);
      p = parseFloat(filtered[1]);
      c = parseFloat(filtered[2]);
      g = parseFloat(filtered[3]);
      const firstDigitIdx = raw.search(/\d/);
      if (firstDigitIdx > 2) {
        name = raw.slice(0, firstDigitIdx).replace(/[|:\-–—•*]/g, "").trim();
      }
    }
  }

  if (kcal === null || isNaN(kcal)) {
    if (showFeedbackIfEmpty) showToast("Use o formato: Nome | Kcal | P | C | G");
    return;
  }

  document.getElementById("new-food-name").value = name || "";
  document.getElementById("new-food-kcal").value = Math.round(kcal * 10) / 10;
  document.getElementById("new-food-p").value = Math.round((p || 0) * 10) / 10;
  document.getElementById("new-food-c").value = Math.round((c || 0) * 10) / 10;
  document.getElementById("new-food-g").value = Math.round((g || 0) * 10) / 10;
  document.getElementById("new-food-f").value = Math.round((f || 0) * 10) / 10;

  updateParsedFoodQ1Preview();
}

function updateParsedFoodQ1Preview() {
  const kcal = parseFloat(document.getElementById("new-food-kcal")?.value) || 0;
  const p = parseFloat(document.getElementById("new-food-p")?.value) || 0;
  const badgeEl = document.getElementById("parsed-q1-badge");
  if (!badgeEl) return;
  if (kcal > 0) {
    const eff = (p / kcal) * 100;
    badgeEl.innerHTML = eff >= 19.0
      ? `<span class="q1-tag">Q1 (${eff.toFixed(1)}g P/100kcal)</span>`
      : `<span class="mono" style="font-size:11px; color:var(--text-muted);">${eff.toFixed(1)}g P/100kcal</span>`;
  } else {
    badgeEl.innerHTML = "";
  }
}

function confirmAddCustomFood(andGoLaunch = false) {
  const name = (document.getElementById("new-food-name")?.value || "").trim();
  const cat = document.getElementById("new-food-cat")?.value || "7. Refeição Social / Estimada";
  const kcal = parseFloat(document.getElementById("new-food-kcal")?.value);
  const p = parseFloat(document.getElementById("new-food-p")?.value) || 0;
  const c = parseFloat(document.getElementById("new-food-c")?.value) || 0;
  const g = parseFloat(document.getElementById("new-food-g")?.value) || 0;
  const f = parseFloat(document.getElementById("new-food-f")?.value) || 0;

  if (!name) return showToast("Dê um nome para o alimento");
  if (isNaN(kcal) || kcal < 0) return showToast("Insira as calorias por 100g");

  const eff = kcal > 0 ? Math.round((p / kcal) * 1000) / 10 : 0;
  let savedFood = null;
  let isEdit = false;

  if (editingCustomFoodId) {
    const idx = STATE.customFoods.findIndex(x => x.id === editingCustomFoodId);
    if (idx >= 0) {
      isEdit = true;
      const prev = STATE.customFoods[idx];
      savedFood = {
        ...prev,
        id: prev.id,
        client_id: prev.client_id || makeClientId("ntf"),
        name: name,
        cat: cat,
        kcal: Math.round(kcal * 10) / 10,
        p: Math.round(p * 10) / 10,
        c: Math.round(c * 10) / 10,
        g: Math.round(g * 10) / 10,
        f: Math.round(f * 10) / 10,
        eff: eff,
        q1: eff >= 19.0,
        custom: true
      };
      STATE.customFoods[idx] = savedFood;
      queueSyncOp("food", "upsert", savedFood, false);
    }
  }

  if (!savedFood) {
    savedFood = {
      id: "cust_" + Date.now(),
      client_id: makeClientId("ntf"),
      name: name,
      cat: cat,
      medida: "Porção 100g",
      pesoBase: 100,
      kcal: Math.round(kcal * 10) / 10,
      p: Math.round(p * 10) / 10,
      c: Math.round(c * 10) / 10,
      g: Math.round(g * 10) / 10,
      f: Math.round(f * 10) / 10,
      eff: eff,
      q1: eff >= 19.0,
      src: pendingFoodSrc || "Seu Item",
      barcode: pendingFoodBarcode || undefined,
      tbca: false,
      custom: true
    };
    STATE.customFoods.unshift(savedFood);
    queueSyncOp("food", "upsert", savedFood, true);
  }

  saveState();
  rebuildAllFoods();
  selectedFoodId = savedFood.id;
  if (!isEdit) {
    selectedLancarCat = "ALL";
    renderLancarChips();
  }

  closeAddFoodModal();
  filterFoods();
  renderDBList();
  renderHUD();
  renderCombos();
  notifyStateMutated();

  if (andGoLaunch) {
    switchLancarView("foods");
    switchTab("lancar");
    openLaunchFoodModal(savedFood.id);
  } else {
    showToast(isEdit ? `"${name}" atualizado` : `"${name}" salvo na base`);
  }
}

function deleteCustomFood(id, ev) {
  if (ev) ev.stopPropagation();
  const target = STATE.customFoods.find(x => x.id === id);
  if (!target) return;

  // Proteção do histórico: checar se está em uso em logs ou combos
  let logUses = 0;
  Object.values(STATE.logsByDate || {}).forEach(arr => {
    if (Array.isArray(arr)) {
      logUses += arr.filter(it => it && it.foodId === id).length;
    }
  });
  const comboUses = (STATE.combos || []).filter(c => Array.isArray(c.items) && c.items.some(it => it.id === id)).length;

  if (logUses > 0 || comboUses > 0) {
    const parts = [];
    if (logUses > 0) parts.push(`${logUses} registro(s) no histórico`);
    if (comboUses > 0) parts.push(`${comboUses} combo(s)`);
    const ok = window.confirm(`"${target.name}" está sendo usado em ${parts.join(" e ")}.\nRemover pode afetar totais antigos.\n\nDeseja excluir mesmo assim?`);
    if (!ok) return;
  }

  STATE.customFoods = STATE.customFoods.filter(x => x.id !== id);
  queueSyncOp("food", "delete", target, false);
  saveState();
  rebuildAllFoods();
  if (selectedFoodId === id) selectedFoodId = ALL_FOODS[0]?.id || "f1";
  filterFoods();
  renderDBList();
  renderHUD();
  renderCombos();
  notifyStateMutated();
  showToast("Alimento removido");
}

function renderDbFilterChips() {
  const row = document.getElementById("db-chips-row");
  if (!row) return;
  const opts = [
    { id: "ALL", label: "Todos" },
    { id: "Q1", label: "Q1" },
    { id: "TBCA", label: "TBCA-USP" },
    { id: "CUSTOM", label: "Meus" }
  ];
  row.innerHTML = "";
  opts.forEach(o => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip" + (selectedDbFilter === o.id ? " active" : "");
    b.innerText = o.label;
    b.onclick = () => {
      selectedDbFilter = o.id;
      renderDbFilterChips();
      renderDBList();
    };
    row.appendChild(b);
  });
}

function renderDBList() {
  const rawQ = (document.getElementById("db-search")?.value || "").trim();
  const div = document.getElementById("db-list");
  const titleEl = document.getElementById("db-count-title");
  if (titleEl) {
    titleEl.innerText = `${ALL_FOODS.length} alimentos (${STATE.customFoods.length} seus)`;
  }
  if (!div) return;
  div.innerHTML = "";

  const filtered = ALL_FOODS.filter(f => {
    if (!matchesCategoryChip(f, selectedDbFilter)) return false;
    return matchesSearchTokens(f, rawQ);
  });

  if (filtered.length === 0) {
    div.innerHTML = '<div style="padding:16px; font-size:13px; color:var(--text-muted);">Nenhum alimento encontrado.</div>';
    return;
  }

  filtered.forEach(f => {
    const row = document.createElement("div");
    row.className = "food-row";
    row.innerHTML = `
      <div class="food-row-main">
        <div class="food-row-title">
          <span>${escapeHtml(f.name)}</span>
          ${f.q1 ? '<span class="q1-tag">Q1</span>' : ""}
          ${f.tbca ? '<span class="tbca-tag">TBCA</span>' : ""}
          ${f.custom ? '<span class="custom-tag">Meu</span>' : ""}
        </div>
        <div class="food-row-macros mono">
          ${Math.round(f.kcal)} kcal · P ${f.p}g · C ${f.c}g · G ${f.g}g (${f.eff} P/100)
        </div>
      </div>
      ${f.custom ? `
        <div class="food-row-actions">
          <button type="button" class="btn-edit-icon" onclick="openEditCustomFoodModal('${f.id}', event)" aria-label="Editar">✎</button>
          <button type="button" class="btn-del" onclick="deleteCustomFood('${f.id}', event)" aria-label="Remover">×</button>
        </div>` : ""}
    `;
    row.onclick = () => openLaunchFoodModal(f.id);
    div.appendChild(row);
  });
}

// ============================================================================
// SHEET 10: HUB DADOS, SYNC PC/EXCEL, BACKUP & PONTE GEMINI
// ============================================================================
function openDataModal() {
  const queueInfo = document.getElementById("sync-queue-status");
  if (queueInfo) {
    const totalDays = Object.keys(STATE.logsByDate).filter(k => (STATE.logsByDate[k] || []).length > 0).length;
    queueInfo.innerText = `${ALL_FOODS.length} alimentos · ${STATE.weights.length} pesagens · ${totalDays} dia(s) com refeições`;
  }
  if (typeof updateSyncUI === "function") updateSyncUI();
  if (typeof checkServerHealth === "function") checkServerHealth();
  document.getElementById("data-modal").classList.add("open");
}

function closeDataModal(e) {
  if (!e || e.target === document.getElementById("data-modal")) {
    document.getElementById("data-modal").classList.remove("open");
  }
}
