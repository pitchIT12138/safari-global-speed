/* Popup controller: wires Global Speed UI to background state and active Safari tab. */
(function () {
  "use strict";

  const api = typeof browser !== "undefined" ? browser : chrome;
  const Core = globalThis.GlobalSpeedCore;

  let activeTab = null;
  let state = Core.cloneState();

  const $ = (id) => document.getElementById(id);

  function applyTheme(theme) {
    if (theme === "dark" || theme === "light") {
      document.documentElement.setAttribute("data-theme", theme);
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
  }

  function render() {
    applyTheme(state.theme);
    $("powerBtn").classList.toggle("on", state.enabled);
    $("pinBtn").classList.toggle("pinned", Boolean(state.pinned));

    const badge = $("scopeBadge");
    if (state.pinned) {
      badge.textContent = "本标签页独立";
      badge.classList.add("pinned");
    } else if (state.matchedRule) {
      badge.textContent = `规则: ${state.matchedRule}`;
      badge.classList.remove("pinned");
    } else {
      badge.textContent = "全局同步";
      badge.classList.remove("pinned");
    }

    $("speedInput").value = Core.formatSpeed(state.speed);

    // Preset grid
    const grid = $("presetGrid");
    grid.innerHTML = "";
    for (const p of state.presets) {
      const btn = document.createElement("button");
      btn.className = "preset-btn" + (Math.abs(state.speed - p) < 0.005 ? " active" : "");
      btn.textContent = Core.formatSpeed(p);
      btn.onclick = () => patchState({ speed: p });
      grid.appendChild(btn);
    }

    // FX controls
    $("fxEnabled").checked = Boolean(state.fx.enabled);
    $("fxBrightness").value = state.fx.brightness;
    $("valBrightness").textContent = `${state.fx.brightness}%`;
    $("fxContrast").value = state.fx.contrast;
    $("valContrast").textContent = `${state.fx.contrast}%`;
    $("fxSaturate").value = state.fx.saturate;
    $("valSaturate").textContent = `${state.fx.saturate}%`;
    $("fxGrayscale").value = state.fx.grayscale;
    $("valGrayscale").textContent = `${state.fx.grayscale}%`;
    $("fxInvert").value = state.fx.invert;
    $("valInvert").textContent = `${state.fx.invert}%`;
    $("fxScale").value = state.fx.scale;
    $("valScale").textContent = `${state.fx.scale}%`;

    // Audio controls
    $("audioPitch").checked = Boolean(state.audio.preservesPitch);
    $("audioVolume").value = state.audio.volume;
    $("valVolume").textContent = `${state.audio.volume}%`;
    $("audioBass").value = state.audio.bass;
    $("valBass").textContent = `${state.audio.bass} dB`;
    $("audioMid").value = state.audio.mid;
    $("valMid").textContent = `${state.audio.mid} dB`;
    $("audioTreble").value = state.audio.treble;
    $("valTreble").textContent = `${state.audio.treble} dB`;
    const panPct = Math.round((state.audio.pan || 0) * 100);
    $("audioPan").value = panPct;
    $("valPan").textContent = panPct === 0 ? "中" : panPct < 0 ? `左${-panPct}` : `右${panPct}`;
    $("audioMono").checked = Boolean(state.audio.mono);

    // Rules & toggles
    $("shortcutsToggle").checked = Boolean(state.shortcutsEnabled);
    $("hudToggle").checked = Boolean(state.showHud);
    renderRules();
  }

  function renderRules() {
    const list = $("rulesList");
    list.innerHTML = "";
    const rules = state.urlRules || [];
    if (!rules.length) {
      list.innerHTML = '<div style="font-size:11px;color:var(--muted);padding:4px 2px;">暂无网站专属规则（添加后打开对应网站自动调速）</div>';
      return;
    }
    rules.forEach((r, idx) => {
      const row = document.createElement("div");
      row.className = "rule-item";
      const left = document.createElement("span");
      left.textContent = `${r.pattern} → ${Core.formatSpeed(r.speed)}x`;
      const del = document.createElement("button");
      del.className = "mini-btn";
      del.textContent = "删";
      del.onclick = () => {
        const next = rules.filter((_, i) => i !== idx);
        patchState({ urlRules: next }, "global");
      };
      row.appendChild(left);
      row.appendChild(del);
      list.appendChild(row);
    });
  }

  async function patchState(patch, scope) {
    const res = await api.runtime.sendMessage({
      type: "GS_SET_STATE",
      tabId: activeTab?.id,
      tabUrl: activeTab?.url || "",
      scope,
      patch,
    });
    if (res?.state) {
      state = res.state;
      render();
    }
  }

  async function refreshMediaStatus() {
    const el = $("mediaStatus");
    if (!activeTab?.id) {
      el.textContent = "无法读取当前标签页";
      return;
    }
    try {
      const res = await api.tabs.sendMessage(activeTab.id, { type: "GS_GET_MEDIA_INFO" });
      const list = res?.media || [];
      if (!list.length) {
        el.textContent = "当前页面暂未检测到播放中的视频或音频";
      } else {
        const m = list[0];
        const status = m.paused ? "已暂停" : "播放中";
        const timeStr = m.duration ? `${Core.formatTime(m.currentTime)} / ${Core.formatTime(m.duration)}` : "";
        const abStr = m.ab?.a != null && m.ab?.b != null ? ` · A-B(${Core.formatTime(m.ab.a)}-${Core.formatTime(m.ab.b)})` : "";
        el.textContent = `检测到 ${list.length} 个媒体 · ${status} ${timeStr}${abStr}`;
      }
    } catch {
      el.textContent = "当前页面为系统页，请切换到视频网站使用";
    }
  }

  async function sendMediaCmd(cmd, extra = {}) {
    if (!activeTab?.id) return;
    try {
      await api.tabs.sendMessage(activeTab.id, { type: "GS_MEDIA_CMD", cmd, ...extra });
      setTimeout(refreshMediaStatus, 180);
    } catch {}
  }

  // Tabs switching
  document.querySelectorAll(".tab").forEach((t) => {
    t.onclick = () => {
      document.querySelectorAll(".tab").forEach((x) => x.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((x) => x.classList.remove("active"));
      t.classList.add("active");
      $("tab-" + t.dataset.tab).classList.add("active");
    };
  });

  // Top bar & speed actions
  $("powerBtn").onclick = () => patchState({ enabled: !state.enabled });
  $("pinBtn").onclick = async () => {
    if (!activeTab?.id) return;
    const res = await api.runtime.sendMessage({
      type: "GS_TOGGLE_PIN",
      tabId: activeTab.id,
      tabUrl: activeTab.url || "",
    });
    if (res?.state) {
      state = res.state;
      render();
    }
  };
  $("resetSpeedBtn").onclick = () => patchState({ speed: 1.0 });
  $("themeBtn").onclick = () => {
    const next = state.theme === "dark" ? "light" : state.theme === "light" ? "system" : "dark";
    patchState({ theme: next }, "global");
  };
  $("decBtn").onclick = () => patchState({ speed: Core.clampSpeed(state.speed - state.step) });
  $("incBtn").onclick = () => patchState({ speed: Core.clampSpeed(state.speed + state.step) });
  $("speedInput").addEventListener("change", () => patchState({ speed: Core.clampSpeed($("speedInput").value) }));
  $("speedInput").addEventListener("wheel", (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? state.step : -state.step;
    patchState({ speed: Core.clampSpeed(state.speed + delta) });
  }, { passive: false });

  // Media buttons & A-B repeat
  document.querySelectorAll("[data-cmd]").forEach((btn) => {
    btn.onclick = () => {
      const cmd = btn.dataset.cmd;
      const extra = {};
      if (btn.dataset.delta) extra.delta = Number(btn.dataset.delta);
      if (btn.dataset.dir) extra.dir = Number(btn.dataset.dir);
      sendMediaCmd(cmd, extra);
    };
  });

  // FX bindings
  const bindFx = (id, key) => {
    $(id).addEventListener("input", () => {
      patchState({ fx: { enabled: true, [key]: Number($(id).value) } });
    });
  };
  $("fxEnabled").onchange = () => patchState({ fx: { enabled: $("fxEnabled").checked } });
  bindFx("fxBrightness", "brightness");
  bindFx("fxContrast", "contrast");
  bindFx("fxSaturate", "saturate");
  bindFx("fxGrayscale", "grayscale");
  bindFx("fxInvert", "invert");
  bindFx("fxScale", "scale");
  $("fxRotateBtn").onclick = () => patchState({ fx: { enabled: true, rotate: ((state.fx.rotate || 0) + 90) % 360 } });
  $("fxFlipXBtn").onclick = () => patchState({ fx: { enabled: true, flipX: !state.fx.flipX } });
  $("fxFlipYBtn").onclick = () => patchState({ fx: { enabled: true, flipY: !state.fx.flipY } });
  $("fxResetBtn").onclick = () => patchState({ fx: Object.assign({}, Core.DEFAULT_FX) });

  // Audio bindings
  $("audioPitch").onchange = () => patchState({ audio: { preservesPitch: $("audioPitch").checked } });
  $("audioMono").onchange = () => patchState({ audio: { mono: $("audioMono").checked } });
  $("audioVolume").oninput = () => patchState({ audio: { volume: Number($("audioVolume").value) } });
  $("audioBass").oninput = () => patchState({ audio: { bass: Number($("audioBass").value) } });
  $("audioMid").oninput = () => patchState({ audio: { mid: Number($("audioMid").value) } });
  $("audioTreble").oninput = () => patchState({ audio: { treble: Number($("audioTreble").value) } });
  $("audioPan").oninput = () => patchState({ audio: { pan: Number($("audioPan").value) / 100 } });
  $("audioResetBtn").onclick = () => patchState({ audio: Object.assign({}, Core.DEFAULT_AUDIO) });

  // Rules & global settings
  $("shortcutsToggle").onchange = () => patchState({ shortcutsEnabled: $("shortcutsToggle").checked }, "global");
  $("hudToggle").onchange = () => patchState({ showHud: $("hudToggle").checked }, "global");
  $("addRuleBtn").onclick = () => {
    const pattern = $("ruleHost").value.trim().toLowerCase();
    const speed = Core.clampSpeed($("ruleSpeed").value);
    if (!pattern) return;
    const filtered = (state.urlRules || []).filter((r) => r.pattern !== pattern);
    filtered.unshift({ pattern, speed, enabled: true });
    patchState({ urlRules: filtered }, "global");
  };

  // Init
  (async function init() {
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    activeTab = tabs[0] || null;
    if (activeTab?.url) {
      try {
        const host = new URL(activeTab.url).hostname.replace(/^www\./, "");
        if (host) $("ruleHost").value = host;
      } catch {}
    }
    const res = await api.runtime.sendMessage({
      type: "GS_GET_STATE",
      tabId: activeTab?.id,
      tabUrl: activeTab?.url || "",
    });
    if (res?.state) {
      state = res.state;
      $("ruleSpeed").value = Core.formatSpeed(state.speed);
    }
    render();
    refreshMediaStatus();
  })();
})();
