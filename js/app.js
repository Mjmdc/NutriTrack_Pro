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

let selectedWeightPeriod = "noite";
let selectedWeightWindow = 360;

// Modais de Combos / Porções / Edição de Item
let editingComboIdx = null;
let modalComboWorkingItems = [];
let pendingDeleteComboIdx = null;
let portionComboIdx = null;
let editingLogRef = null; // { dateBR, logKey }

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

function showToast(msg) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.innerText = msg;
  t.classList.add("show");
  clearTimeout(window._ntToastTimer);
  window._ntToastTimer = setTimeout(() => t.classList.remove("show"), 2400);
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

  if (diffKcal >= 0) {
    if (hudTitleEl) hudTitleEl.innerText = "Restante";
    if (hudRemainEl) {
      hudRemainEl.classList.remove("over");
      hudRemainEl.innerHTML = `${diffKcal} <span class="unit">kcal</span>`;
    }
    if (barKcalEl) barKcalEl.classList.remove("over");
  } else {
    if (hudTitleEl) hudTitleEl.innerText = "Acima da meta";
    if (hudRemainEl) {
      hudRemainEl.classList.add("over");
      hudRemainEl.innerHTML = `${diffKcal} <span class="unit">kcal</span>`;
    }
    if (barKcalEl) barKcalEl.classList.add("over");
  }

  if (hudSubEl) hudSubEl.innerText = `${eatenKcal} / ${tgt.kcal}`;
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
  renderMealsList(dateBR);
  renderDailyKcalChart(dateBR);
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
      const f = findFood(it.foodId);
      if (f) {
        const ratio = (parseFloat(it.grams) || 0) / 100;
        const ikcal = Math.round(f.kcal * ratio);
        const ip = Math.round(f.p * ratio * 10) / 10;
        mKcal += f.kcal * ratio;
        mP += f.p * ratio;
        mC += f.c * ratio;
        mG += f.g * ratio;
        const noteStr = it.note ? ` · ${it.note}` : "";
        const logKey = String(it.client_id || it.id);
        itemsHtml += `
          <div class="food-item">
            <div class="food-item-clickable" onclick="openEditLogModal('${dateBR}', '${logKey}')">
              <div class="food-item-name">${f.name}</div>
              <div class="food-item-sub mono">${it.grams}g${noteStr}</div>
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
        ${itemsHtml || '<div style="color:var(--text-muted); font-size:12px; padding:10px 0;">Nenhum item registrado.</div>'}
      </div>
    `;
    container.appendChild(box);
  });
}

function delLogItem(dateBR, logKey) {
  const arr = STATE.logsByDate[dateBR] || [];
  const match = (x) => String(x.client_id || x.id) === String(logKey);
  const target = arr.find(match);
  STATE.logsByDate[dateBR] = arr.filter(x => !match(x));
  if (target) queueSyncOp("log", "delete", target, false);
  saveState();
  renderHUD();
  notifyStateMutated();
}

function openEditLogModal(dateBR, logKey) {
  const arr = STATE.logsByDate[dateBR] || [];
  const item = arr.find(x => String(x.client_id || x.id) === String(logKey));
  if (!item) return;
  const f = findFood(item.foodId);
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

function filterFoods() {
  const rawQ = (document.getElementById("food-search")?.value || "").trim();
  const q = rawQ.toLowerCase();
  const div = document.getElementById("search-results");
  if (!div) return;
  div.innerHTML = "";

  let matches = ALL_FOODS.filter(f => {
    if (!matchesCategoryChip(f, selectedLancarCat)) return false;
    return matchesSearchTokens(f, rawQ);
  });

  if (selectedLancarCat === "FREQ") {
    const freq = getFoodFrequencyMap();
    const hasLogs = Object.keys(freq).length > 0;
    if (hasLogs) {
      matches = [...matches].sort((a, b) => (freq[b.id] || 0) - (freq[a.id] || 0));
    } else {
      matches = matches.filter(f => !f.tbca);
    }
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

// Bottom Sheet: Lançar Alimento
function openLaunchFoodModal(foodId) {
  const f = findFood(foodId);
  if (!f) return;
  selectedFoodId = f.id;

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

function updateLiveFoodPreview() {
  const f = findFood(selectedFoodId);
  const g = parseFloat(document.getElementById("food-grams")?.value) || 0;
  const prevEl = document.getElementById("live-food-preview");
  const btnMedida = document.getElementById("btn-quick-medida");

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

  const r = g / 100;
  const kcal = Math.round(f.kcal * r);
  const p = (f.p * r).toFixed(1);
  const c = (f.c * r).toFixed(1);
  const fat = (f.g * r).toFixed(1);

  prevEl.innerHTML = `
    <div class="live-preview-kcal">${kcal} <span style="font-size:12px; font-weight:600; color:var(--text-muted);">kcal</span></div>
    <div class="live-preview-macros">
      <span style="color:var(--p-color)">${p}P</span>
      <span style="color:var(--c-color)">${c}C</span>
      <span style="color:var(--g-color)">${fat}G</span>
    </div>
  `;
}

// Lançar 1 item direto (permanece na aba Lançar — Regra de Ouro)
function directLaunchSelectedFood() {
  const g = parseFloat(document.getElementById("food-grams")?.value);
  if (!g || g <= 0) return showToast("Insira o peso em gramas");
  const f = findFood(selectedFoodId);
  if (!f) return;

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
  saveState();
  renderHUD();
  notifyStateMutated();
  closeLaunchFoodModal();
  showToast(`${f.name} (${entry.grams}g) em ${meal}`);
}

// Cesta de Seleção Múltipla (Staging Flutuante + Bottom Sheet)
function stageSelectedFood() {
  const g = parseFloat(document.getElementById("food-grams")?.value);
  if (!g || g <= 0) return showToast("Insira o peso em gramas");
  const f = findFood(selectedFoodId);
  if (!f) return;

  stagedItems.push({
    uid: makeClientId("stg"),
    foodId: f.id,
    grams: Math.round(g * 10) / 10
  });
  renderStaging();
  closeLaunchFoodModal();
  showToast(`${f.name} (${g}g) na cesta`);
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
            <div class="food-item-name">${f.name}</div>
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
      <div class="combo-card-title">${cleanDisplayText(combo.name)}</div>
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
    return f ? `${f.name} (${sg}g)` : `${sg}g`;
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
// ABA 4: BASE DE ALIMENTOS (BOTTOM SHEET NOVO ALIMENTO)
// ============================================================================
function openAddFoodModal(prefillName = "") {
  clearPastedFoodBox();
  if (prefillName) {
    document.getElementById("new-food-name").value = prefillName;
  }
  document.getElementById("add-food-modal").classList.add("open");
}

function closeAddFoodModal(e) {
  if (!e || e.target === document.getElementById("add-food-modal")) {
    document.getElementById("add-food-modal").classList.remove("open");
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
  const newFood = {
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
    src: "Seu Item",
    tbca: false,
    custom: true
  };

  STATE.customFoods.unshift(newFood);
  queueSyncOp("food", "upsert", newFood, true);
  saveState();
  rebuildAllFoods();
  selectedFoodId = newFood.id;
  selectedLancarCat = "ALL";
  renderLancarChips();

  closeAddFoodModal();
  filterFoods();
  renderDBList();
  notifyStateMutated();

  if (andGoLaunch) {
    switchLancarView("foods");
    switchTab("lancar");
    openLaunchFoodModal(newFood.id);
  } else {
    showToast(`"${name}" salvo na base`);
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
      ${f.custom ? `<button type="button" class="btn-del" onclick="deleteCustomFood('${f.id}', event)" aria-label="Remover">×</button>` : ""}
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
