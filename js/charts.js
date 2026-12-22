// ============================================================================
// NutriTrack Pro — Gráficos Chart.js e Cálculos de Análise Corporal (charts.js)
// ============================================================================

let dailyKcalChartInstance = null;
let fullWeightChartInstance = null;

function getPeriodMeta(period, isLight, translucent = false) {
  if (period === "manha") {
    return {
      label: "Manhã",
      color: translucent
        ? (isLight ? "rgba(5, 150, 105, 0.50)" : "rgba(16, 185, 129, 0.52)")
        : (isLight ? "#059669" : "#10B981")
    };
  }
  if (period === "tarde") {
    return {
      label: "Tarde",
      color: translucent
        ? (isLight ? "rgba(217, 119, 6, 0.50)" : "rgba(245, 158, 11, 0.52)")
        : (isLight ? "#D97706" : "#F59E0B")
    };
  }
  return {
    label: "Noite",
    color: translucent
      ? (isLight ? "rgba(124, 58, 237, 0.48)" : "rgba(139, 92, 246, 0.52)")
      : (isLight ? "#7C3AED" : "#8B5CF6")
  };
}

// Constrói série diária contínua com interpolação linear nos dias sem pesagem + EMA (alpha = 0.12)
function buildDailyWeightTrendSeries(sortedWeights, alpha = 0.12) {
  const result = { days: [], byIso: new Map() };
  if (!sortedWeights || sortedWeights.length === 0) return result;

  const obsByIso = new Map();
  sortedWeights.forEach(item => {
    if (!obsByIso.has(item.iso)) obsByIso.set(item.iso, []);
    obsByIso.get(item.iso).push(item);
  });

  const firstBR = sortedWeights[0].date;
  const lastBR = sortedWeights[sortedWeights.length - 1].date;
  const firstTs = brToTimestamp(firstBR);
  const lastTs = brToTimestamp(lastBR);
  const DAY_MS = 86400000;
  const totalDays = Math.max(1, Math.round((lastTs - firstTs) / DAY_MS) + 1);

  const days = [];
  const obsIndices = [];

  for (let i = 0; i < totalDays; i++) {
    const dateBR = addDaysBR(firstBR, i);
    const iso = brToIso(dateBR);
    const ts = brToTimestamp(dateBR);
    const matches = obsByIso.get(iso) || null;
    const raw = matches && matches.length ? matches[matches.length - 1].w : null;
    if (raw !== null) obsIndices.push(i);
    days.push({ dateBR, iso, ts, raw, matches, interp: raw, ema: raw });
  }

  // Interpolação linear nos dias sem pesagem
  for (let k = 0; k < obsIndices.length - 1; k++) {
    const i0 = obsIndices[k];
    const i1 = obsIndices[k + 1];
    const w0 = days[i0].raw;
    const w1 = days[i1].raw;
    const span = i1 - i0;
    for (let j = i0 + 1; j < i1; j++) {
      days[j].interp = w0 + ((w1 - w0) * (j - i0)) / span;
    }
  }

  // EMA (alpha = 0.12) sobre a série diária interpolada
  let ema = days[0].interp;
  for (let i = 0; i < days.length; i++) {
    const val = days[i].interp;
    if (i === 0) ema = val;
    else ema = alpha * val + (1 - alpha) * ema;
    days[i].ema = Math.round(ema * 100) / 100;
    result.byIso.set(days[i].iso, days[i]);
  }

  result.days = days;
  return result;
}

// Calcula SMA 5d e Trend Weight EMA (alpha = 0.12 com interpolação linear)
function computeWeightTrends(sortedWeights) {
  if (!sortedWeights || sortedWeights.length === 0) {
    return { lastW: 70.2, sma5: 70.2, ema: 70.2, series: { days: [], byIso: new Map() } };
  }
  const series = buildDailyWeightTrendSeries(sortedWeights, 0.12);
  const tail5 = sortedWeights.slice(-5);
  const sma5 = tail5.reduce((acc, x) => acc + x.w, 0) / tail5.length;
  const lastW = sortedWeights[sortedWeights.length - 1].w;
  const lastEma = series.days.length ? series.days[series.days.length - 1].ema : lastW;
  return {
    lastW: Math.round(lastW * 100) / 100,
    sma5: Math.round(sma5 * 100) / 100,
    ema: Math.round(lastEma * 100) / 100,
    series: series
  };
}

// Calcula Taxa Semanal Real (kg/sem e %/sem) e TDEE Adaptativo local (janela 14–28d com EMA suavizada)
function computeAdaptiveMetabolism(sortedWeights, trendSeries) {
  const DAY_MS = 86400000;
  const days = (trendSeries && trendSeries.days) || [];
  let weeklyRateKg = null;
  let weeklyRatePct = null;
  let rateSpanDays = 0;

  if (days.length >= 2) {
    const span = Math.min(14, days.length - 1);
    const endDay = days[days.length - 1];
    const startDay = days[days.length - 1 - span];
    if (span >= 3 && startDay.ema > 0) {
      weeklyRateKg = ((endDay.ema - startDay.ema) / span) * 7;
      weeklyRatePct = (weeklyRateKg / startDay.ema) * 100;
      rateSpanDays = span;
    }
  }

  // Coleta dias com ingestão calórica válida (>= 400 kcal)
  const loggedEntries = [];
  Object.keys(STATE.logsByDate || {}).forEach(dateBR => {
    const tot = computeDayTotals(dateBR);
    if (tot.count > 0 && tot.kcal >= 400) {
      loggedEntries.push({ dateBR, iso: brToIso(dateBR), ts: brToTimestamp(dateBR), kcal: tot.kcal });
    }
  });
  loggedEntries.sort((a, b) => a.ts - b.ts);

  if (loggedEntries.length === 0) {
    return { ready: false, validDays: 0, requiredDays: 14, weeklyRateKg, weeklyRatePct, rateSpanDays };
  }

  const endLog = loggedEntries[loggedEntries.length - 1];
  const windowStartTs = endLog.ts - 27 * DAY_MS; // Janela de até 28 dias
  const windowLogs = loggedEntries.filter(x => x.ts >= windowStartTs && x.ts <= endLog.ts);
  const validDays = windowLogs.length;

  const findNearestTrend = (targetTs, maxGapDays = 4) => {
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < days.length; i++) {
      const dist = Math.abs(days[i].ts - targetTs) / DAY_MS;
      if (dist <= maxGapDays && dist < bestDist) {
        bestDist = dist;
        best = days[i];
      }
    }
    return best;
  };

  if (validDays < 14 || days.length < 2) {
    return { ready: false, validDays, requiredDays: 14, weeklyRateKg, weeklyRatePct, rateSpanDays };
  }

  const firstWinLog = windowLogs[0];
  const tStart = findNearestTrend(firstWinLog.ts, 4);
  const tEnd = findNearestTrend(endLog.ts, 4);
  const spanDays = tStart && tEnd ? Math.round((tEnd.ts - tStart.ts) / DAY_MS) : 0;

  if (!tStart || !tEnd || spanDays < 10) {
    return {
      ready: false,
      validDays: Math.min(validDays, 13),
      requiredDays: 14,
      needWeights: true,
      weeklyRateKg,
      weeklyRatePct,
      rateSpanDays
    };
  }

  const clampTdee = (v) => Math.max(1200, Math.min(4500, v));

  // Calcula estimativas móveis de 14 dias dentro da janela 14–28d e suaviza com EMA (alpha = 0.25)
  const rollingEstimates = [];
  for (let i = 13; i < windowLogs.length; i++) {
    const subEnd = windowLogs[i];
    const subStartTs = subEnd.ts - 13 * DAY_MS;
    const subLogs = windowLogs.filter(x => x.ts >= subStartTs && x.ts <= subEnd.ts);
    if (subLogs.length < 10) continue;
    const ts0 = findNearestTrend(subLogs[0].ts, 4);
    const ts1 = findNearestTrend(subEnd.ts, 4);
    if (!ts0 || !ts1) continue;
    const subSpan = Math.round((ts1.ts - ts0.ts) / DAY_MS);
    if (subSpan < 10) continue;
    const subAvgKcal = subLogs.reduce((a, b) => a + b.kcal, 0) / subLogs.length;
    const subTdee = clampTdee(subAvgKcal - ((ts1.ema - ts0.ema) * 7700) / subSpan);
    rollingEstimates.push(subTdee);
  }

  const avgIntake = windowLogs.reduce((a, b) => a + b.kcal, 0) / windowLogs.length;
  let tdeeFinal = clampTdee(avgIntake - ((tEnd.ema - tStart.ema) * 7700) / spanDays);

  if (rollingEstimates.length > 0) {
    let emaTdee = rollingEstimates[0];
    for (let i = 1; i < rollingEstimates.length; i++) {
      emaTdee = 0.25 * rollingEstimates[i] + 0.75 * emaTdee;
    }
    tdeeFinal = emaTdee;
  }

  return {
    ready: true,
    tdee: Math.round(tdeeFinal),
    avgIntake: Math.round(avgIntake),
    validDays,
    spanDays,
    weeklyRateKg,
    weeklyRatePct,
    rateSpanDays
  };
}

// Card compacto de Correlações na aba Peso (quando >= 14 dias com wellnessByDate + logs)
function renderCorrelationsCard() {
  const card = document.getElementById("correlations-card");
  const listEl = document.getElementById("correlations-list");
  const baseLbl = document.getElementById("correlations-base-lbl");
  if (!card || !listEl) return;

  const wellnessMap = STATE.wellnessByDate || {};
  const paired = [];
  Object.keys(wellnessMap).forEach(dateBR => {
    const w = wellnessMap[dateBR];
    if (!w || typeof w !== "object") return;
    const hasWellness = Boolean(
      w.workoutType || (w.waterMl && w.waterMl > 0) || w.sleepH || w.energy || w.hunger
    );
    if (!hasWellness) return;
    const tot = computeDayTotals(dateBR);
    if (tot.count > 0 && tot.kcal > 0) {
      paired.push({ dateBR, w, tot });
    }
  });

  if (paired.length < 14) {
    card.style.display = "none";
    return;
  }

  const avg = (arr, fn) => (arr.length ? arr.reduce((s, x) => s + fn(x), 0) / arr.length : 0);
  const insights = [];

  // 1. Sono < 6.5h vs >= 6.5h × kcal média
  const lowSleep = paired.filter(d => d.w.sleepH !== null && d.w.sleepH !== undefined && d.w.sleepH < 6.5);
  const goodSleep = paired.filter(d => d.w.sleepH !== null && d.w.sleepH !== undefined && d.w.sleepH >= 6.5);
  if (lowSleep.length >= 2 && goodSleep.length >= 2) {
    const kLow = Math.round(avg(lowSleep, x => x.tot.kcal));
    const kGood = Math.round(avg(goodSleep, x => x.tot.kcal));
    const diff = kLow - kGood;
    const sign = diff > 0 ? "+" : "";
    insights.push({
      title: "Sono < 6.5h vs ≥ 6.5h × Kcal",
      sub: `<6.5h: ${kLow} kcal (n=${lowSleep.length}) · ≥6.5h: ${kGood} kcal (n=${goodSleep.length})`,
      delta: `${sign}${diff} kcal`,
      color: diff > 80 ? "var(--c-color)" : "var(--p-color)"
    });
  }

  // 2. Dias de treino vs descanso × kcal / proteína média
  const trainDays = paired.filter(d => ["musculacao", "corrida", "ambos"].includes(d.w.workoutType));
  const restDays = paired.filter(d => d.w.workoutType === "descanso");
  if (trainDays.length >= 2 && restDays.length >= 2) {
    const kTrain = Math.round(avg(trainDays, x => x.tot.kcal));
    const kRest = Math.round(avg(restDays, x => x.tot.kcal));
    const pTrain = Math.round(avg(trainDays, x => x.tot.p));
    const pRest = Math.round(avg(restDays, x => x.tot.p));
    const diff = kTrain - kRest;
    const sign = diff > 0 ? "+" : "";
    insights.push({
      title: "Treino vs Descanso × Consumo",
      sub: `Treino: ${kTrain} kcal / ${pTrain}g P · Descanso: ${kRest} kcal / ${pRest}g P`,
      delta: `${sign}${diff} kcal`,
      color: "var(--trend-color)"
    });
  }

  // 3. Fome alta (>=4) vs baixa (<=2) × kcal média
  const highHunger = paired.filter(d => d.w.hunger !== null && d.w.hunger >= 4);
  const lowHunger = paired.filter(d => d.w.hunger !== null && d.w.hunger <= 2);
  if (highHunger.length >= 2 && lowHunger.length >= 2) {
    const kHigh = Math.round(avg(highHunger, x => x.tot.kcal));
    const kLow = Math.round(avg(lowHunger, x => x.tot.kcal));
    const diff = kHigh - kLow;
    const sign = diff > 0 ? "+" : "";
    insights.push({
      title: "Fome alta (4–5) vs baixa (1–2) × Kcal",
      sub: `Alta: ${kHigh} kcal (n=${highHunger.length}) · Baixa: ${kLow} kcal (n=${lowHunger.length})`,
      delta: `${sign}${diff} kcal`,
      color: diff > 80 ? "var(--c-color)" : "var(--p-color)"
    });
  }

  // 4. Fallback: Água >= 2L vs < 2L × kcal média (caso falte algum grupo acima)
  if (insights.length < 3) {
    const highWater = paired.filter(d => (d.w.waterMl || 0) >= 2000);
    const lowWater = paired.filter(d => (d.w.waterMl || 0) > 0 && (d.w.waterMl || 0) < 2000);
    if (highWater.length >= 2 && lowWater.length >= 2) {
      const kHi = Math.round(avg(highWater, x => x.tot.kcal));
      const kLo = Math.round(avg(lowWater, x => x.tot.kcal));
      const diff = kHi - kLo;
      const sign = diff > 0 ? "+" : "";
      insights.push({
        title: "Água ≥ 2L vs < 2L × Kcal",
        sub: `≥2L: ${kHi} kcal (n=${highWater.length}) · <2L: ${kLo} kcal (n=${lowWater.length})`,
        delta: `${sign}${diff} kcal`,
        color: "var(--water-color)"
      });
    }
  }

  if (insights.length === 0) {
    card.style.display = "none";
    return;
  }

  card.style.display = "block";
  if (baseLbl) baseLbl.innerText = `${paired.length} dias pareados`;
  listEl.innerHTML = insights.slice(0, 3).map(ins => `
    <div class="corr-row">
      <div style="min-width:0;">
        <div class="corr-title">${ins.title}</div>
        <div class="corr-sub mono">${ins.sub}</div>
      </div>
      <div class="corr-delta mono" style="color:${ins.color};">${ins.delta}</div>
    </div>
  `).join("");
}

// Renderiza o Card de Análise Corporal (Trend EMA, Taxa Semanal, TDEE Adaptativo, BF%, MLG, Cintura/RCE)
function renderBodyAnalysisCard() {
  const bio = window.NT_DATA.biometrics;
  const sorted = [...STATE.weights].sort((a, b) => a.ts - b.ts);
  if (sorted.length === 0) return;

  const { lastW, sma5, ema, series } = computeWeightTrends(sorted);
  const meta = computeAdaptiveMetabolism(sorted, series);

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
  const elRate = document.getElementById("body-stat-rate");
  const elRateSub = document.getElementById("body-stat-rate-sub");
  const elTdee = document.getElementById("body-stat-tdee");
  const elTdeeSub = document.getElementById("body-stat-tdee-sub");
  const elTdeeBar = document.getElementById("tdee-prog-bar");
  const elTdeeFill = document.getElementById("tdee-prog-fill");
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

  if (elTrend) elTrend.innerText = `${ema.toFixed(2)} kg`;
  if (elTrendSub) elTrendSub.innerText = `EMA α=0.12 · SMA 5d ${sma5.toFixed(2)} kg`;

  if (elRate && elRateSub) {
    if (meta.weeklyRateKg !== null) {
      const sign = meta.weeklyRateKg > 0 ? "+" : "";
      elRate.innerText = `${sign}${meta.weeklyRateKg.toFixed(2)} kg/sem`;
      elRateSub.innerText = `${sign}${meta.weeklyRatePct.toFixed(2)}%/sem · EMA ${meta.rateSpanDays}d`;
    } else {
      elRate.innerText = "-- kg/sem";
      elRateSub.innerText = "Aguardando histórico";
    }
  }

  if (elTdee && elTdeeSub) {
    if (meta.ready) {
      elTdee.innerText = `${meta.tdee} kcal/d`;
      elTdeeSub.innerText = `Média ${meta.avgIntake} kcal · ${meta.validDays}d (${meta.spanDays}d)`;
      if (elTdeeBar) elTdeeBar.style.display = "none";
    } else {
      const count = Math.min(meta.validDays || 0, 14);
      elTdee.innerText = `${count}/14 dias`;
      elTdeeSub.innerText = meta.needWeights
        ? "Registre peso na janela atual"
        : "Coletando janela 14–28d";
      if (elTdeeBar && elTdeeFill) {
        elTdeeBar.style.display = "block";
        elTdeeFill.style.width = `${Math.round((count / 14) * 100)}%`;
      }
    }
  }

  if (elBf) elBf.innerText = `${bfPct.toFixed(1)}% BF`;
  if (elBfSub) elBfSub.innerText = `MLG ${leanMassKg.toFixed(1)} kg · Gord ${fatMassKg.toFixed(1)} kg`;

  if (elRce) elRce.innerText = `${rce.toFixed(3)}`;
  if (elRceSub) {
    const statusRce = rce <= bio.targetRce ? "Meta batida" : `Alvo ≤ ${bio.targetRce.toFixed(3)} (${bio.targetWaistCm} cm)`;
    elRceSub.innerText = `${waistCm.toFixed(1)} cm · ${statusRce}`;
  }

  if (elRem) elRem.innerText = kgRemaining > 0 ? `-${kgRemaining.toFixed(2)} kg` : "Meta atingida";
  if (elRemSub) elRemSub.innerText = `Para ${bio.targetBfPct.toFixed(0)}% BF (${bio.targetWeightKg.toFixed(2)} kg)`;

  renderCorrelationsCard();
}

// Gráfico de Barras: Consumo Diário (Últimos 14 dias até a data ativa) + Faixa-alvo ±5%
function renderDailyKcalChart(activeDateBR) {
  const canvasEl = document.getElementById("dailyKcalChart");
  if (!canvasEl || typeof Chart === "undefined") return;
  const ctx = canvasEl.getContext("2d");

  const isLight = document.body.classList.contains("light");
  const gridColor = isLight ? "#E4E4E7" : "#1F1F24";
  const textColor = isLight ? "#52525B" : "#A1A1AA";
  const barColor = isLight ? "#09090B" : "#FAFAFA";
  const activeBarColor = isLight ? "#059669" : "#10B981";
  const bandBg = isLight ? "rgba(5, 150, 105, 0.11)" : "rgba(16, 185, 129, 0.13)";

  const labels = [];
  const values = [];
  const targets = [];
  const targetLow = [];
  const targetHigh = [];
  const barColors = [];

  for (let i = 13; i >= 0; i--) {
    const dBR = addDaysBR(activeDateBR, -i);
    const totals = computeDayTotals(dBR);
    const tgt = getTargetForDate(dBR);
    labels.push(shortBR(dBR));
    values.push(Math.round(totals.kcal));
    targets.push(tgt.kcal);
    targetLow.push(Math.round(tgt.kcal * 0.95));
    targetHigh.push(Math.round(tgt.kcal * 1.05));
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
          label: "Faixa-alvo (min)",
          data: targetLow,
          borderWidth: 0,
          pointRadius: 0,
          pointHoverRadius: 0,
          fill: false,
          tension: 0.15,
          order: 4,
          _isBand: true
        },
        {
          type: "line",
          label: "Faixa-alvo (±5%)",
          data: targetHigh,
          borderWidth: 0,
          pointRadius: 0,
          pointHoverRadius: 0,
          backgroundColor: bandBg,
          fill: "-1",
          tension: 0.15,
          order: 3,
          _isBand: true
        },
        {
          type: "line",
          label: "Meta (kcal)",
          data: targets,
          borderColor: isLight ? "#059669" : "#10B981",
          borderWidth: 1.5,
          borderDash: [4, 4],
          pointRadius: 0,
          fill: false,
          tension: 0.15,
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
          filter: (item) => !item.dataset._isBand,
          callbacks: {
            label: (c) => {
              if (c.dataset.label === "Meta (kcal)") {
                const lo = targetLow[c.dataIndex];
                const hi = targetHigh[c.dataIndex];
                return ` Meta: ${c.parsed.y} kcal (faixa ${lo}–${hi})`;
              }
              return ` ${c.dataset.label}: ${c.parsed.y} kcal`;
            }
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

// Gráfico de Evolução de Peso (Aba Peso — Trend Weight EMA sólida sobre pontos brutos translúcidos)
function renderFullWeightChart(selectedWindowDays, renderListCallback) {
  renderBodyAnalysisCard();

  const canvasEl = document.getElementById("fullWeightChart");
  if (!canvasEl || typeof Chart === "undefined") return;
  const ctxFull = canvasEl.getContext("2d");

  const isLight = document.body.classList.contains("light");
  const gridColor = isLight ? "#E4E4E7" : "#1F1F24";
  const textColor = isLight ? "#52525B" : "#A1A1AA";
  const trendColor = isLight ? "#7C3AED" : "#A78BFA";
  const pointBorder = isLight ? "rgba(255,255,255,0.75)" : "rgba(9,9,11,0.75)";

  if (!STATE.weights || STATE.weights.length === 0) return;

  const sorted = [...STATE.weights].sort((a, b) => a.ts - b.ts);
  const trendSeries = buildDailyWeightTrendSeries(sorted, 0.12);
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
  const timelineDatesBR = [];
  const timelineValues = [];
  const timelineTrend = [];
  const timelineMeta = [];
  const pointColors = [];
  const pointRadii = [];
  const pointHoverRadii = [];

  const startBR = timestampToBR(startTs);
  const totalDays = Math.max(1, Math.round((endTs - startTs) / DAY_MS) + 1);
  for (let i = 0; i < totalDays; i++) {
    const dateBR = addDaysBR(startBR, i);
    const iso = brToIso(dateBR);
    timelineLabels.push(shortBR(dateBR));
    timelineDatesBR.push(dateBR);

    const trendPt = trendSeries.byIso.get(iso);
    timelineTrend.push(trendPt ? trendPt.ema : null);

    const matches = byIso.get(iso);
    if (matches && matches.length > 0) {
      const primary = matches[matches.length - 1];
      const pMeta = getPeriodMeta(primary.period, isLight, true);
      timelineValues.push(primary.w);
      timelineMeta.push(matches);
      pointColors.push(pMeta.color);
      pointRadii.push(3.8);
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
  const allPlotted = [
    ...windowData.map(x => x.w),
    ...timelineTrend.filter(v => v !== null)
  ];
  if (allPlotted.length > 0) {
    const minW = Math.min(...allPlotted);
    const maxW = Math.max(...allPlotted);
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
          label: "Tendência EMA (kg)",
          data: timelineTrend,
          spanGaps: true,
          borderColor: trendColor,
          borderWidth: 2.6,
          tension: 0.25,
          pointRadius: 0,
          pointHoverRadius: 4,
          pointHoverBackgroundColor: trendColor,
          order: 1
        },
        {
          label: "Peso bruto (kg)",
          data: timelineValues,
          showLine: false,
          pointBackgroundColor: pointColors,
          pointBorderColor: pointBorder,
          pointBorderWidth: 1,
          pointRadius: pointRadii,
          pointHoverRadius: pointHoverRadii,
          order: 2
        }
      ]
    },
    options: {
      responsive: true,
      interaction: { mode: "index", intersect: false },
      animation: { duration: 200 },
      plugins: {
        legend: { display: false },
        tooltip: {
          filter: (item) => item.raw !== null,
          callbacks: {
            title: (items) => {
              if (!items.length) return "";
              const idx = items[0].dataIndex;
              return `Data: ${timelineDatesBR[idx] || ""}`;
            },
            label: (ctx) => {
              if (ctx.datasetIndex === 0) {
                return ` Tendência (EMA): ${Number(ctx.parsed.y).toFixed(2)} kg`;
              }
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
