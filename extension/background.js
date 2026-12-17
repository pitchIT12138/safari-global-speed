/* Background service worker: global/pinned state, URL rules, and Safari badge sync. */

const api = typeof browser !== "undefined" ? browser : chrome;

const MIN_SPEED = 0.07;
const MAX_SPEED = 16.0;
const DEFAULT_PRESETS = [0.25, 0.5, 0.75, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0];
const DEFAULT_FX = {
  enabled: false,
  brightness: 100,
  contrast: 100,
  saturate: 100,
  grayscale: 0,
  invert: 0,
  hue: 0,
  blur: 0,
  rotate: 0,
  flipX: false,
  flipY: false,
  scale: 100,
};
const DEFAULT_AUDIO = {
  volume: 100,
  preservesPitch: true,
  mono: false,
  pan: 0,
  bass: 0,
  mid: 0,
  treble: 0,
};
const DEFAULT_STATE = {
  enabled: true,
  speed: 1.0,
  lastSpeed: 1.5,
  step: 0.1,
  seekStep: 5,
  shortcutsEnabled: true,
  showHud: true,
  theme: "system",
  presets: DEFAULT_PRESETS,
  fx: DEFAULT_FX,
  audio: DEFAULT_AUDIO,
  urlRules: [],
};

const STORAGE_KEY = "gs_global_state_v1";
const PINNED_KEY = "gs_pinned_tabs_v1";

function clampSpeed(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1.0;
  return Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, n)) * 100) / 100;
}

function formatSpeed(s) {
  const c = clampSpeed(s);
  if (Number.isInteger(c)) return c.toFixed(1);
  const f = c.toFixed(2);
  return f.endsWith("0") ? f.slice(0, -1) : f;
}

function normalizeState(raw) {
  const src = raw || {};
  return {
    enabled: src.enabled !== undefined ? Boolean(src.enabled) : true,
    speed: clampSpeed(src.speed !== undefined ? src.speed : 1.0),
    lastSpeed: clampSpeed(src.lastSpeed !== undefined ? src.lastSpeed : 1.5),
    step: Math.max(0.01, Math.min(2.0, Number(src.step) || 0.1)),
    seekStep: Math.max(1, Math.min(120, Number(src.seekStep) || 5)),
    shortcutsEnabled: src.shortcutsEnabled !== undefined ? Boolean(src.shortcutsEnabled) : true,
    showHud: src.showHud !== undefined ? Boolean(src.showHud) : true,
    theme: ["system", "light", "dark"].includes(src.theme) ? src.theme : "system",
    presets: Array.isArray(src.presets) && src.presets.length ? src.presets.map(clampSpeed) : DEFAULT_PRESETS.slice(),
    fx: Object.assign({}, DEFAULT_FX, src.fx || {}),
    audio: Object.assign({}, DEFAULT_AUDIO, src.audio || {}),
    urlRules: Array.isArray(src.urlRules) ? src.urlRules : [],
  };
}

function matchUrlRule(url, rules) {
  if (!url || !Array.isArray(rules)) return null;
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  for (const r of rules) {
    if (!r || r.enabled === false) continue;
    const p = String(r.pattern || "").trim().toLowerCase();
    if (!p) continue;
    if (host === p || host.endsWith("." + p) || url.toLowerCase().includes(p)) return r;
  }
  return null;
}

async function loadAll() {
  const data = await api.storage.local.get([STORAGE_KEY, PINNED_KEY]);
  return {
    globalState: normalizeState(data[STORAGE_KEY]),
    pinnedTabs: data[PINNED_KEY] || {},
  };
}

async function saveGlobal(state) {
  await api.storage.local.set({ [STORAGE_KEY]: normalizeState(state) });
}

async function savePinned(pinnedTabs) {
  await api.storage.local.set({ [PINNED_KEY]: pinnedTabs });
}

function effectiveStateForTab(globalState, pinnedTabs, tabId, tabUrl) {
  const key = String(tabId);
  if (tabId != null && pinnedTabs[key]) {
    const pinned = pinnedTabs[key];
    return {
      ...globalState,
      enabled: pinned.enabled !== undefined ? pinned.enabled : globalState.enabled,
      speed: clampSpeed(pinned.speed),
      lastSpeed: clampSpeed(pinned.lastSpeed || globalState.lastSpeed),
      fx: Object.assign({}, DEFAULT_FX, pinned.fx || globalState.fx),
      audio: Object.assign({}, DEFAULT_AUDIO, pinned.audio || globalState.audio),
      pinned: true,
      matchedRule: null,
    };
  }
  const rule = matchUrlRule(tabUrl, globalState.urlRules);
  if (rule) {
    return {
      ...globalState,
      speed: clampSpeed(rule.speed),
      pinned: false,
      matchedRule: rule.pattern,
    };
  }
  return { ...globalState, pinned: false, matchedRule: null };
}

async function updateBadgeForTab(tabId, eff) {
  if (tabId == null || !api.action || !api.action.setBadgeText) return;
  const text = !eff.enabled ? "OFF" : Math.abs(eff.speed - 1.0) < 0.001 ? "" : formatSpeed(eff.speed);
  try {
    await api.action.setBadgeText({ tabId, text });
    if (api.action.setBadgeBackgroundColor) {
      const color = !eff.enabled ? "#8e8e93" : eff.pinned ? "#ff9500" : "#0071e3";
      await api.action.setBadgeBackgroundColor({ tabId, color });
    }
  } catch {
    // Tab may have closed
  }
}

async function pushToTab(tabId, eff) {
  await updateBadgeForTab(tabId, eff);
  try {
    await api.tabs.sendMessage(tabId, { type: "GS_APPLY_STATE", state: eff });
  } catch {
    // Pages like safari-extension:// or about:blank have no content script
  }
}

async function broadcastGlobal(globalState, pinnedTabs) {
  const tabs = await api.tabs.query({});
  await Promise.all(
    tabs.map(async (tab) => {
      if (tab.id == null) return;
      const eff = effectiveStateForTab(globalState, pinnedTabs, tab.id, tab.url);
      await pushToTab(tab.id, eff);
    })
  );
}

api.tabs.onRemoved.addListener(async (tabId) => {
  const { pinnedTabs } = await loadAll();
  const key = String(tabId);
  if (pinnedTabs[key]) {
    delete pinnedTabs[key];
    await savePinned(pinnedTabs);
  }
});

api.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" || changeInfo.url) {
    const { globalState, pinnedTabs } = await loadAll();
    const eff = effectiveStateForTab(globalState, pinnedTabs, tabId, tab?.url || changeInfo.url);
    await updateBadgeForTab(tabId, eff);
  }
});

api.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || !msg.type) return undefined;

  return (async () => {
    const { globalState, pinnedTabs } = await loadAll();
    const tabId = msg.tabId ?? sender?.tab?.id;
    let tabUrl = msg.tabUrl ?? sender?.tab?.url ?? "";
    if (!tabUrl && tabId != null) {
      try {
        const t = await api.tabs.get(tabId);
        tabUrl = t?.url || "";
      } catch {
        tabUrl = "";
      }
    }

    if (msg.type === "GS_GET_STATE") {
      const eff = effectiveStateForTab(globalState, pinnedTabs, tabId, tabUrl);
      await updateBadgeForTab(tabId, eff);
      return { ok: true, state: eff, globalState };
    }

    if (msg.type === "GS_SET_STATE") {
      const patch = msg.patch || {};
      const key = String(tabId);
      const isPinned = tabId != null && Boolean(pinnedTabs[key]);

      if (msg.scope === "tab" || (msg.scope !== "global" && isPinned)) {
        const cur = pinnedTabs[key] || {
          enabled: globalState.enabled,
          speed: globalState.speed,
          lastSpeed: globalState.lastSpeed,
          fx: { ...globalState.fx },
          audio: { ...globalState.audio },
        };
        if (patch.speed !== undefined) {
          const next = clampSpeed(patch.speed);
          if (Math.abs(cur.speed - 1.0) > 0.001 && Math.abs(next - 1.0) < 0.001) {
            cur.lastSpeed = cur.speed;
          } else if (Math.abs(next - 1.0) > 0.001) {
            cur.lastSpeed = next;
          }
          cur.speed = next;
        }
        if (patch.enabled !== undefined) cur.enabled = Boolean(patch.enabled);
        if (patch.fx) cur.fx = Object.assign({}, DEFAULT_FX, cur.fx, patch.fx);
        if (patch.audio) cur.audio = Object.assign({}, DEFAULT_AUDIO, cur.audio, patch.audio);
        pinnedTabs[key] = cur;
        await savePinned(pinnedTabs);
        const eff = effectiveStateForTab(globalState, pinnedTabs, tabId, tabUrl);
        await pushToTab(tabId, eff);
        return { ok: true, state: eff };
      }

      // Global update
      const nextGlobal = normalizeState(globalState);
      if (patch.speed !== undefined) {
        const next = clampSpeed(patch.speed);
        if (Math.abs(nextGlobal.speed - 1.0) > 0.001 && Math.abs(next - 1.0) < 0.001) {
          nextGlobal.lastSpeed = nextGlobal.speed;
        } else if (Math.abs(next - 1.0) > 0.001) {
          nextGlobal.lastSpeed = next;
        }
        nextGlobal.speed = next;
      }
      if (patch.enabled !== undefined) nextGlobal.enabled = Boolean(patch.enabled);
      if (patch.step !== undefined) nextGlobal.step = Number(patch.step) || 0.1;
      if (patch.seekStep !== undefined) nextGlobal.seekStep = Number(patch.seekStep) || 5;
      if (patch.shortcutsEnabled !== undefined) nextGlobal.shortcutsEnabled = Boolean(patch.shortcutsEnabled);
      if (patch.showHud !== undefined) nextGlobal.showHud = Boolean(patch.showHud);
      if (patch.theme !== undefined) nextGlobal.theme = patch.theme;
      if (patch.presets !== undefined) nextGlobal.presets = patch.presets.map(clampSpeed);
      if (patch.urlRules !== undefined) nextGlobal.urlRules = patch.urlRules;
      if (patch.fx) nextGlobal.fx = Object.assign({}, DEFAULT_FX, nextGlobal.fx, patch.fx);
      if (patch.audio) nextGlobal.audio = Object.assign({}, DEFAULT_AUDIO, nextGlobal.audio, patch.audio);

      await saveGlobal(nextGlobal);
      await broadcastGlobal(nextGlobal, pinnedTabs);
      const eff = effectiveStateForTab(nextGlobal, pinnedTabs, tabId, tabUrl);
      return { ok: true, state: eff };
    }

    if (msg.type === "GS_TOGGLE_PIN" && tabId != null) {
      const key = String(tabId);
      if (pinnedTabs[key]) {
        delete pinnedTabs[key];
      } else {
        const cur = effectiveStateForTab(globalState, pinnedTabs, tabId, tabUrl);
        pinnedTabs[key] = {
          enabled: cur.enabled,
          speed: cur.speed,
          lastSpeed: cur.lastSpeed,
          fx: { ...cur.fx },
          audio: { ...cur.audio },
        };
      }
      await savePinned(pinnedTabs);
      const eff = effectiveStateForTab(globalState, pinnedTabs, tabId, tabUrl);
      await pushToTab(tabId, eff);
      return { ok: true, state: eff };
    }

    if (msg.type === "GS_ADJUST_SPEED") {
      const effBefore = effectiveStateForTab(globalState, pinnedTabs, tabId, tabUrl);
      let target;
      if (msg.toggleReset) {
        target = Math.abs(effBefore.speed - 1.0) > 0.001 ? 1.0 : effBefore.lastSpeed || 1.5;
      } else {
        target = clampSpeed(effBefore.speed + Number(msg.delta || 0));
      }
      const key = String(tabId);
      if (effBefore.pinned && tabId != null) {
        pinnedTabs[key].lastSpeed = Math.abs(effBefore.speed - 1.0) > 0.001 ? effBefore.speed : pinnedTabs[key].lastSpeed;
        pinnedTabs[key].speed = target;
        await savePinned(pinnedTabs);
        const eff = effectiveStateForTab(globalState, pinnedTabs, tabId, tabUrl);
        await pushToTab(tabId, eff);
        return { ok: true, state: eff };
      }
      const nextGlobal = normalizeState(globalState);
      if (Math.abs(effBefore.speed - 1.0) > 0.001 && Math.abs(target - 1.0) < 0.001) {
        nextGlobal.lastSpeed = effBefore.speed;
      } else if (Math.abs(target - 1.0) > 0.001) {
        nextGlobal.lastSpeed = target;
      }
      nextGlobal.speed = target;
      await saveGlobal(nextGlobal);
      await broadcastGlobal(nextGlobal, pinnedTabs);
      const eff = effectiveStateForTab(nextGlobal, pinnedTabs, tabId, tabUrl);
      return { ok: true, state: eff };
    }

    return { ok: false, error: "unknown message" };
  })();
});
