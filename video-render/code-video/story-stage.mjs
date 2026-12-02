// The story stage: renders a version 2 storyboard (story.mjs) frame by frame
// as one continuous illustrated world.
//
// Actors are built once and persist. Between beats they glide to their new
// places, the camera eases to the new focus, the backdrop shifts tone and the
// headline at the top hands over to the next. Every value is computed from the
// frame number alone (no timers, no CSS animation, no randomness), so frame N
// always looks the same and frames can be rendered in any order.

import { PALETTE_CSS } from "./palette.mjs";

export const storyMarkup = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'">
<style>
:root{--accent:#6f00ff;--on-accent:#ffffff;--accent-text:#6f00ff;--bg:#f3f3f5;--ink-text:#111318;--body:#3a3f55;--band:#131628;--band-ink:#ffffff;--band-body:#c9cbd6;
--font-head:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;--font-body:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;--w-head:800;--w-body:400;--w-strong:600;--head-scale:1}
${PALETTE_CSS}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:100%;height:100%;overflow:hidden;background:#000}
#stage{position:relative;width:100%;height:100%;overflow:hidden;font-family:var(--font-body)}
#backdrop{position:absolute;inset:0}
#world{position:absolute;inset:0;transform-origin:0 0}
.actor{position:absolute;left:0;top:0;transform-origin:0 0}
.actor svg{position:absolute;left:0;top:0;overflow:visible}
.shadow{position:absolute;left:0;top:0;border-radius:50%;background:radial-gradient(closest-side,rgba(20,24,40,.16),rgba(20,24,40,0))}
.tag{position:absolute;left:0;top:0;white-space:nowrap;transform:translate(-50%,-100%);padding:calc(var(--u)*12px) calc(var(--u)*26px);border-radius:999px;background:var(--ink-text);color:#fff;
  font-family:var(--font-head);font-weight:800;font-size:calc(var(--u)*40px);letter-spacing:-.01em;box-shadow:0 calc(var(--u)*8px) calc(var(--u)*24px) rgba(0,0,0,.18)}
#heads{position:absolute;left:5%;right:5%;pointer-events:none}
.head{position:absolute;left:0;right:0;top:0;text-align:center;font-family:var(--font-head);font-weight:var(--w-head);letter-spacing:-.025em;line-height:1.08}
.head .l1{display:block;font-size:calc(var(--u)*80px*var(--head-scale))}
.head .l2{display:block;font-size:calc(var(--u)*104px*var(--head-scale))}
.head .sup{display:block;margin-top:calc(var(--u)*22px);font-family:var(--font-body);font-weight:var(--w-strong);font-size:calc(var(--u)*46px);letter-spacing:0;opacity:.75}
.head .w{display:inline-block;margin:0 .14em}
.head .em{color:var(--hl)}
.end{position:absolute;left:8%;right:8%;display:flex;flex-direction:column;align-items:center;gap:calc(var(--u)*30px);text-align:center}
.end .mark{font-family:var(--font-head);font-weight:var(--w-head);font-size:calc(var(--u)*40px);letter-spacing:.14em;text-transform:uppercase;opacity:.85}
.end .pill{padding:calc(var(--u)*30px) calc(var(--u)*56px);border-radius:999px;background:var(--band);color:var(--band-ink);font-weight:800;font-size:calc(var(--u)*44px)}
#captions{position:absolute;left:8%;right:8%;display:flex;justify-content:center;pointer-events:none;z-index:5}
#captions .cap{background:rgba(10,12,18,.82);color:#fff;border-radius:calc(var(--u)*22px);padding:calc(var(--u)*16px) calc(var(--u)*28px);font-family:var(--font-head);font-weight:800;font-size:calc(var(--u)*46px);line-height:1.2;text-align:center;max-width:100%}
#captions .cw{display:inline-block;margin:0 .2em;opacity:.55}
#captions .cw.now{opacity:1;color:var(--gold)}
#captions .cw.said{opacity:1}
</style></head><body><div id="stage"><div id="backdrop"></div><div id="world"></div><div id="heads"></div></div><div id="captions"></div></body></html>`;

/**
 * Build the world and install globalThis.seekVideoFrame. Runs inside the page
 * (page.evaluate), so it must not reference anything outside itself.
 */
export async function mountStoryStage({ timeline, theme }) {
  const stage = document.getElementById("stage");
  const backdrop = document.getElementById("backdrop");
  const world = document.getElementById("world");
  const heads = document.getElementById("heads");
  const captionBox = document.getElementById("captions");
  const { width, height, fps, layout } = timeline;
  const unit = Math.min(width, height) / 1080;
  const root = document.documentElement.style;
  root.setProperty("--u", String(unit));
  heads.style.top = `${layout.headTop}px`;
  heads.style.height = `${layout.headBottom - layout.headTop}px`;
  captionBox.style.bottom = `${layout.capBottom}px`;
  if (theme?.css) {
    const style = document.createElement("style");
    style.textContent = theme.css;
    document.head.append(style);
  }
  if (theme?.className) document.body.classList.add(...String(theme.className).split(/\s+/).filter(Boolean));

  const el = (tag, cls, txt) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (txt !== undefined) node.textContent = txt;
    return node;
  };
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const lerp = (a, b, f) => a + (b - a) * f;
  const EASE = {
    l: (x) => x,
    i: (x) => x * x * x,
    o: (x) => 1 - Math.pow(1 - x, 3),
    io: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
    back: (x) => { const c = 1.7; const y = x - 1; return 1 + (c + 1) * y * y * y + c * y * y; },
    bounce: (x) => {
      const n = 7.5625; const d = 2.75;
      if (x < 1 / d) return n * x * x;
      if (x < 2 / d) { x -= 1.5 / d; return n * x * x + 0.75; }
      if (x < 2.5 / d) { x -= 2.25 / d; return n * x * x + 0.9375; }
      x -= 2.625 / d; return n * x * x + 0.984375;
    },
  };

  // ---- tones ------------------------------------------------------------
  const probe = el("div");
  stage.append(probe);
  const colorOf = (css) => { probe.style.color = ""; probe.style.color = css; const m = getComputedStyle(probe).color.match(/[\d.]+/g) ?? ["0", "0", "0"]; return m.slice(0, 3).map(Number); };
  const TONE = {
    light: { bg: colorOf("var(--bg)"), ink: colorOf("var(--ink-text)"), hl: "var(--accent-text)" },
    dark: { bg: colorOf("var(--band)"), ink: colorOf("var(--band-ink)"), hl: "var(--gold)" },
    accent: { bg: colorOf("var(--accent)"), ink: colorOf("var(--on-accent)"), hl: "var(--on-accent)" },
  };
  probe.remove();
  const rgb = (c) => `rgb(${c.map((v) => Math.round(v)).join(",")})`;
  const mix = (a, b, f) => a.map((v, i) => lerp(v, b[i], f));

  // ---- actors -----------------------------------------------------------
  const nodes = {};
  for (const [id, actor] of Object.entries(timeline.cast)) {
    const shadow = el("div", "shadow");
    const box = el("div", "actor");
    box.style.width = `${actor.w}px`;
    box.style.height = `${actor.h}px`;
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${actor.w} ${actor.h}`);
    svg.setAttribute("width", String(actor.w));
    svg.setAttribute("height", String(actor.h));
    // The drawing is our own library markup, never client text.
    svg.innerHTML = `<g data-root="1">${actor.svg}</g>`;
    box.append(svg);
    const tag = el("div", "tag");
    world.append(shadow, box, tag);
    const parts = { "": svg.querySelector("[data-root]") };
    for (const node of svg.querySelectorAll("[data-p]")) parts[node.dataset.p] = node;
    for (const d of svg.querySelectorAll(".dr")) d.style.strokeDasharray = "1";
    nodes[id] = { actor, box, shadow, tag, parts, moods: [...svg.querySelectorAll("[data-mood]")], baseOpacity: {} };
    for (const [p, node] of Object.entries(parts)) nodes[id].baseOpacity[p] = node.getAttribute("opacity");
  }

  // ---- headlines --------------------------------------------------------
  const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
  const headNodes = timeline.scenes.map((scene) => {
    const box = scene.endCard ? el("div", "end") : el("div", "head");
    const wanted = new Set(scene.emphasis.map(norm));
    const words = scene.headline.split(/\s+/).filter(Boolean);
    // Long headlines read as a lead-in line and a punch line, like a caption card.
    const cut = words.length > 4 ? Math.max(2, Math.round(words.length * 0.45)) : 0;
    const wordSpans = [];
    const lineOf = (from, to, cls) => {
      const line = el("span", cls);
      words.slice(from, to).forEach((w) => { const s = el("span", "w", w); if (wanted.has(norm(w))) s.classList.add("em"); line.append(s); wordSpans.push(s); });
      return line;
    };
    if (scene.endCard) {
      if (theme?.businessName) box.append(el("div", "mark", theme.businessName));
      const h = el("div", "head"); h.style.position = "static";
      h.append(lineOf(0, words.length, "l2"));
      box.append(h);
      if (scene.support) box.append(el("p", "sup", scene.support));
      if (theme?.ctaLine) box.append(el("div", "pill", theme.ctaLine));
    } else {
      if (cut) box.append(lineOf(0, cut, "l1"), lineOf(cut, words.length, "l2"));
      else box.append(lineOf(0, words.length, "l2"));
      if (scene.support) box.append(el("span", "sup", scene.support));
    }
    box.style.opacity = "0";
    heads.append(box);
    return { box, wordSpans };
  });

  await document.fonts.ready;

  // Fit each headline into its band; report what still does not fit.
  const issues = [];
  headNodes.forEach(({ box }, i) => {
    box.style.opacity = "1";
    const limit = timeline.scenes[i].endCard ? height * 0.5 : layout.headBottom - layout.headTop;
    let scale = 1;
    while (box.scrollHeight > limit + 1 && scale > 0.5) { scale *= 0.94; box.style.fontSize = ""; box.style.transform = ""; box.style.setProperty("--head-scale", String(scale)); }
    if (box.scrollHeight > limit + 1) issues.push({ scene: i + 1, kind: "overflow", text: timeline.scenes[i].headline.slice(0, 80) });
    else if (scale < 0.7) issues.push({ scene: i + 1, kind: "shrunk", text: timeline.scenes[i].headline.slice(0, 80), scale: +scale.toFixed(2) });
    box.style.opacity = "0";
  });
  globalThis.stageIssues = issues;

  // ---- track evaluation -------------------------------------------------
  function evalTrack(track, p) {
    const k = track.k;
    if (p <= k[0][0]) return k[0][1];
    for (let i = 1; i < k.length; i += 1) {
      if (p <= k[i][0]) {
        const [t0, v0] = k[i - 1]; const [t1, v1] = k[i];
        const f = t1 > t0 ? (EASE[track.e] ?? EASE.io)(clamp((p - t0) / (t1 - t0))) : 1;
        return lerp(v0, v1, f);
      }
    }
    return k[k.length - 1][1];
  }
  /** Values per part for an action at time t (seconds since it started). */
  function actionValues(spec, t, out, mode = "set") {
    if (!spec) return;
    const p = spec.loop ? ((t % spec.dur) + spec.dur) % spec.dur / spec.dur : clamp(t / spec.dur);
    for (const tr of spec.tracks) {
      const v = evalTrack(tr, p);
      const part = (out[tr.p] ??= {});
      if (mode === "set") part[tr.prop] = v;
      else if (tr.prop === "r" || tr.prop === "tx" || tr.prop === "ty") part[tr.prop] = (part[tr.prop] ?? 0) + v;
      else part[tr.prop] = (part[tr.prop] ?? 1) * v;
    }
  }
  function applyParts(n, values) {
    const { actor, parts } = n;
    for (const [p, node] of Object.entries(parts)) {
      const v = values[p] ?? {};
      const [ox, oy] = actor.origins[p] ?? [actor.w / 2, actor.h / 2];
      const s = v.s ?? 1;
      node.setAttribute("transform", `translate(${v.tx ?? 0} ${v.ty ?? 0}) translate(${ox} ${oy}) rotate(${v.r ?? 0}) scale(${s * (v.sx ?? 1)} ${s * (v.sy ?? 1)}) translate(${-ox} ${-oy})`);
      const base = n.baseOpacity[p];
      node.style.opacity = "o" in v ? String(clamp(v.o)) : base ?? "";
      if ("draw" in v) for (const d of node.querySelectorAll(".dr")) d.style.strokeDashoffset = String(1 - clamp(v.draw));
    }
  }

  /** Draw one actor at an anchor point, scale, opacity and pose. */
  function drawActor(n, pose) {
    const { actor, box, shadow, tag } = n;
    const sc = pose.scale;
    const left = pose.x - (actor.w * sc) / 2;
    const top = actor.anchor === "center" || pose.floating ? pose.y - (actor.h * sc) / 2 : pose.y - actor.h * sc;
    box.style.display = pose.opacity > 0 ? "" : "none";
    box.style.opacity = String(pose.opacity);
    box.style.transform = `translate(${left}px, ${top}px) translate(${(actor.w * sc) / 2}px, ${(actor.h * sc) / 2}px) scale(${pose.flip ? -sc : sc}, ${sc}) translate(${-actor.w / 2}px, ${-actor.h / 2}px)`;
    const grounded = !(actor.anchor === "center" || pose.floating);
    shadow.style.display = grounded && pose.opacity > 0 ? "" : "none";
    if (grounded) {
      const sw = actor.w * sc * 0.9; const sh = Math.max(10, sw * 0.12);
      shadow.style.width = `${sw}px`; shadow.style.height = `${sh}px`;
      shadow.style.opacity = String(pose.opacity);
      shadow.style.transform = `translate(${pose.x - sw / 2}px, ${pose.y - sh / 2}px)`;
    }
    for (const m of n.moods) m.style.display = m.dataset.mood === pose.mood ? "" : "none";
    tag.style.display = pose.label && pose.opacity > 0 ? "" : "none";
    if (pose.label) {
      if (tag.textContent !== pose.label) tag.textContent = pose.label;
      tag.style.opacity = String(pose.tagOpacity);
      tag.style.transform = `translate(${pose.x}px, ${top - 18 * unit}px) translate(-50%, -100%) scale(${0.85 + 0.15 * pose.tagOpacity})`;
    }
  }

  const offset = (dir) => (dir === "left" ? [-width * 0.75, 0] : dir === "right" ? [width * 0.75, 0] : dir === "top" ? [0, -height * 0.6] : [0, 0]);

  // ---- camera -----------------------------------------------------------
  const center = { x: width / 2, y: (layout.area.y0 + layout.area.y1) / 2 };
  function cameraAt(scene, local) {
    const p = clamp(local / scene.seconds);
    let z = 1; let dx = 0; let dy = 0;
    if (scene.camera === "push_in") z = lerp(1, 1.12, EASE.io(p));
    if (scene.camera === "pull_out") z = lerp(1.14, 1, EASE.io(p));
    if (scene.camera === "drift") { dx = lerp(-18, 18, p) * unit; z = 1.03; }
    // Lean a little toward what the beat is about.
    const fx = scene.focus ? (scene.focus.x - center.x) * 0.18 * (z - 1 + 0.4) : 0;
    const fy = scene.focus ? (scene.focus.y - center.y) * 0.12 * (z - 1 + 0.4) : 0;
    return { z, x: dx - fx, y: dy - fy };
  }
  function applyCamera(cam) {
    world.style.transform = `translate(${center.x + cam.x}px, ${center.y + cam.y}px) scale(${cam.z}) translate(${-center.x}px, ${-center.y}px)`;
  }

  // ---- captions -----------------------------------------------------------
  const phrases = timeline.scenes.map((scene) => {
    const out = []; let current = [];
    for (const word of scene.words) { current.push(word); if (current.length >= 4 || /[.,!?;:]$/.test(word.text)) { out.push(current); current = []; } }
    if (current.length) out.push(current);
    return out;
  });
  let captionKey = "";
  function applyCaptions(scene, t) {
    if (timeline.captions === "none" || !scene || scene.endCard) { captionBox.replaceChildren(); captionKey = ""; return; }
    const group = phrases[scene.index].find((g) => t >= g[0].at - 0.05 && t < g[g.length - 1].end + 0.15);
    if (!group) { captionBox.replaceChildren(); captionKey = ""; return; }
    const key = `${scene.index}:${group[0].at}`;
    if (key !== captionKey) {
      captionKey = key;
      const cap = el("div", "cap");
      group.forEach((w) => cap.append(el("span", "cw", w.text)));
      captionBox.replaceChildren(cap);
    }
    const spans = captionBox.querySelectorAll(".cw");
    group.forEach((w, i) => {
      const span = spans[i];
      if (!span) return;
      span.classList.toggle("now", timeline.captions === "word_highlight" && t >= w.at && t < w.end);
      span.classList.toggle("said", t >= w.at);
    });
  }

  // ---- seek ---------------------------------------------------------------
  const carry = timeline.carryFrames / fps;
  globalThis.seekVideoFrame = async (frame) => {
    if (frame < 0 || frame >= timeline.totalFrames) throw new Error("Frame is outside the video.");
    const index = timeline.scenes.findIndex((scene) => frame < scene.end);
    const scene = timeline.scenes[index];
    const prev = index > 0 ? timeline.scenes[index - 1] : null;
    const local = (frame - scene.start) / fps;
    const flowing = prev && scene.transition === "continue";
    const handover = prev && scene.transition !== "cut" ? clamp(local / carry) : 1;
    const glide = EASE.io(handover);

    // Backdrop and text colour shift with the beat's tone.
    const toneNow = TONE[scene.tone]; const toneBefore = prev ? TONE[prev.tone] : toneNow;
    const f = scene.transition === "cut" ? 1 : glide;
    backdrop.style.background = rgb(mix(toneBefore.bg, toneNow.bg, f));
    stage.style.color = rgb(mix(toneBefore.ink, toneNow.ink, f));
    stage.style.setProperty("--hl", toneNow.hl);
    root.setProperty("--ink-text", rgb(toneNow.ink));

    // Camera eases from where the last beat left it.
    let cam = cameraAt(scene, local);
    if (flowing && handover < 1) {
      const from = cameraAt(prev, prev.seconds);
      cam = { z: lerp(from.z, cam.z, glide), x: lerp(from.x, cam.x, glide), y: lerp(from.y, cam.y, glide) };
    }
    applyCamera(cam);

    // Actors on screen this beat.
    const shown = new Set();
    for (const a of scene.actors) {
      const n = nodes[a.id];
      shown.add(a.id);
      let x = a.x; let y = a.y; let s = a.scale; let opacity = 1;
      if (a.from) {
        x = lerp(a.from.x, a.x, glide); y = lerp(a.from.y, a.y, glide); s = lerp(a.from.scale, a.scale, glide);
      } else if (a.enter && scene.transition !== "cut" || a.enter && index === 0) {
        const p = EASE.o(clamp(local / 0.6));
        if (a.enter === "pop") { s = a.scale * EASE.back(clamp(local / 0.5)); opacity = clamp(local / 0.2); }
        else { const [ox, oy] = offset(a.enter); x = a.x + ox * (1 - p); y = a.y + oy * (1 - p); }
      }
      // Moving actors start their action once they have mostly arrived.
      const startAt = a.from && (a.from.x !== a.x || a.from.y !== a.y) ? carry * 0.7 : a.enter ? 0.35 : 0;
      const values = {};
      if (a.hold) actionValues(n.actor.actions[a.hold], 1e6, values);
      if (a.action !== "none") actionValues(n.actor.actions[a.action], local - startAt, values);
      if (n.actor.idle) actionValues(n.actor.idle, (frame / fps), values, "add");
      applyParts(n, values);
      drawActor(n, { x, y, scale: s, opacity, flip: a.flip, floating: a.floating, mood: a.mood, label: a.label, tagOpacity: a.label ? EASE.o(clamp((local - 0.4) / 0.35)) : 0 });
    }
    // Actors leaving: they slide off the side they stood nearest.
    for (const x of scene.exits) {
      if (shown.has(x.id)) continue;
      const n = nodes[x.id];
      const p = EASE.i(clamp(local / 0.5));
      if (p >= 1) continue;
      shown.add(x.id);
      const values = {};
      if (x.hold) actionValues(n.actor.actions[x.hold], 1e6, values);
      applyParts(n, values);
      const [ox, oy] = x.to === "pop" ? [0, 0] : offset(x.to);
      drawActor(n, { x: x.x + ox * p, y: x.y + oy * p, scale: x.to === "pop" ? x.scale * (1 - p) : x.scale, opacity: x.to === "pop" ? 1 - p : 1, flip: x.flip, floating: false, mood: x.mood, label: "", tagOpacity: 0 });
    }
    for (const [id, n] of Object.entries(nodes)) if (!shown.has(id)) { n.box.style.display = "none"; n.shadow.style.display = "none"; n.tag.style.display = "none"; }

    // Headline hand-over: the old line lifts away as the new one pops in word by word.
    headNodes.forEach(({ box }, i) => { box.style.opacity = "0"; });
    const cur = headNodes[index];
    const inP = scene.transition === "cut" && !scene.endCard ? 1 : clamp(local / 0.4);
    cur.box.style.opacity = "1";
    cur.box.style.transform = `translateY(${(1 - EASE.o(inP)) * 26 * unit}px)`;
    const step = Math.min(0.09, 0.6 / Math.max(1, cur.wordSpans.length));
    cur.wordSpans.forEach((w, i) => {
      const p = clamp((local - 0.08 - i * step) / 0.28);
      w.style.opacity = String(EASE.o(p));
      w.style.transform = `translateY(${(1 - EASE.back(p)) * 22 * unit}px)`;
    });
    if (prev && local < 0.35 && scene.transition !== "cut") {
      const old = headNodes[index - 1];
      const p = clamp(local / 0.35);
      old.box.style.opacity = String(1 - p);
      old.box.style.transform = `translateY(${-EASE.i(p) * 40 * unit}px)`;
      old.wordSpans.forEach((w) => { w.style.opacity = "1"; w.style.transform = ""; });
    }
    applyCaptions(scene, local);
  };
}
