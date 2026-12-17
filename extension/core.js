/* Shared pure helpers for Global Speed for Safari (works in Safari MV3 & Node tests). */
(function (root) {
  "use strict";

  const MIN_SPEED = 0.07;
  const MAX_SPEED = 16.0;

  const DEFAULT_PRESETS = [
    0.25, 0.5, 0.75, 0.9,
    1.0, 1.1, 1.25, 1.5,
    1.75, 2.0, 2.5, 3.0,
  ];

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
    presets: DEFAULT_PRESETS.slice(),
    fx: Object.assign({}, DEFAULT_FX),
    audio: Object.assign({}, DEFAULT_AUDIO),
    urlRules: [],
  };

  function clampSpeed(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 1.0;
    const clamped = Math.min(MAX_SPEED, Math.max(MIN_SPEED, n));
    return Math.round(clamped * 100) / 100;
  }

  function formatSpeed(speed) {
    const s = clampSpeed(speed);
    if (Number.isInteger(s)) return s.toFixed(1);
    const fixed = s.toFixed(2);
    return fixed.endsWith("0") ? fixed.slice(0, -1) : fixed;
  }

  function formatBadge(enabled, speed) {
    if (!enabled) return "OFF";
    const s = clampSpeed(speed);
    if (Math.abs(s - 1.0) < 0.001) return "";
    return formatSpeed(s);
  }

  function cloneState(partial) {
    const src = partial || {};
    return {
      enabled: src.enabled !== undefined ? Boolean(src.enabled) : DEFAULT_STATE.enabled,
      speed: clampSpeed(src.speed !== undefined ? src.speed : DEFAULT_STATE.speed),
      lastSpeed: clampSpeed(src.lastSpeed !== undefined ? src.lastSpeed : DEFAULT_STATE.lastSpeed),
      step: Math.max(0.01, Math.min(2.0, Number(src.step) || DEFAULT_STATE.step)),
      seekStep: Math.max(1, Math.min(120, Number(src.seekStep) || DEFAULT_STATE.seekStep)),
      shortcutsEnabled: src.shortcutsEnabled !== undefined ? Boolean(src.shortcutsEnabled) : true,
      showHud: src.showHud !== undefined ? Boolean(src.showHud) : true,
      theme: ["system", "light", "dark"].includes(src.theme) ? src.theme : "system",
      presets: Array.isArray(src.presets) && src.presets.length
        ? src.presets.map(clampSpeed)
        : DEFAULT_PRESETS.slice(),
      fx: Object.assign({}, DEFAULT_FX, src.fx || {}),
      audio: Object.assign({}, DEFAULT_AUDIO, src.audio || {}),
      urlRules: Array.isArray(src.urlRules) ? src.urlRules.map((r) => Object.assign({}, r)) : [],
    };
  }

  function buildVideoFilterCss(fx) {
    if (!fx || !fx.enabled) return "";
    const parts = [];
    if (fx.brightness !== 100) parts.push(`brightness(${fx.brightness}%)`);
    if (fx.contrast !== 100) parts.push(`contrast(${fx.contrast}%)`);
    if (fx.saturate !== 100) parts.push(`saturate(${fx.saturate}%)`);
    if (fx.grayscale > 0) parts.push(`grayscale(${fx.grayscale}%)`);
    if (fx.invert > 0) parts.push(`invert(${fx.invert}%)`);
    if (fx.hue !== 0) parts.push(`hue-rotate(${fx.hue}deg)`);
    if (fx.blur > 0) parts.push(`blur(${(fx.blur / 10).toFixed(1)}px)`);
    return parts.join(" ");
  }

  function buildVideoTransformCss(fx) {
    if (!fx || !fx.enabled) return "";
    const parts = [];
    if (fx.rotate && fx.rotate % 360 !== 0) parts.push(`rotate(${fx.rotate % 360}deg)`);
    const sx = (fx.flipX ? -1 : 1) * ((fx.scale || 100) / 100);
    const sy = (fx.flipY ? -1 : 1) * ((fx.scale || 100) / 100);
    if (sx !== 1 || sy !== 1) parts.push(`scale(${sx}, ${sy})`);
    return parts.join(" ");
  }

  function needsWebAudioGraph(audio) {
    if (!audio) return false;
    return (
      Number(audio.volume) > 100 ||
      Boolean(audio.mono) ||
      Math.abs(Number(audio.pan) || 0) > 0.01 ||
      Math.abs(Number(audio.bass) || 0) > 0.1 ||
      Math.abs(Number(audio.mid) || 0) > 0.1 ||
      Math.abs(Number(audio.treble) || 0) > 0.1
    );
  }

  function matchUrlRule(url, rules) {
    if (!url || !Array.isArray(rules) || !rules.length) return null;
    let host = "";
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {
      return null;
    }
    for (const rule of rules) {
      if (!rule || rule.enabled === false) continue;
      const pattern = String(rule.pattern || "").trim().toLowerCase();
      if (!pattern) continue;
      if (host === pattern || host.endsWith("." + pattern) || url.toLowerCase().includes(pattern)) {
        return rule;
      }
    }
    return null;
  }

  function isEditableElement(el) {
    if (!el) return false;
    const tag = (el.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (el.isContentEditable) return true;
    if (typeof el.getAttribute === "function" && el.getAttribute("role") === "textbox") return true;
    return false;
  }

  function formatTime(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    const pad = (n) => (n < 10 ? "0" + n : String(n));
    return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${m}:${pad(rem)}`;
  }

  const api = {
    MIN_SPEED,
    MAX_SPEED,
    DEFAULT_PRESETS,
    DEFAULT_FX,
    DEFAULT_AUDIO,
    DEFAULT_STATE,
    clampSpeed,
    formatSpeed,
    formatBadge,
    cloneState,
    buildVideoFilterCss,
    buildVideoTransformCss,
    needsWebAudioGraph,
    matchUrlRule,
    isEditableElement,
    formatTime,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.GlobalSpeedCore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
