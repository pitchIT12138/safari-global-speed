import test from "node:test";
import assert from "node:assert/strict";
import core from "../extension/core.js";

test("clampSpeed and formatSpeed cover edge bounds", () => {
  assert.equal(core.clampSpeed(0.01), 0.07);
  assert.equal(core.clampSpeed(99), 16);
  assert.equal(core.clampSpeed("1.256"), 1.26);
  assert.equal(core.clampSpeed("bad"), 1.0);
  assert.equal(core.formatSpeed(1), "1.0");
  assert.equal(core.formatSpeed(1.5), "1.5");
  assert.equal(core.formatSpeed(1.25), "1.25");
  assert.equal(core.formatBadge(false, 2.0), "OFF");
  assert.equal(core.formatBadge(true, 1.0), "");
  assert.equal(core.formatBadge(true, 1.75), "1.75");
});

test("video CSS filter and transform builders", () => {
  assert.equal(core.buildVideoFilterCss({ enabled: false, brightness: 150 }), "");
  assert.equal(
    core.buildVideoFilterCss({
      enabled: true,
      brightness: 120,
      contrast: 100,
      saturate: 140,
      grayscale: 0,
      invert: 0,
      hue: 0,
      blur: 15,
    }),
    "brightness(120%) saturate(140%) blur(1.5px)"
  );
  assert.equal(
    core.buildVideoTransformCss({ enabled: true, rotate: 90, flipX: true, flipY: false, scale: 120 }),
    "rotate(90deg) scale(-1.2, 1.2)"
  );
});

test("lazy WebAudio detection prevents unnecessary Safari CORS mount", () => {
  assert.equal(core.needsWebAudioGraph(core.DEFAULT_AUDIO), false);
  assert.equal(core.needsWebAudioGraph({ ...core.DEFAULT_AUDIO, volume: 80 }), false);
  assert.equal(core.needsWebAudioGraph({ ...core.DEFAULT_AUDIO, volume: 150 }), true);
  assert.equal(core.needsWebAudioGraph({ ...core.DEFAULT_AUDIO, mono: true }), true);
  assert.equal(core.needsWebAudioGraph({ ...core.DEFAULT_AUDIO, bass: 5 }), true);
});

test("URL rule matching supports subdomains and disables inactive rules", () => {
  const rules = [
    { pattern: "disabled.com", speed: 2.0, enabled: false },
    { pattern: "bilibili.com", speed: 1.5, enabled: true },
    { pattern: "youtube.com", speed: 1.25, enabled: true },
  ];
  assert.equal(core.matchUrlRule("https://www.bilibili.com/video/BV1xx", rules)?.speed, 1.5);
  assert.equal(core.matchUrlRule("https://m.youtube.com/watch?v=abc", rules)?.speed, 1.25);
  assert.equal(core.matchUrlRule("https://disabled.com/play", rules), null);
  assert.equal(core.matchUrlRule("https://example.org", rules), null);
});

test("editable element guard blocks shortcuts in inputs", () => {
  assert.equal(core.isEditableElement({ tagName: "INPUT" }), true);
  assert.equal(core.isEditableElement({ tagName: "textarea" }), true);
  assert.equal(core.isEditableElement({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(core.isEditableElement({ tagName: "VIDEO", isContentEditable: false }), false);
});

test("formatTime renders mm:ss and hh:mm:ss", () => {
  assert.equal(core.formatTime(65), "1:05");
  assert.equal(core.formatTime(3661), "1:01:01");
});
