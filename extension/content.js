/* Safari/WebKit Media Engine: Shadow DOM discovery, anti-reset speed lock, FX, WebAudio, A-B loop, HUD. */
(function () {
  "use strict";

  const api = typeof browser !== "undefined" ? browser : chrome;
  const Core = globalThis.GlobalSpeedCore;
  if (!Core) return;

  let state = Core.cloneState();
  const trackedMedia = new Set();
  const audioNodes = new WeakMap();
  const abLoops = new WeakMap(); // media -> { a: number|null, b: number|null }
  let audioCtx = null;
  let internalRateUpdate = false;
  let hudEl = null;
  let hudTimer = null;

  function showHud(text) {
    if (!state.showHud || window.top !== window) return;
    if (!hudEl) {
      hudEl = document.createElement("div");
      hudEl.id = "__gs_safari_hud__";
      Object.assign(hudEl.style, {
        position: "fixed",
        top: "18px",
        left: "18px",
        zIndex: "2147483647",
        padding: "8px 15px",
        borderRadius: "999px",
        background: "rgba(22, 22, 26, 0.78)",
        backdropFilter: "saturate(180%) blur(16px)",
        webkitBackdropFilter: "saturate(180%) blur(16px)",
        border: "1px solid rgba(255, 255, 255, 0.16)",
        color: "#ffffff",
        font: "600 14px/1.2 -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif",
        letterSpacing: "-0.01em",
        boxShadow: "0 8px 24px rgba(0, 0, 0, 0.28)",
        pointerEvents: "none",
        opacity: "0",
        transform: "translateY(-4px)",
        transition: "opacity 160ms ease, transform 160ms ease",
      });
      (document.body || document.documentElement).appendChild(hudEl);
    }
    hudEl.textContent = text;
    hudEl.style.opacity = "1";
    hudEl.style.transform = "translateY(0)";
    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => {
      if (hudEl) {
        hudEl.style.opacity = "0";
        hudEl.style.transform = "translateY(-4px)";
      }
    }, 950);
  }

  function applySpeedToElement(el) {
    if (!el || !el.isConnected) return;
    const targetSpeed = state.enabled ? Core.clampSpeed(state.speed) : 1.0;
    const preserve = state.enabled ? Boolean(state.audio.preservesPitch) : true;
    try {
      internalRateUpdate = true;
      if (Math.abs(el.playbackRate - targetSpeed) > 0.005) {
        el.playbackRate = targetSpeed;
      }
      if ("defaultPlaybackRate" in el && Math.abs(el.defaultPlaybackRate - targetSpeed) > 0.005) {
        el.defaultPlaybackRate = targetSpeed;
      }
      if ("preservesPitch" in el) el.preservesPitch = preserve;
      if ("webkitPreservesPitch" in el) el.webkitPreservesPitch = preserve;
    } catch {
      // Ignore media elements not ready
    } finally {
      internalRateUpdate = false;
    }
  }

  function applyFxToElement(el) {
    if (!el || el.tagName !== "VIDEO") return;
    if (!state.enabled || !state.fx.enabled) {
      if (el.dataset.gsFxApplied) {
        el.style.filter = "";
        el.style.transform = "";
        delete el.dataset.gsFxApplied;
      }
      return;
    }
    const filterCss = Core.buildVideoFilterCss(state.fx);
    const transformCss = Core.buildVideoTransformCss(state.fx);
    el.style.filter = filterCss;
    el.style.transform = transformCss;
    el.dataset.gsFxApplied = "1";
  }

  function ensureAudioGraph(el) {
    if (audioNodes.has(el)) return audioNodes.get(el);
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      const source = audioCtx.createMediaElementSource(el);
      const bass = audioCtx.createBiquadFilter();
      bass.type = "lowshelf";
      bass.frequency.value = 180;
      const mid = audioCtx.createBiquadFilter();
      mid.type = "peaking";
      mid.frequency.value = 1000;
      mid.Q.value = 1.0;
      const treble = audioCtx.createBiquadFilter();
      treble.type = "highshelf";
      treble.frequency.value = 4000;
      const gain = audioCtx.createGain();
      const panner = audioCtx.createStereoPanner ? audioCtx.createStereoPanner() : null;

      source.connect(bass);
      bass.connect(mid);
      mid.connect(treble);
      treble.connect(gain);
      if (panner) {
        gain.connect(panner);
        panner.connect(audioCtx.destination);
      } else {
        gain.connect(audioCtx.destination);
      }
      const bundle = { source, bass, mid, treble, gain, panner };
      audioNodes.set(el, bundle);
      return bundle;
    } catch {
      return null;
    }
  }

  function applyAudioToElement(el) {
    if (!el || !el.isConnected) return;
    const a = state.enabled ? state.audio : Core.DEFAULT_AUDIO;
    const volPct = Math.max(0, Math.min(400, Number(a.volume) || 100));

    if (!Core.needsWebAudioGraph(a) && !audioNodes.has(el)) {
      // Zero-intrusion native Safari volume path (never hits CORS audio taint!)
      try {
        el.volume = Math.min(1, volPct / 100);
      } catch {}
      return;
    }

    const bundle = ensureAudioGraph(el);
    if (!bundle) {
      try {
        el.volume = Math.min(1, volPct / 100);
      } catch {}
      return;
    }
    try {
      el.volume = 1.0;
      bundle.gain.gain.value = volPct / 100;
      bundle.bass.gain.value = Number(a.bass) || 0;
      bundle.mid.gain.value = Number(a.mid) || 0;
      bundle.treble.gain.value = Number(a.treble) || 0;
      if (bundle.panner) {
        bundle.panner.pan.value = Math.max(-1, Math.min(1, Number(a.pan) || 0));
      }
      bundle.gain.channelCount = a.mono ? 1 : 2;
      bundle.gain.channelCountMode = a.mono ? "explicit" : "max";
    } catch {}
  }

  function attachMedia(el) {
    if (trackedMedia.has(el)) return;
    trackedMedia.add(el);

    const enforce = () => {
      if (internalRateUpdate) return;
      applySpeedToElement(el);
    };

    el.addEventListener("ratechange", enforce, true);
    el.addEventListener("loadedmetadata", enforce, true);
    el.addEventListener("play", () => {
      enforce();
      applyFxToElement(el);
      applyAudioToElement(el);
    }, true);
    el.addEventListener("playing", enforce, true);
    el.addEventListener("timeupdate", () => {
      const ab = abLoops.get(el);
      if (ab && ab.a != null && ab.b != null && ab.b > ab.a) {
        if (el.currentTime >= ab.b || el.currentTime < ab.a - 0.3) {
          el.currentTime = ab.a;
        }
      }
    }, true);

    applySpeedToElement(el);
    applyFxToElement(el);
    applyAudioToElement(el);
  }

  function scanRoot(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("video, audio").forEach(attachMedia);
    root.querySelectorAll("*").forEach((node) => {
      if (node.shadowRoot) {
        scanRoot(node.shadowRoot);
        observeRoot(node.shadowRoot);
      }
    });
  }

  const observedRoots = new WeakSet();
  function observeRoot(root) {
    if (!root || observedRoots.has(root)) return;
    observedRoots.add(root);
    const mo = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.tagName === "VIDEO" || node.tagName === "AUDIO") {
            attachMedia(node);
          } else if (node.querySelectorAll) {
            scanRoot(node);
          }
          if (node.shadowRoot) {
            scanRoot(node.shadowRoot);
            observeRoot(node.shadowRoot);
          }
        }
      }
    });
    mo.observe(root, { childList: true, subtree: true });
  }

  function getActiveMediaList() {
    scanRoot(document);
    const list = [];
    for (const el of trackedMedia) {
      if (!el.isConnected) {
        trackedMedia.delete(el);
        continue;
      }
      list.push(el);
    }
    // Sort: playing first, then largest video area, then longest duration
    list.sort((a, b) => {
      const playDiff = Number(!b.paused) - Number(!a.paused);
      if (playDiff !== 0) return playDiff;
      const areaA = (a.clientWidth || 0) * (a.clientHeight || 0);
      const areaB = (b.clientWidth || 0) * (b.clientHeight || 0);
      if (areaB !== areaA) return areaB - areaA;
      return (b.duration || 0) - (a.duration || 0);
    });
    return list;
  }

  function getPrimaryMedia(index = 0) {
    const list = getActiveMediaList();
    return list[index] || list[0] || null;
  }

  function applyStateAll() {
    for (const el of getActiveMediaList()) {
      applySpeedToElement(el);
      applyFxToElement(el);
      applyAudioToElement(el);
    }
  }

  async function togglePip(el) {
    if (!el || el.tagName !== "VIDEO") return false;
    try {
      // Safari native PiP API first
      if (typeof el.webkitSetPresentationMode === "function") {
        const nextMode = el.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture";
        el.webkitSetPresentationMode(nextMode);
        showHud(nextMode === "picture-in-picture" ? "画中画已开启" : "已退出画中画");
        return true;
      }
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        showHud("已退出画中画");
        return true;
      }
      if (typeof el.requestPictureInPicture === "function") {
        await el.requestPictureInPicture();
        showHud("画中画已开启");
        return true;
      }
    } catch {
      showHud("当前视频不支持画中画");
    }
    return false;
  }

  function captureScreenshot(el) {
    if (!el || el.tagName !== "VIDEO" || !el.videoWidth) {
      showHud("当前没有可截图的视频画面");
      return { ok: false, error: "no video frame" };
    }
    try {
      const canvas = document.createElement("canvas");
      canvas.width = el.videoWidth;
      canvas.height = el.videoHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = url;
      a.download = `safari-video-${Math.floor(el.currentTime || 0)}s.png`;
      a.click();
      showHud("✔ 视频截图已下载");
      return { ok: true };
    } catch {
      showHud("跨域视频受 Safari 安全策略限制无法截图");
      return { ok: false, error: "CORS tainted video" };
    }
  }

  // Global Speed classic keyboard shortcuts (zero interference in inputs!)
  document.addEventListener("keydown", (e) => {
    if (!state.enabled || !state.shortcutsEnabled) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (Core.isEditableElement(e.target) || Core.isEditableElement(document.activeElement)) return;
    const media = getPrimaryMedia();
    if (!media) return;

    const k = e.key.toLowerCase();
    if (k === "a") {
      e.preventDefault();
      api.runtime.sendMessage({ type: "GS_ADJUST_SPEED", delta: -state.step }).then((res) => {
        if (res?.state) showHud(`${Core.formatSpeed(res.state.speed)}x`);
      }).catch(() => {});
    } else if (k === "s") {
      e.preventDefault();
      api.runtime.sendMessage({ type: "GS_ADJUST_SPEED", delta: state.step }).then((res) => {
        if (res?.state) showHud(`${Core.formatSpeed(res.state.speed)}x`);
      }).catch(() => {});
    } else if (k === "d") {
      e.preventDefault();
      api.runtime.sendMessage({ type: "GS_ADJUST_SPEED", toggleReset: true }).then((res) => {
        if (res?.state) showHud(`${Core.formatSpeed(res.state.speed)}x`);
      }).catch(() => {});
    } else if (k === "z") {
      e.preventDefault();
      media.currentTime = Math.max(0, (media.currentTime || 0) - state.seekStep);
      showHud(`⏪ -${state.seekStep}s`);
    } else if (k === "x") {
      e.preventDefault();
      media.currentTime = Math.min(media.duration || Infinity, (media.currentTime || 0) + state.seekStep);
      showHud(`⏩ +${state.seekStep}s`);
    } else if (k === "," && media.paused) {
      e.preventDefault();
      media.currentTime = Math.max(0, (media.currentTime || 0) - 1 / 30);
      showHud("◀ -1 帧");
    } else if (k === "." && media.paused) {
      e.preventDefault();
      media.currentTime = (media.currentTime || 0) + 1 / 30;
      showHud("▶ +1 帧");
    } else if (k === "p") {
      e.preventDefault();
      togglePip(media);
    }
  }, false);

  api.runtime.onMessage.addListener((msg) => {
    if (!msg || !msg.type) return undefined;

    if (msg.type === "GS_APPLY_STATE" && msg.state) {
      const prevSpeed = state.speed;
      const prevEnabled = state.enabled;
      state = Core.cloneState(msg.state);
      applyStateAll();
      if (state.enabled !== prevEnabled) {
        showHud(state.enabled ? `已启用 · ${Core.formatSpeed(state.speed)}x` : "Global Speed 已暂停");
      } else if (Math.abs(state.speed - prevSpeed) > 0.005) {
        showHud(`${Core.formatSpeed(state.speed)}x`);
      }
      return Promise.resolve({ ok: true });
    }

    if (msg.type === "GS_GET_MEDIA_INFO") {
      const list = getActiveMediaList().map((el, idx) => {
        const ab = abLoops.get(el) || { a: null, b: null };
        return {
          index: idx,
          tag: el.tagName,
          paused: el.paused,
          muted: el.muted,
          loop: el.loop,
          currentTime: el.currentTime || 0,
          duration: Number.isFinite(el.duration) ? el.duration : 0,
          playbackRate: el.playbackRate || 1,
          width: el.videoWidth || 0,
          height: el.videoHeight || 0,
          ab,
        };
      });
      return Promise.resolve({ ok: true, media: list, url: location.href, isTop: window.top === window });
    }

    if (msg.type === "GS_MEDIA_CMD") {
      const el = getPrimaryMedia(msg.index || 0);
      if (!el) return Promise.resolve({ ok: false, error: "no media" });
      const cmd = msg.cmd;
      if (cmd === "togglePlay") {
        if (el.paused) el.play().catch(() => {}); else el.pause();
      } else if (cmd === "seek") {
        el.currentTime = Math.max(0, Math.min(el.duration || Infinity, (el.currentTime || 0) + Number(msg.delta || 0)));
        showHud(Number(msg.delta) < 0 ? `⏪ ${msg.delta}s` : `⏩ +${msg.delta}s`);
      } else if (cmd === "frame") {
        el.pause();
        el.currentTime = Math.max(0, (el.currentTime || 0) + Number(msg.dir || 1) / 30);
        showHud(Number(msg.dir) < 0 ? "◀ -1 帧" : "▶ +1 帧");
      } else if (cmd === "toggleMute") {
        el.muted = !el.muted;
      } else if (cmd === "toggleLoop") {
        el.loop = !el.loop;
        showHud(el.loop ? "🔁 单曲循环已开" : "循环已关");
      } else if (cmd === "pip") {
        return togglePip(el).then((ok) => ({ ok }));
      } else if (cmd === "fullscreen") {
        if (typeof el.webkitEnterFullscreen === "function") el.webkitEnterFullscreen();
        else if (typeof el.requestFullscreen === "function") el.requestFullscreen().catch(() => {});
      } else if (cmd === "screenshot") {
        return Promise.resolve(captureScreenshot(el));
      } else if (cmd === "abSetA") {
        const ab = abLoops.get(el) || { a: null, b: null };
        ab.a = el.currentTime || 0;
        if (ab.b != null && ab.b <= ab.a) ab.b = null;
        abLoops.set(el, ab);
        showHud(`A 点：${Core.formatTime(ab.a)}`);
      } else if (cmd === "abSetB") {
        const ab = abLoops.get(el) || { a: null, b: null };
        ab.b = el.currentTime || 0;
        if (ab.a == null) ab.a = 0;
        abLoops.set(el, ab);
        showHud(`A-B 复读：${Core.formatTime(ab.a)} → ${Core.formatTime(ab.b)}`);
      } else if (cmd === "abClear") {
        abLoops.delete(el);
        showHud("已清除 A-B 复读");
      }
      return Promise.resolve({ ok: true });
    }

    return undefined;
  });

  window.addEventListener("gs-shadow-attached", () => scanRoot(document));

  // Initial hydrate
  scanRoot(document);
  observeRoot(document.documentElement);
  api.runtime.sendMessage({ type: "GS_GET_STATE" }).then((res) => {
    if (res && res.state) {
      state = Core.cloneState(res.state);
      applyStateAll();
    }
  }).catch(() => {});
})();
