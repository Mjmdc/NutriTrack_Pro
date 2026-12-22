// ============================================================================
// NutriTrack Pro — Gráficos Chart.js e Cálculos de Análise Corporal (charts.js)
// ============================================================================

let dailyKcalChartInstance = null;
let fullWeightChartInstance = null;

function getPeriodMeta(period, isLight) {
  if (period === "manha") {
    return { label: "Manhã", color: isLight ? "#059669" : "#10B981" };
  }
  if (period === "tarde") {
    return { label: "Tarde", color: isLight ? "#D97706" : "#F59E0B" };
  }
  return { label: "Noite", color: isLight ? "#7C3AED" : "#8B5CF6" };
}

// Calcula SMA 5d e EMA (alpha = 0.25) sobre série ordenada cronologicamente
function computeWeightTrends(sortedWeights) {
  if (!sortedWeights || sortedWeights.length === 0) {
    return { lastW: 70.2, sma5: 70.2, ema: 70.2 };
  }
  const alpha = 0.25;
  let ema = sortedWeights[0].w;
  sortedWeights.forEach((item, i) => {
    if (i === 0) ema = item.w;
    else ema = alpha * item.w + (1 - alpha) * ema;
  });
  const tail5 = sortedWeights.slice(-5);
  const sma5 = tail5.reduce((acc, x) => acc + x.w, 0) / tail5.length;
  const lastW = sortedWeights[sortedWeights.length - 1].w;
  return {
    lastW: Math.round(lastW * 100) / 100,
    sma5: Math.round(sma5 * 100) / 100,
    ema: Math.round(ema * 100) / 100
  };
}

// Renderiza o Card de Análise Corporal (Progresso 75,40 -> Atual -> 66,90 kg, BF%, MLG, Cintura/RCE)
function renderBodyAnalysisCard() {
  const bio = window.NT_DATA.biometrics;
  const sorted = [...STATE.weights].sort((a, b) => a.ts - b.ts);
  if (sorted.length === 0) return;

  const { lastW, sma5, ema } = computeWeightTrends(sorted);

  // Última cintura e BF medidos (ou baseline de referência)
  const lastWaistEntry = [...sorted].reverse().find(x => x.waist && x.waist > 40);
  const waistCm = lastWaistEntry ? lastWaistEntry.waist : bio.refWaistCm;
  const rce = waistCm / bio.heightCm;

  const lastBfEntry = [...sorted].reverse().find(x => x.bf && x.bf > 3 && x.bf < 50);
  let bfPct, leanMassKg, fatMassKg;
  if (lastBfEntry && lastBfEntry.iso === sorted[sorted.length - 1].iso) {
    bfPct = lastBfEntry.bf;
    fatMassKg = lastW * (bfPct / 100);
    leanMassKg = lastW - fatMassKg;
  } else {
    // Estima preservando MLG de referência (56,86 kg) sobre a tendência/peso atual
    leanMassKg = bio.refLeanMassKg;
    fatMassKg = Math.max(2.5, lastW - leanMassKg);
    bfPct = (fatMassKg / lastW) * 100;
  }

  const totalToLose = bio.startWeight - bio.targetWeightKg; // 75.40 - 66.90 = 8.50 kg
  const lostSoFar = bio.startWeight - lastW;
  const pctDone = Math.max(0, Math.min(100, (lostSoFar / totalToLose) * 100));
  const kgRemaining = Math.max(0, lastW - bio.targetWeightKg);

  const elProgPct = document.getElementById("body-prog-pct");
  const elProgBar = document.getElementById("body-prog-bar");
  const elProgSub = document.getElementById("body-prog-sub");
  const elTrend = document.getElementById("body-stat-trend");
  const elTrendSub = document.getElementById("body-stat-trend-sub");
  const elBf = document.getElementById("body-stat-bf");
  const elBfSub = document.getElementById("body-stat-bf-sub");
  const elRce = document.getElementById("body-stat-rce");
  const elRceSub = document.getElementById("body-stat-rce-sub");
  const elRem = document.getElementById("body-stat-rem");
  const elRemSub = document.getElementById("body-stat-rem-sub");

  if (elProgPct) elProgPct.innerText = `${pctDone.toFixed(0)}% da meta (15% BF)`;
  if (elProgBar) elProgBar.style.width = `${pctDone.toFixed(1)}%`;
  if (elProgSub) {
    const deltaTotal = lastW - bio.startWeight;
    const sign = deltaTotal > 0 ? "+" : "";
    elProgSub.innerText = `${bio.startWeight.toFixed(2)} → ${lastW.toFixed(2)} (${sign}${deltaTotal.toFixed(2)} kg) → Alvo ${bio.targetWeightKg.toFixed(2)} kg`;
  }

  if (elTrend) elTrend.innerText = `${sma5.toFixed(2)} kg`;
  if (elTrendSub) elTrendSub.innerText = `SMA 5d · EMA ${ema.toFixed(2)} kg`;

  if (elBf) elBf.innerText = `${bfPct.toFixed(1)}% BF`;
  if (elBfSub) elBfSub.innerText = `MLG ${leanMassKg.toFixed(1)} kg · Gord ${fatMassKg.toFixed(1)} kg`;

  if (elRce) elRce.innerText = `${rce.toFixed(3)}`;
  if (elRceSub) {
    const statusRce = rce <= bio.targetRce ? "Meta batida" : `Alvo ≤ ${bio.targetRce.toFixed(3)} (${bio.targetWaistCm} cm)`;
    elRceSub.innerText = `${waistCm.toFixed(1)} cm · ${statusRce}`;
  }

  if (elRem) elRem.innerText = kgRemaining > 0 ? `-${kgRemaining.toFixed(2)} kg` : "Meta atingida";
  if (elRemSub) elRemSub.innerText = `Para ${bio.targetBfPct.toFixed(0)}% BF (${bio.targetWeightKg.toFixed(2)} kg)`;
}

// Gráfico de Barras: Consumo Diário (Últimos 14 dias até a data ativa) na aba Home
function renderDailyKcalChart(activeDateBR) {
  const canvasEl = document.getElementById("dailyKcalChart");
  if (!canvasEl || typeof Chart === "undefined") return;
  const ctx = canvasEl.getContext("2d");

  const isLight = document.body.classList.contains("light");
  const gridColor = isLight ? "#E4E4E7" : "#1F1F24";
  const textColor = isLight ? "#52525B" : "#A1A1AA";
  const barColor = isLight ? "#09090B" : "#FAFAFA";
  const activeBarColor = isLight ? "#059669" : "#10B981";

  const labels = [];
  const values = [];
  const targets = [];
  const barColors = [];

  for (let i = 13; i >= 0; i--) {
    const dBR = addDaysBR(activeDateBR, -i);
    const totals = computeDayTotals(dBR);
    const tgt = getTargetForDate(dBR);
    labels.push(shortBR(dBR));
    values.push(Math.round(totals.kcal));
    targets.push(tgt.kcal);
    barColors.push(i === 0 ? activeBarColor : barColor);
  }

  if (dailyKcalChartInstance) dailyKcalChartInstance.destroy();
  dailyKcalChartInstance = new Chart(ctx, {
    type: "bar",
    data: {
      labels: labels,
      datasets: [
        {
          type: "line",
          label: "Meta (kcal)",
          data: targets,
          borderColor: isLight ? "#059669" : "#10B981",
          borderWidth: 1.5,
          borderDash: [4, 4],
          pointRadius: 0,
          fill: false,
          order: 1
        },
        {
          type: "bar",
          label: "Consumido (kcal)",
          data: values,
          backgroundColor: barColors,
          borderRadius: 4,
          maxBarThickness: 22,
          order: 2
        }
      ]
    },
    options: {
      responsive: true,
      animation: { duration: 200 },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (c) => ` ${c.dataset.label}: ${c.parsed.y} kcal`
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: textColor, font: { size: 9 }, maxRotation: 45, minRotation: 0 }
        },
        y: {
          beginAtZero: true,
          suggestedMax: Math.max(2000, getTargetForDate(activeDateBR).kcal + 250),
          grid: { color: gridColor },
          ticks: { color: textColor, font: { size: 10 }, maxTicksLimit: 5 }
        }
      }
    }
  });
}

// Gráfico de Evolução de Peso (Aba Peso — 100% fiel às travas da v4.2)
function renderFullWeightChart(selectedWindowDays, renderListCallback) {
  renderBodyAnalysisCard();

  const canvasEl = document.getElementById("fullWeightChart");
  if (!canvasEl || typeof Chart === "undefined") return;
  const ctxFull = canvasEl.getContext("2d");

  const isLight = document.body.classList.contains("light");
  const gridColor = isLight ? "#E4E4E7" : "#1F1F24";
  const textColor = isLight ? "#52525B" : "#A1A1AA";
  const lineNeutral = isLight ? "#52525B" : "#A1A1AA";
  const pointBorder = isLight ? "#FFFFFF" : "#09090B";

  if (!STATE.weights || STATE.weights.length === 0) return;

  const sorted = [...STATE.weights].sort((a, b) => a.ts - b.ts);
  const lastEntry = sorted[sorted.length - 1];
  const lastWEl = document.getElementById("txt-last-weight");
  if (lastWEl && lastEntry) lastWEl.innerText = `${lastEntry.w.toFixed(2)} kg`;

  const DAY_MS = 86400000;
  const endTs = lastEntry.ts;
  const rawStartTs = endTs - (selectedWindowDays - 1) * DAY_MS;
  const firstTs = sorted[0].ts;
  const startTs = selectedWindowDays >= 360 ? Math.max(firstTs, rawStartTs) : rawStartTs;

  const windowData = sorted.filter(x => x.ts >= startTs && x.ts <= endTs);

  const deltaEl = document.getElementById("txt-window-delta");
  if (deltaEl) {
    if (windowData.length >= 2) {
      const diff = windowData[windowData.length - 1].w - windowData[0].w;
      const sign = diff > 0 ? "+" : "";
      deltaEl.innerText = `Janela ${selectedWindowDays}d: ${sign}${diff.toFixed(2)} kg (${windowData.length} pesagens)`;
    } else {
      deltaEl.innerText = `Janela ${selectedWindowDays}d (${windowData.length} pesagem)`;
    }
  }

  // Agrupa pesagens por dia ISO (preservando múltiplos turnos no mesmo dia para a tooltip)
  const byIso = new Map();
  windowData.forEach(item => {
    if (!byIso.has(item.iso)) byIso.set(item.iso, []);
    byIso.get(item.iso).push(item);
  });

  const timelineLabels = [];
  const timelineValues = [];
  const timelineMeta = [];
  const pointColors = [];
  const pointRadii = [];
  const pointHoverRadii = [];

  const totalDays = Math.max(1, Math.round((endTs - startTs) / DAY_MS) + 1);
  for (let i = 0; i < totalDays; i++) {
    const curTs = startTs + i * DAY_MS;
    const dateBR = timestampToBR(curTs);
    const iso = brToIso(dateBR);
    timelineLabels.push(shortBR(dateBR));

    const matches = byIso.get(iso);
    if (matches && matches.length > 0) {
      const primary = matches[matches.length - 1];
      const pMeta = getPeriodMeta(primary.period, isLight);
      timelineValues.push(primary.w);
      timelineMeta.push(matches);
      pointColors.push(pMeta.color);
      pointRadii.push(4);
      pointHoverRadii.push(6);
    } else {
      timelineValues.push(null);
      timelineMeta.push(null);
      pointColors.push("transparent");
      pointRadii.push(0);
      pointHoverRadii.push(0);
    }
  }

  let stepDays = 2;
  if (selectedWindowDays === 30) stepDays = 2;
  else if (selectedWindowDays === 60) stepDays = 4;
  else if (selectedWindowDays === 90) stepDays = 5;
  else if (selectedWindowDays === 180) stepDays = 10;
  else stepDays = 15;

  // Escala vertical suavizada: 65.0 a 75.0 kg (ou 65.0 a 76.0 kg quando inclui 75.40 kg)
  let yMin = 65;
  let yMax = 75;
  if (windowData.length > 0) {
    const wVals = windowData.map(x => x.w);
    const minW = Math.min(...wVals);
    const maxW = Math.max(...wVals);
    if (minW >= 65 && maxW <= 75) {
      yMin = 65;
      yMax = 75;
    } else if (minW >= 65 && maxW <= 76) {
      yMin = 65;
      yMax = 76;
    } else {
      yMin = Math.min(65, Math.floor(minW - 1));
      yMax = Math.max(75, Math.ceil(maxW + 1));
    }
  }

  if (fullWeightChartInstance) fullWeightChartInstance.destroy();
  fullWeightChartInstance = new Chart(ctxFull, {
    type: "line",
    data: {
      labels: timelineLabels,
      datasets: [
        {
          label: "Peso (kg)",
          data: timelineValues,
          spanGaps: true,
          borderColor: lineNeutral,
          borderWidth: 2,
          tension: 0.15,
          pointBackgroundColor: pointColors,
          pointBorderColor: pointBorder,
          pointBorderWidth: 1.2,
          pointRadius: pointRadii,
          pointHoverRadius: pointHoverRadii
        }
      ]
    },
    options: {
      responsive: true,
      animation: { duration: 200 },
      plugins: {
        legend: { display: false },
        tooltip: {
          filter: (item) => item.raw !== null,
          callbacks: {
            title: (items) => {
              if (!items.length) return "";
              const metas = timelineMeta[items[0].dataIndex];
              return metas && metas.length ? `Data: ${metas[0].date}` : "";
            },
            label: (ctx) => {
              const metas = timelineMeta[ctx.dataIndex];
              if (!metas || !metas.length) return "";
              return metas.map(m => {
                const pMeta = getPeriodMeta(m.period, isLight);
                const extra = m.waist ? ` • Cint: ${m.waist}cm` : "";
                return ` ${m.w.toFixed(2)} kg (${pMeta.label})${extra}`;
              });
            }
          }
        }
      },
      scales: {
        x: {
          grid: {
            color: (ctx) => (ctx.index % stepDays === 0 || ctx.index === timelineLabels.length - 1 ? gridColor : "transparent")
          },
          ticks: {
            color: textColor,
            font: { size: 9 },
            autoSkip: false,
            maxRotation: 45,
            minRotation: 45,
            callback: function (val, index) {
              if (index % stepDays === 0 || index === timelineLabels.length - 1) {
                return timelineLabels[index] || "";
              }
              return "";
            }
          }
        },
        y: {
          min: yMin,
          max: yMax,
          grid: { color: gridColor },
          ticks: {
            color: textColor,
            font: { size: 10 },
            stepSize: 1,
            callback: (val) => Number(val).toFixed(1)
          }
        }
      }
    }
  });

  if (typeof renderListCallback === "function") {
    renderListCallback(windowData, isLight);
  }
}
