// ============================================================================
// NutriTrack Pro — Backup .JSON, Exportadores .CSV (1:1 Sheets/Excel) e Ponte Gemini
// ============================================================================

function triggerBlobDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 300);
}

function csvEscape(val) {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes(";")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatDecBR(num, decimals = 1) {
  if (num === null || num === undefined || isNaN(num)) return "";
  return Number(num).toFixed(decimals).replace(".", ",");
}

// 1. BACKUP COMPLETO (.JSON)
function exportBackupJSON() {
  const stamp = todayBR().replace(/\//g, "-");
  const payload = {
    exportedAt: new Date().toISOString(),
    dateBR: todayBR(),
    app: "NutriTrack Pro — Mateus",
    state: STATE
  };
  triggerBlobDownload(JSON.stringify(payload, null, 2), `NutriTrack_Backup_${stamp}.json`, "application/json;charset=utf-8");
  showToast("Backup .JSON salvo");
}

function importBackupJSON(event) {
  const file = event.target?.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      const incoming = parsed.state && parsed.state.version ? parsed.state : parsed;
      if (!incoming || typeof incoming !== "object") {
        return showToast("Arquivo JSON inválido");
      }
      STATE = {
        ...STATE,
        ...incoming,
        version: "5.0"
      };
      saveState();
      loadState();
      applySavedTheme();
      renderAll();
      closeDataModal();
      showToast("Backup restaurado");
    } catch (err) {
      showToast("Erro ao ler arquivo de backup");
    } finally {
      event.target.value = "";
    }
  };
  reader.readAsText(file, "utf-8");
}

// 2. EXPORTAÇÃO CSV 1:1 COM PLANILHA OFICIAL (UTF-8 BOM p/ Excel BR)
function exportLogRefeicoesCSV() {
  const header = [
    "Data", "Refeição", "Alimento", "Categoria", "Fonte",
    "Qtd Consumida (g)", "Kcal", "Proteína (g)", "Carbo (g)", "Gordura (g)", "Observações"
  ];
  const rows = [header.map(csvEscape).join(",")];

  const allDates = Object.keys(STATE.logsByDate).sort((a, b) => brToIso(a).localeCompare(brToIso(b)));
  allDates.forEach(dateBR => {
    const items = STATE.logsByDate[dateBR] || [];
    items.forEach(it => {
      const f = findFood(it.foodId) || it.foodSnapshot;
      if (!f) return;
      const ratio = (parseFloat(it.grams) || 0) / 100;
      const row = [
        dateBR,
        it.meal,
        f.name,
        f.cat || "7. Refeição Social / Estimada",
        f.src || (it.origem === "quick_add" ? "Quick Add" : "App"),
        formatDecBR(it.grams, 1),
        Math.round(f.kcal * ratio),
        formatDecBR(f.p * ratio, 1),
        formatDecBR(f.c * ratio, 1),
        formatDecBR(f.g * ratio, 1),
        it.note || ""
      ];
      rows.push(row.map(csvEscape).join(","));
    });
  });

  triggerBlobDownload("\uFEFF" + rows.join("\r\n"), "Log_Refeicoes.csv", "text/csv;charset=utf-8");
  showToast("Log_Refeicoes.csv exportado");
}

function exportBancoAlimentosCSV() {
  const header = [
    "Alimento", "Categoria", "Medida Caseira Ref.", "Peso Base (g)",
    "Kcal", "Proteína (g)", "Carbo (g)", "Gordura (g)", "Eficiência (Prot/100kcal)", "Fonte"
  ];
  const rows = [header.map(csvEscape).join(",")];

  ALL_FOODS.forEach(f => {
    // Exporta em base 100g padronizada (ou mantendo referência da medida caseira)
    const row = [
      f.name,
      f.cat,
      f.medida || "Porção 100g",
      100,
      formatDecBR(f.kcal, 1),
      formatDecBR(f.p, 1),
      formatDecBR(f.c, 1),
      formatDecBR(f.g, 1),
      formatDecBR(f.eff, 1),
      f.src || "TBCA-USP"
    ];
    rows.push(row.map(csvEscape).join(","));
  });

  triggerBlobDownload("\uFEFF" + rows.join("\r\n"), "Banco_Alimentos.csv", "text/csv;charset=utf-8");
  showToast("Banco_Alimentos.csv exportado");
}

function exportResumoDiarioCSV() {
  const header = [
    "Data", "Etapa / Fase", "Perfil do Dia", "Peso Jejum (kg)", "Média Móvel 5d (kg)",
    "Meta Kcal", "Kcal Consumidas", "Saldo Kcal", "Proteína (g)", "Prot (g/kg)",
    "Carbo (g)", "Gordura (g)", "Treino / Corrida", "Faixa de Passos", "Saciedade (1-5)", "Flag Retenção"
  ];
  const rows = [header.map(csvEscape).join(",")];

  // Unifica datas que possuem pesagem ou log alimentar
  const dateSet = new Set(Object.keys(STATE.logsByDate));
  STATE.weights.forEach(w => dateSet.add(w.date));
  const sortedDates = Array.from(dateSet).sort((a, b) => brToIso(a).localeCompare(brToIso(b)));

  const sortedWeights = [...STATE.weights].sort((a, b) => a.ts - b.ts);
  const weightWindow = [];

  sortedDates.forEach(dateBR => {
    const dayWeights = sortedWeights.filter(w => w.date === dateBR);
    const wEntry = dayWeights.length > 0 ? dayWeights[dayWeights.length - 1] : null;
    if (wEntry) weightWindow.push(wEntry.w);
    const sma5 = weightWindow.length > 0
      ? weightWindow.slice(-5).reduce((acc, v) => acc + v, 0) / Math.min(5, weightWindow.length)
      : null;

    const totals = computeDayTotals(dateBR);
    const hasLogs = totals.count > 0;
    const tgt = STATE.targetsByDate[dateBR] || (hasLogs ? STATE.activeTarget : null);
    const lastKnownWeight = weightWindow.length > 0 ? weightWindow[weightWindow.length - 1] : 70.2;

    const row = [
      dateBR,
      wEntry?.etapa || "Etapa 4",
      tgt ? tgt.name.replace(/^[🔥🛡️🎯]\s*/, "") : "",
      wEntry ? formatDecBR(wEntry.w, 2) : "",
      wEntry && sma5 ? formatDecBR(sma5, 2) : "",
      tgt ? tgt.kcal : "",
      hasLogs ? Math.round(totals.kcal) : "",
      hasLogs && tgt ? Math.round(tgt.kcal - totals.kcal) : "",
      hasLogs ? formatDecBR(totals.p, 1) : "",
      hasLogs && lastKnownWeight > 0 ? formatDecBR(totals.p / lastKnownWeight, 2) : "",
      hasLogs ? formatDecBR(totals.c, 1) : "",
      hasLogs ? formatDecBR(totals.g, 1) : "",
      "", "", "", ""
    ];
    rows.push(row.map(csvEscape).join(","));
  });

  triggerBlobDownload("\uFEFF" + rows.join("\r\n"), "Resumo_Diario.csv", "text/csv;charset=utf-8");
  showToast("Resumo_Diario.csv exportado");
}

// 3. PONTE GEMINI (COPIAR CONTEXTO + APLICAR PATCH JSON)
function copyGeminiContext(activeDateBR) {
  const tgt = getTargetForDate(activeDateBR);
  const totals = computeDayTotals(activeDateBR);
  const logs = getLogsForDate(activeDateBR);
  const sortedW = [...STATE.weights].sort((a, b) => a.ts - b.ts);
  const trends = computeWeightTrends(sortedW);

  const mealLines = window.NT_DATA.meals.map(m => {
    const mItems = logs.filter(x => x.meal === m);
    if (mItems.length === 0) return `- ${m}: (vazio)`;
    const desc = mItems.map(it => {
      const f = findFood(it.foodId) || it.foodSnapshot;
      return f ? `${f.name} (${it.grams}g)` : `${it.foodId} (${it.grams}g)`;
    }).join(" + ");
    return `- ${m}: ${desc}`;
  }).join("\n");

  const saldoKcal = Math.round(tgt.kcal - totals.kcal);
  const faltaP = Math.round(tgt.p - totals.p);

  const text = [
    `# Contexto NutriTrack Pro — Mateus (${activeDateBR})`,
    `- **Perfil/Meta Ativa:** ${tgt.name} (${tgt.kcal} kcal | P: ${tgt.p}g | C: ${tgt.c}g | G: ${tgt.g}g | Fibras: ${tgt.f || 25}g)`,
    `- **Consumido em ${activeDateBR}:** ${Math.round(totals.kcal)} kcal | P: ${totals.p.toFixed(1)}g | C: ${totals.c.toFixed(1)}g | G: ${totals.g.toFixed(1)}g | Fibras: ${totals.f.toFixed(1)}g`,
    `- **Saldo do Dia:** ${saldoKcal} kcal | Falta Proteína: ${faltaP}g`,
    `- **Peso Recente:** ${trends.lastW.toFixed(2)} kg (SMA 5d: ${trends.sma5.toFixed(2)} kg • EMA: ${trends.ema.toFixed(2)} kg • Alvo 15% BF: 66,90 kg)`,
    ``,
    `## Refeições de ${activeDateBR}`,
    mealLines,
    ``,
    `> Se quiser sugerir ajustes para fechar os macros de hoje, você também pode devolver um Patch JSON no formato:`,
    `> \`{"date":"${activeDateBR}","addLogs":[{"meal":"Jantar / Ceia","foodName":"Peito de Frango / Sasami (Grelhado)","grams":150}]}\``
  ].join("\n");

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      showToast("Resumo copiado para o Gemini");
    }).catch(() => {
      prompt("Copie o texto abaixo:", text);
    });
  } else {
    prompt("Copie o texto abaixo:", text);
  }
}

function applyGeminiPatch() {
  const raw = (document.getElementById("gemini-patch-input")?.value || "").trim();
  if (!raw) return showToast("Cole o JSON gerado pelo Gemini primeiro");

  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    const patch = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
    const dateBR = patch.date && isValidBRDate(patch.date) ? patch.date : window.ACTIVE_DATE_BR;
    let appliedCount = 0;

    // 1. Novos alimentos no patch
    if (Array.isArray(patch.addFoods)) {
      patch.addFoods.forEach(nf => {
        if (!nf.name || nf.kcal === undefined) return;
        const kcal = parseFloat(nf.kcal) || 0;
        const p = parseFloat(nf.p) || 0;
        const eff = kcal > 0 ? Math.round((p / kcal) * 1000) / 10 : 0;
        const item = {
          id: "cust_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
          client_id: makeClientId("ntf"),
          name: String(nf.name).trim(),
          cat: nf.cat || "7. Refeição Social / Estimada",
          medida: nf.medida || "Porção 100g",
          pesoBase: 100,
          kcal: kcal,
          p: p,
          c: parseFloat(nf.c) || 0,
          g: parseFloat(nf.g) || 0,
          f: parseFloat(nf.f) || 0,
          eff: eff,
          q1: eff >= 19.0,
          src: "Ponte Gemini",
          tbca: false,
          custom: true
        };
        STATE.customFoods.unshift(item);
        queueSyncOp("food", "upsert", item, true);
        appliedCount++;
      });
      rebuildAllFoods();
    }

    // 2. Lançamentos de refeições
    if (Array.isArray(patch.addLogs)) {
      if (!STATE.logsByDate[dateBR]) STATE.logsByDate[dateBR] = [];
      patch.addLogs.forEach(lg => {
        let food = lg.foodId ? findFood(lg.foodId) : null;
        if (!food && lg.foodName) {
          const q = String(lg.foodName).toLowerCase();
          food = ALL_FOODS.find(x => x.name.toLowerCase() === q) || ALL_FOODS.find(x => x.name.toLowerCase().includes(q));
        }
        if (food && lg.grams > 0) {
          const entry = {
            id: Date.now() + Math.random(),
            client_id: makeClientId("ntl"),
            date: dateBR,
            meal: lg.meal || "Jantar / Ceia",
            foodId: food.id,
            grams: Math.round(parseFloat(lg.grams) * 10) / 10,
            note: lg.note || "Via Ponte Gemini",
            createdAt: new Date().toISOString()
          };
          STATE.logsByDate[dateBR].push(entry);
          queueSyncOp("log", "upsert", entry, true);
          appliedCount++;
        }
      });
    }

    // 3. Pesagem no patch
    if (patch.addWeight && patch.addWeight.w > 30) {
      const wDate = patch.addWeight.date && isValidBRDate(patch.addWeight.date) ? patch.addWeight.date : dateBR;
      const wEntry = normalizeWeightEntry({
        date: wDate,
        w: patch.addWeight.w,
        period: patch.addWeight.period || detectCurrentPeriod(),
        waist: patch.addWeight.waist ?? null,
        bf: patch.addWeight.bf ?? null
      });
      STATE.weights.push(wEntry);
      STATE.weights.sort((a, b) => a.ts - b.ts);
      queueSyncOp("weight", "upsert", wEntry, true);
      appliedCount++;
    }

    if (appliedCount === 0) {
      return showToast("Nenhum item válido encontrado no Patch JSON");
    }

    saveState();
    document.getElementById("gemini-patch-input").value = "";
    renderAll();
    closeDataModal();
    showToast(`Patch aplicado (${appliedCount} registro(s))`);
  } catch (e) {
    showToast("JSON inválido no campo de Patch");
  }
}
