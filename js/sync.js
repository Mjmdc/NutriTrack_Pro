// ============================================================================
// NutriTrack Pro — Cliente de Sync Unidirecional (Celular -> PC / Excel)
// ============================================================================

let syncConnState = "idle"; // "idle" | "online" | "offline" | "locked" | "syncing" | "error"
let isPushingNow = false;
let lastHealthCheckTs = 0;

function registerServiceWorkerIfHttp() {
  if (!("serviceWorker" in navigator)) return;
  if (!location.protocol.startsWith("http")) return;

  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" })
    .then((reg) => {
      reg.update().catch(() => {});
    })
    .catch(() => {});

  let swUpdateShown = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!swUpdateShown) {
      swUpdateShown = true;
      if (typeof showToast === "function") {
        showToast("Nova versão pronta! Reabra o app quando quiser atualizar.");
      }
    }
  });
}

function getSyncBaseUrl() {
  if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
    return location.origin;
  }
  const saved = (STATE && STATE.serverUrl ? String(STATE.serverUrl).trim() : "").replace(/\/+$/, "");
  if (saved) return saved;
  if (location.protocol.startsWith("http")) {
    return location.origin;
  }
  return "";
}

function hasPendingSyncChanges() {
  if (!STATE) return false;
  return (Array.isArray(STATE.syncQueue) && STATE.syncQueue.length > 0) || Boolean(STATE.configDirty);
}

function formatSyncTimestamp(isoStr) {
  if (!isoStr) return "Nunca sincronizado";
  try {
    const dt = new Date(isoStr);
    if (isNaN(dt.getTime())) return isoStr;
    const dd = String(dt.getDate()).padStart(2, "0");
    const mm = String(dt.getMonth() + 1).padStart(2, "0");
    const hh = String(dt.getHours()).padStart(2, "0");
    const mi = String(dt.getMinutes()).padStart(2, "0");
    return `${dd}/${mm} às ${hh}:${mi}`;
  } catch (e) {
    return isoStr;
  }
}

function updateSyncUI() {
  const dotEl = document.getElementById("sync-dot");
  const titleEl = document.getElementById("sync-status-title");
  const subEl = document.getElementById("sync-status-sub");
  const urlInp = document.getElementById("inp-server-url");

  const pendingCount = (STATE && Array.isArray(STATE.syncQueue) ? STATE.syncQueue.length : 0) + (STATE && STATE.configDirty ? 1 : 0);
  const lastTxt = formatSyncTimestamp(STATE && STATE.lastSyncAt);

  if (dotEl) {
    dotEl.className = "sync-dot";
    if (syncConnState === "online") {
      dotEl.classList.add(pendingCount > 0 ? "pending" : "online");
    } else if (syncConnState === "locked") {
      dotEl.classList.add("locked");
    } else if (syncConnState === "syncing") {
      dotEl.classList.add("pending");
    } else if (pendingCount > 0) {
      dotEl.classList.add("pending");
    }
  }

  if (titleEl) {
    const labels = {
      idle: "Modo local (celular)",
      online: "PC conectado na rede",
      offline: "Offline (salvo no celular)",
      locked: "Excel aberto no PC",
      syncing: "Atualizando Excel...",
      error: "Erro na última tentativa"
    };
    titleEl.innerText = labels[syncConnState] || labels.idle;
  }

  if (subEl) {
    const pendTxt = pendingCount > 0 ? `${pendingCount} alteração(ões) pendente(s)` : "Tudo sincronizado";
    let reminder = "";
    if (STATE && STATE.lastSyncAt) {
      const daysSince = Math.floor((Date.now() - new Date(STATE.lastSyncAt).getTime()) / 86400000);
      if (daysSince >= 7 && pendingCount > 0) {
        reminder = ` · Backup há ${daysSince}d`;
      }
    } else if (pendingCount > 0) {
      reminder = " · Recomendado fazer backup";
    }
    subEl.innerText = `Último envio: ${lastTxt} · ${pendTxt}${reminder}`;
  }

  if (urlInp && document.activeElement !== urlInp) {
    urlInp.value = (STATE && STATE.serverUrl) || (location.protocol.startsWith("http") ? location.origin : "");
  }
}

async function checkServerHealth() {
  const base = getSyncBaseUrl();
  if (!base) {
    syncConnState = "idle";
    updateSyncUI();
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${base}/api/health`, {
      cache: "no-store",
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) {
      syncConnState = "error";
      updateSyncUI();
      return null;
    }
    const data = await res.json();
    syncConnState = data.locked ? "locked" : "online";
    lastHealthCheckTs = Date.now();
    updateSyncUI();
    return data;
  } catch (e) {
    clearTimeout(timer);
    syncConnState = "offline";
    updateSyncUI();
    return null;
  }
}

async function pushStateToPC(isManual = false, force = false) {
  if (isPushingNow) return false;
  const base = getSyncBaseUrl();
  if (!base) {
    if (isManual) showToast("Informe o endereço do PC (ex: http://192.168.1.10:8010)");
    return false;
  }

  isPushingNow = true;
  syncConnState = "syncing";
  updateSyncUI();

  const isDesktop = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(`${base}/api/push`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      signal: controller.signal,
      body: JSON.stringify({
        device: isDesktop ? "pc" : "s22",
        exportedAt: new Date().toISOString(),
        force: Boolean(force),
        state: STATE
      })
    });
    clearTimeout(timer);

    if (res.status === 423) {
      syncConnState = "locked";
      updateSyncUI();
      if (isManual) showToast("Feche o Excel no PC para sincronizar");
      return false;
    }

    if (res.status === 409) {
      syncConnState = "error";
      updateSyncUI();
      let detail = "O celular tem menos registros que o último backup no PC.";
      try {
        const conflict = await res.json();
        if (conflict && conflict.previous && conflict.incoming) {
          detail = `PC: ${conflict.previous.logs} logs / ${conflict.previous.weights} pesagens\nCelular: ${conflict.incoming.logs} logs / ${conflict.incoming.weights} pesagens`;
        }
      } catch (e) {}
      if (isManual && window.confirm(`Atenção: possível perda de histórico!\n${detail}\n\nDeseja substituir mesmo assim?`)) {
        isPushingNow = false;
        return await pushStateToPC(true, true);
      }
      if (isManual) showToast("Envio cancelado para proteger o histórico no PC");
      return false;
    }

    if (!res.ok) {
      syncConnState = "error";
      updateSyncUI();
      if (isManual) showToast("Erro ao atualizar Excel no PC");
      return false;
    }

    const data = await res.json();
    STATE.syncQueue = [];
    STATE.configDirty = false;
    STATE.lastSyncAt = data.syncedAt || new Date().toISOString();
    STATE.lastExcelMtime = data.excelMtime || null;
    saveState();

    syncConnState = "online";
    updateSyncUI();
    if (isManual) {
      const logs = data.stats ? data.stats.logs : 0;
      showToast(`Excel atualizado no PC (${logs} registros)`);
    }
    return true;
  } catch (e) {
    clearTimeout(timer);
    syncConnState = "offline";
    updateSyncUI();
    if (isManual) showToast("PC fora do alcance — dados salvos no celular");
    return false;
  } finally {
    isPushingNow = false;
  }
}

async function restoreFromPCSnapshot() {
  const base = getSyncBaseUrl();
  if (!base) {
    showToast("Conecte ao servidor do PC primeiro");
    return;
  }

  try {
    const res = await fetch(`${base}/api/snapshot`, { cache: "no-store" });
    if (res.status === 404) {
      showToast("Nenhum backup encontrado no PC ainda");
      return;
    }
    if (!res.ok) {
      showToast("Não foi possível ler o backup do PC");
      return;
    }
    const data = await res.json();
    const incoming = data && data.state ? data.state : data;
    if (!incoming || typeof incoming !== "object") {
      showToast("Snapshot inválido no PC");
      return;
    }

    const ok = window.confirm("Substituir os dados atuais do celular pelo último backup salvo no PC?");
    if (!ok) return;

    STATE = {
      ...STATE,
      ...incoming,
      version: "5.0"
    };
    saveState();
    loadState();
    applySavedTheme();
    renderAll();
    updateSyncUI();
    closeDataModal();
    showToast("Backup do PC restaurado");
  } catch (e) {
    showToast("PC fora do alcance");
  }
}

async function saveServerUrl() {
  const inp = document.getElementById("inp-server-url");
  if (!inp) return;
  let val = inp.value.trim().replace(/\/+$/, "");
  if (val && !/^https?:\/\//i.test(val)) {
    val = "http://" + val;
  }
  STATE.serverUrl = val;
  saveState();
  const h = await checkServerHealth();
  if (h && h.status === "ok") {
    showToast("Conectado ao servidor do PC");
  } else if (!val) {
    showToast("Endereço do PC limpo");
  } else {
    showToast("Endereço salvo (PC offline no momento)");
  }
}

// Modo mobile-first / sync sazonal: apenas checa se o PC está online sem enviar automaticamente
async function tryCheckHealthIfNeeded() {
  if (!getSyncBaseUrl()) return;
  if (Date.now() - lastHealthCheckTs < 15000) return;
  await checkServerHealth();
}

function initSyncClient() {
  registerServiceWorkerIfHttp();
  if (typeof requestPersistentStorage === "function") {
    requestPersistentStorage();
  }
  updateSyncUI();
  setTimeout(() => {
    tryCheckHealthIfNeeded();
  }, 1200);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) updateSyncUI();
  });
  window.addEventListener("online", () => {
    tryCheckHealthIfNeeded();
  });
}
