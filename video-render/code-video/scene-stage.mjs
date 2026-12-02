// The scene stage: renders a compiled storyboard (storyboard.mjs) frame by
// frame as motion graphics.
//
// Every scene is built once from its template, then a single deterministic
// animator sets every element from the current time alone. There are no
// timers, no CSS animations and no randomness, so frame N always looks the
// same and the renderer can screenshot frames in any order.
//
// The brand arrives as CSS custom properties (the page builder's theme:
// --accent, --bg, --ink, --band, --font-head ...) plus embedded @font-face
// rules. Text is only ever set with textContent. External requests are
// blocked by the CSP and by the renderer's route handler.

export const sceneMarkup = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'">
<style>
:root{--accent:#6f00ff;--on-accent:#ffffff;--accent-text:#6f00ff;--bg:#fbf8f1;--bg-alt:#f4eedf;--card:#ffffff;
--ink:#131628;--body:#3a3f55;--muted:#6b7085;--line:#e4e6ee;--band:#131628;--band-ink:#ffffff;--band-body:#c9cbd6;
--font-head:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;--font-body:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;
--w-head:800;--w-body:400;--w-strong:600;--head-scale:1;--radius:12px}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:100%;height:100%;overflow:hidden;background:#000}
#stage{position:relative;width:100%;height:100%;overflow:hidden;font-family:var(--font-body);font-weight:var(--w-body)}
.scene{position:absolute;inset:0;display:none;overflow:hidden;will-change:transform,opacity,clip-path}
.scene.on{display:block}
.tone-dark{background:var(--band);color:var(--band-ink);--fg:var(--band-ink);--fg2:var(--band-body);--hl:var(--accent-on-band,var(--accent));--panel:rgba(255,255,255,.07);--rule:rgba(255,255,255,.16)}
.tone-light{background:var(--bg);color:var(--ink);--fg:var(--ink);--fg2:var(--body);--hl:var(--accent-text);--panel:var(--card);--rule:var(--line)}
.tone-accent{background:var(--accent);color:var(--on-accent);--fg:var(--on-accent);--fg2:var(--on-accent);--hl:var(--on-accent);--panel:rgba(255,255,255,.12);--rule:rgba(255,255,255,.3)}
.fx{position:absolute;inset:-20%;pointer-events:none}
.fx i{position:absolute;border-radius:50%;filter:blur(calc(var(--u)*80px));opacity:.35;background:var(--accent)}
.tone-dark .fx i{opacity:.22;background:color-mix(in srgb,var(--accent) 60%,var(--band))}
.tone-accent .fx i{background:var(--band);opacity:.18}
.tone-light .fx i{opacity:.14}
.grid{position:absolute;inset:0;opacity:.07;background-image:linear-gradient(var(--fg) 1px,transparent 1px),linear-gradient(90deg,var(--fg) 1px,transparent 1px);background-size:calc(var(--u)*90px) calc(var(--u)*90px)}
.content{position:absolute;left:var(--padx);right:var(--padx);top:var(--padtop);bottom:var(--padbottom);display:flex;flex-direction:column;justify-content:center;gap:calc(var(--u)*36px)}
.content.top{justify-content:flex-start}
.head{font-family:var(--font-head);font-weight:var(--w-head);color:var(--fg);line-height:1.04;letter-spacing:-.02em;font-size:calc(var(--u)*112px*var(--head-scale));overflow-wrap:break-word}
.head.mid{font-size:calc(var(--u)*96px*var(--head-scale))}
.head.hook{font-size:calc(var(--u)*136px*var(--head-scale))}
.support{font-size:calc(var(--u)*44px);line-height:1.3;color:var(--fg2);font-weight:var(--w-strong)}
.em{color:var(--hl);background:linear-gradient(transparent 70%,color-mix(in srgb,var(--accent) 35%,transparent) 70%)}
.tone-accent .em{background:linear-gradient(transparent 70%,rgba(0,0,0,.22) 70%)}
.w{display:inline-block;margin-right:.22em}
.big{font-family:var(--font-head);font-weight:var(--w-head);font-size:calc(var(--u)*260px*var(--head-scale));line-height:.95;color:var(--hl);letter-spacing:-.04em}
.label{font-size:calc(var(--u)*50px);font-weight:var(--w-strong);color:var(--fg)}
.list{display:flex;flex-direction:column;gap:calc(var(--u)*26px);list-style:none}
.row{display:flex;align-items:center;gap:calc(var(--u)*28px);font-size:calc(var(--u)*62px);font-weight:var(--w-strong);color:var(--fg);line-height:1.15;position:relative}
.box{flex:none;width:calc(var(--u)*78px);height:calc(var(--u)*78px);border-radius:calc(var(--radius) * .8);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:calc(var(--u)*46px);background:var(--accent);color:var(--on-accent)}
.tone-accent .box{background:var(--on-accent);color:var(--accent)}
.box.n{font-family:var(--font-head)}
.box.x{background:var(--panel);color:var(--fg2);border:calc(var(--u)*3px) solid var(--rule)}
.txt{position:relative}
.strike{position:absolute;left:-2%;top:54%;height:calc(var(--u)*8px);background:var(--hl);border-radius:4px;width:0}
.stat{font-family:var(--font-head);font-weight:var(--w-head);font-size:calc(var(--u)*78px);color:var(--fg);border-left:calc(var(--u)*10px) solid var(--hl);padding-left:calc(var(--u)*28px);line-height:1.1}
.compare{display:grid;grid-template-columns:1fr 1fr;gap:calc(var(--u)*18px)}
.cell{padding:calc(var(--u)*26px);border-radius:var(--radius);font-size:calc(var(--u)*42px);font-weight:var(--w-strong);line-height:1.2}
.cell.l{background:var(--panel);color:var(--fg2);border:calc(var(--u)*3px) solid var(--rule)}
.cell.r{background:var(--accent);color:var(--on-accent)}
.tone-accent .cell.r{background:var(--on-accent);color:var(--accent)}
.ba{position:relative;height:calc(var(--u)*900px);border-radius:var(--radius);overflow:hidden}
.ba .p{position:absolute;inset:0;display:flex;align-items:flex-end;padding:calc(var(--u)*36px);background-size:cover;background-position:center}
.ba .before{background-color:var(--panel);filter:grayscale(1) brightness(.85)}
.ba .after{background-color:var(--accent)}
.tag{font-size:calc(var(--u)*40px);font-weight:800;letter-spacing:.08em;text-transform:uppercase;padding:calc(var(--u)*10px) calc(var(--u)*22px);border-radius:999px;background:var(--band);color:var(--band-ink)}
.after .tag{background:var(--accent);color:var(--on-accent)}
.phone{align-self:center;width:calc(var(--u)*640px);height:calc(var(--u)*1060px);border-radius:calc(var(--u)*86px);background:#0b0c10;padding:calc(var(--u)*26px);box-shadow:0 calc(var(--u)*40px) calc(var(--u)*90px) rgba(0,0,0,.35)}
.screen{width:100%;height:100%;border-radius:calc(var(--u)*62px);background:#f5f6f8;padding:calc(var(--u)*110px) calc(var(--u)*30px) calc(var(--u)*30px);display:flex;flex-direction:column;gap:calc(var(--u)*20px);overflow:hidden}
.bubble{background:#fff;color:#141821;border-radius:calc(var(--u)*30px);padding:calc(var(--u)*26px) calc(var(--u)*30px);font-size:calc(var(--u)*36px);font-weight:600;line-height:1.25;box-shadow:0 calc(var(--u)*6px) calc(var(--u)*18px) rgba(0,0,0,.08);border-left:calc(var(--u)*10px) solid var(--accent)}
.quote{font-family:var(--font-head);font-weight:var(--w-head);font-size:calc(var(--u)*80px*var(--head-scale));line-height:1.12;color:var(--fg)}
.qmark{font-family:Georgia,serif;font-size:calc(var(--u)*300px);line-height:.6;color:var(--hl);height:calc(var(--u)*150px)}
.photo{position:absolute;inset:0;background-size:cover;background-position:center}
.shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,0) 35%,rgba(0,0,0,.78) 100%)}
.split{display:flex;flex-direction:column;align-items:center;text-align:center;gap:calc(var(--u)*30px)}
.half{font-family:var(--font-head);font-weight:var(--w-head);font-size:calc(var(--u)*120px*var(--head-scale));line-height:1;color:var(--fg)}
.half.b{color:var(--hl)}
.end{align-items:center;text-align:center}
.mark{font-family:var(--font-head);font-weight:var(--w-head);font-size:calc(var(--u)*40px);letter-spacing:.14em;text-transform:uppercase;opacity:.9}
.pill{align-self:center;padding:calc(var(--u)*30px) calc(var(--u)*56px);border-radius:999px;background:var(--band);color:var(--band-ink);font-weight:800;font-size:calc(var(--u)*44px)}
#captions{position:absolute;left:8%;right:8%;bottom:var(--capbottom);display:flex;justify-content:center;pointer-events:none;z-index:5}
#captions .cap{background:rgba(10,12,18,.82);color:#fff;border-radius:calc(var(--u)*22px);padding:calc(var(--u)*18px) calc(var(--u)*30px);font-family:var(--font-head);font-weight:800;font-size:calc(var(--u)*54px);line-height:1.2;text-align:center;max-width:100%}
#captions .cw{display:inline-block;margin:0 .2em;opacity:.55}
#captions .cw.now{opacity:1;color:var(--accent);transform:scale(1.04)}
#captions .cw.said{opacity:1}
</style></head><body><div id="stage"></div><div id="captions"></div></body></html>`;

/**
 * Build every scene and install globalThis.seekVideoFrame. Runs inside the
 * page (page.evaluate), so it must not reference anything outside itself.
 */
export async function mountSceneStage({ timeline, theme, images }) {
  const stage = document.getElementById("stage");
  const captionBox = document.getElementById("captions");
  const { width, height, fps } = timeline;
  const unit = Math.min(width, height) / 1080;
  const portrait = height > width;
  const root = document.documentElement.style;
  root.setProperty("--u", String(unit));
  root.setProperty("--padx", `${(portrait ? 0.08 : 0.07) * width}px`);
  root.setProperty("--padtop", `${(portrait ? 0.13 : 0.1) * height}px`);
  root.setProperty("--padbottom", `${(portrait ? 0.24 : 0.18) * height}px`);
  root.setProperty("--capbottom", `${(portrait ? 0.13 : 0.07) * height}px`);
  if (theme?.css) {
    const style = document.createElement("style");
    style.textContent = theme.css;
    document.head.append(style);
  }
  if (theme?.className) document.body.classList.add(...String(theme.className).split(/\s+/).filter(Boolean));

  // ---- helpers ----------------------------------------------------------
  const el = (tag, cls, txt) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (txt !== undefined) node.textContent = txt;
    return node;
  };
  const anim = (node, kind, at, dur = 0.45) => {
    node.dataset.anim = kind;
    node.dataset.at = String(at);
    node.dataset.dur = String(dur);
    return node;
  };
  const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
  /** Headline text with emphasis words wrapped, optionally one span per word. */
  const words = (text, emphasis, perWord) => {
    const wanted = new Set(emphasis.map(norm));
    const frag = document.createDocumentFragment();
    const parts = text.split(/\s+/).filter(Boolean);
    parts.forEach((word, i) => {
      const span = el("span", perWord ? "w" : "", word);
      if (wanted.has(norm(word))) span.classList.add("em");
      frag.append(perWord ? span : span);
      if (!perWord && i < parts.length - 1) frag.append(document.createTextNode(" "));
    });
    return frag;
  };
  const head = (scene, cls = "head", perWord = false) => {
    const h = el("h1", cls);
    h.append(words(scene.headline, scene.emphasis, perWord));
    return h;
  };
  const stagger = (n, from, until) => {
    const span = Math.max(0.2, until - from);
    return Math.min(0.55, span / Math.max(1, n));
  };
  const image = (ref) => (ref && images?.[ref]) || null;

  // ---- templates ----------------------------------------------------------
  const TEMPLATES = {
    kinetic_type(scene, c) {
      const h = head(scene, scene.purpose === "hook" ? "head hook" : "head", true);
      [...h.children].forEach((w, i) => anim(w, "pop", 0.05 + i * Math.min(0.14, (scene.seconds * 0.5) / h.children.length), 0.35));
      c.append(h);
      if (scene.support) c.append(anim(el("p", "support", scene.support), "rise", Math.min(scene.seconds - 0.6, 0.4 + h.children.length * 0.14)));
    },
    headline_support(scene, c) {
      c.append(anim(head(scene), "rise", 0.05, 0.5));
      if (scene.support) c.append(anim(el("p", "support", scene.support), "rise", 0.45));
    },
    big_number(scene, c) {
      c.append(anim(head(scene, "head mid"), "rise", 0.05));
      const big = anim(el("div", "big", scene.stat_value), "count", 0.3, Math.min(1.2, scene.seconds * 0.4));
      big.dataset.value = scene.stat_value;
      c.append(big);
      if (scene.stat_label) c.append(anim(el("p", "label", scene.stat_label), "rise", 0.6));
    },
    stat_stack(scene, c) {
      c.append(anim(head(scene, "head mid"), "rise", 0.05));
      const step = stagger(scene.items.length, 0.4, scene.seconds - 0.6);
      scene.items.forEach((item, i) => c.append(anim(el("div", "stat", item), "slide", 0.4 + i * step)));
    },
    checklist(scene, c) {
      c.append(anim(head(scene, "head mid"), "rise", 0.05));
      const list = el("ul", "list");
      const step = stagger(scene.items.length, 0.45, scene.seconds - 0.5);
      scene.items.forEach((item, i) => {
        const row = anim(el("li", "row"), "rise", 0.45 + i * step, 0.35);
        row.append(anim(el("span", "box", "✓"), "tick", 0.55 + i * step, 0.3), el("span", "", item));
        list.append(row);
      });
      c.append(list);
    },
    steps(scene, c) {
      c.append(anim(head(scene, "head mid"), "rise", 0.05));
      const list = el("ol", "list");
      const step = stagger(scene.items.length, 0.45, scene.seconds - 0.5);
      scene.items.forEach((item, i) => {
        const row = anim(el("li", "row"), "rise", 0.45 + i * step, 0.35);
        row.append(anim(el("span", "box n", String(i + 1)), "pop", 0.45 + i * step, 0.35), el("span", "", item));
        list.append(row);
      });
      c.append(list);
    },
    problem_list(scene, c) {
      c.append(anim(head(scene, "head mid"), "rise", 0.05));
      const list = el("ul", "list");
      const step = stagger(scene.items.length, 0.4, scene.seconds - 0.8);
      scene.items.forEach((item, i) => {
        const row = anim(el("li", "row"), "rise", 0.4 + i * step, 0.3);
        const txt = el("span", "txt", item);
        txt.append(anim(el("span", "strike"), "strike", 0.7 + i * step, 0.3));
        row.append(el("span", "box x", "✕"), txt);
        list.append(row);
      });
      c.append(list);
    },
    compare(scene, c) {
      c.append(anim(head(scene, "head mid"), "rise", 0.05));
      const grid = el("div", "compare");
      const step = stagger(scene.items.length, 0.4, scene.seconds - 0.5);
      scene.items.forEach((item, i) => {
        const [left, right] = item.split("|").map((s) => s.trim());
        grid.append(anim(el("div", "cell l", `✕ ${left ?? ""}`), "slide", 0.4 + i * step, 0.35));
        grid.append(anim(el("div", "cell r", `✓ ${right ?? ""}`), "slideR", 0.55 + i * step, 0.35));
      });
      c.append(grid);
    },
    before_after(scene, c) {
      c.classList.add("top");
      c.append(anim(head(scene, "head mid"), "rise", 0.05));
      const ba = el("div", "ba");
      const before = el("div", "p before");
      const after = anim(el("div", "p after"), "wipe", Math.max(0.6, scene.seconds * 0.35), 0.6);
      const photo = image(scene.proof_ref);
      if (photo) { before.style.backgroundImage = `url("${photo}")`; after.style.backgroundImage = `url("${photo}")`; }
      before.append(el("span", "tag", scene.items[0] ?? "Before"));
      after.append(el("span", "tag", scene.items[1] ?? "After"));
      ba.append(before, after);
      c.append(ba);
    },
    phone_screen(scene, c) {
      c.classList.add("top");
      c.append(anim(head(scene, "head mid"), "rise", 0.05));
      const phone = anim(el("div", "phone"), "rise", 0.15, 0.5);
      const screen = el("div", "screen");
      const step = stagger(scene.items.length, 0.6, scene.seconds - 0.5);
      scene.items.forEach((item, i) => screen.append(anim(el("div", "bubble", item), "pop", 0.6 + i * step, 0.3)));
      phone.append(screen);
      c.append(phone);
    },
    quote(scene, c) {
      c.append(anim(el("div", "qmark", "“"), "pop", 0.05, 0.4));
      const q = el("p", "quote");
      q.append(words(scene.headline, scene.emphasis, true));
      [...q.children].forEach((w, i) => anim(w, "fade", 0.25 + i * Math.min(0.08, (scene.seconds * 0.5) / q.children.length), 0.3));
      c.append(q);
      if (scene.support) c.append(anim(el("p", "support", scene.support), "rise", Math.min(scene.seconds - 0.6, 1.2)));
    },
    proof_photo(scene, c, node) {
      const photo = image(scene.proof_ref);
      if (photo) {
        const p = anim(el("div", "photo"), "kenburns", 0, scene.seconds);
        p.style.backgroundImage = `url("${photo}")`;
        node.insertBefore(p, c);
        node.insertBefore(el("div", "shade"), c);
        node.classList.remove("tone-light", "tone-accent");
        node.classList.add("tone-dark");
      }
      if (photo) c.style.justifyContent = "flex-end";
      if (scene.headline) c.append(anim(head(scene, "head mid"), "rise", 0.3));
      if (scene.support) c.append(anim(el("p", "support", scene.support), "rise", 0.6));
    },
    split_reveal(scene, c) {
      const parts = scene.headline.split(/\s+/);
      const cut = Math.ceil(parts.length / 2);
      const box = el("div", "split");
      box.append(anim(el("div", "half a", parts.slice(0, cut).join(" ")), "fromLeft", 0.05, 0.45));
      if (scene.support) box.append(anim(el("p", "support", scene.support), "pop", 0.55, 0.4));
      box.append(anim(el("div", "half b", parts.slice(cut).join(" ")), "fromRight", 0.25, 0.45));
      c.append(box);
    },
    logo_end_card(scene, c) {
      c.classList.add("end");
      c.append(anim(el("div", "mark", theme?.businessName ?? ""), "rise", 0.05));
      c.append(anim(head(scene, "head mid"), "pop", 0.25, 0.45));
      if (scene.support) c.append(anim(el("p", "support", scene.support), "rise", 0.6));
      if (theme?.ctaLine) c.append(anim(el("div", "pill", theme.ctaLine), "pulse", 0.9, Math.max(0.5, scene.seconds - 0.9)));
    },
  };

  // ---- build --------------------------------------------------------------
  const sceneNodes = timeline.scenes.map((scene) => {
    const node = el("section", `scene tone-${scene.tone}`);
    node.dataset.index = String(scene.index);
    const fx = el("div", "fx");
    // Two soft accent blobs placed by scene index: varied, but deterministic.
    for (let b = 0; b < 2; b += 1) {
      const blob = el("i");
      const size = (0.55 + 0.2 * ((scene.index + b) % 3)) * Math.max(width, height);
      blob.style.width = `${size}px`;
      blob.style.height = `${size}px`;
      blob.style.left = `${(b ? 55 : -10) + ((scene.index * 17) % 30)}%`;
      blob.style.top = `${(b ? 50 : -15) + ((scene.index * 23) % 25)}%`;
      fx.append(blob);
    }
    node.append(fx);
    if (scene.tone === "dark") node.append(el("div", "grid"));
    const content = el("div", "content");
    node.append(content);
    TEMPLATES[scene.template](scene, content, node);
    stage.append(node);
    return node;
  });

  await document.fonts.ready;
  await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));

  // Shrink any headline that overflows its box. Measured once, after fonts.
  // What still overflows, or had to shrink hard, is reported for QA.
  const issues = [];
  for (const node of sceneNodes) {
    node.classList.add("on");
    const content = node.querySelector(".content");
    for (const textNode of node.querySelectorAll(".head,.big,.half,.quote,.row,.stat,.cell")) {
      let size = parseFloat(getComputedStyle(textNode).fontSize);
      let guard = 0;
      const original = size;
      while ((textNode.scrollWidth > textNode.clientWidth + 1 || content.scrollHeight > content.clientHeight + 1) && guard < 40) {
        size *= 0.94;
        textNode.style.fontSize = `${size}px`;
        guard += 1;
      }
      const scene = Number(node.dataset.index) + 1;
      if (textNode.scrollWidth > textNode.clientWidth + 1 || content.scrollHeight > content.clientHeight + 1) {
        issues.push({ scene, kind: "overflow", text: textNode.textContent.slice(0, 80) });
      } else if (size < original * 0.6) {
        issues.push({ scene, kind: "shrunk", text: textNode.textContent.slice(0, 80), scale: +(size / original).toFixed(2) });
      }
    }
    node.classList.remove("on");
  }
  globalThis.stageIssues = issues;

  // ---- animation --------------------------------------------------------
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);
  const backOut = (x) => { const s = 1.7; const y = x - 1; return y * y * ((s + 1) * y + s) + 1; };
  const countText = (target, p) => {
    const m = /^(\D*)([\d,. ]*\d)(.*)$/.exec(target);
    if (!m) return target;
    const raw = m[2].replace(/[, ]/g, "");
    const value = Number(raw);
    if (!Number.isFinite(value)) return target;
    const decimals = (raw.split(".")[1] ?? "").length;
    const now = value * easeOut(p);
    const grouped = now.toFixed(decimals).replace(/\B(?=(\d{3})+(?!\d))/g, m[2].includes(" ") ? " " : ",");
    return `${m[1]}${grouped}${m[3]}`;
  };

  function applyElement(node, t) {
    const kind = node.dataset.anim;
    const p = clamp((t - Number(node.dataset.at)) / Number(node.dataset.dur));
    const e = easeOut(p);
    const s = node.style;
    switch (kind) {
      case "rise": s.opacity = String(e); s.transform = `translateY(${(1 - e) * 60 * unit}px)`; break;
      case "fade": s.opacity = String(e); break;
      case "pop": s.opacity = String(clamp(p * 2)); s.transform = `scale(${0.6 + 0.4 * backOut(p)})`; break;
      case "slide": s.opacity = String(e); s.transform = `translateX(${(e - 1) * 120 * unit}px)`; break;
      case "slideR": s.opacity = String(e); s.transform = `translateX(${(1 - e) * 120 * unit}px)`; break;
      case "fromLeft": s.opacity = String(e); s.transform = `translateX(${(e - 1) * 0.6 * width}px)`; break;
      case "fromRight": s.opacity = String(e); s.transform = `translateX(${(1 - e) * 0.6 * width}px)`; break;
      case "tick": s.transform = `scale(${backOut(p)})`; s.opacity = String(clamp(p * 3)); break;
      case "strike": s.width = `${e * 104}%`; break;
      case "wipe": s.clipPath = `inset(0 0 0 ${(1 - e) * 100}%)`; break;
      case "count": s.opacity = String(clamp(p * 4)); node.textContent = countText(node.dataset.value, p); break;
      case "kenburns": s.transform = `scale(${1.04 + 0.08 * p}) translate(${-1.5 * p}%, ${-1 * p}%)`; break;
      case "pulse": {
        const shown = clamp((t - Number(node.dataset.at)) / 0.35);
        s.opacity = String(easeOut(shown));
        s.transform = `scale(${1 + 0.04 * Math.sin(Math.max(0, t - Number(node.dataset.at)) * Math.PI * 2 / 1.2)})`;
        break;
      }
      default: break;
    }
  }

  function applyScene(index, t) {
    for (const node of sceneNodes[index].querySelectorAll("[data-anim]")) applyElement(node, t);
    // The backdrop drifts slowly for life without drawing the eye.
    const blobs = sceneNodes[index].querySelectorAll(".fx i");
    blobs.forEach((blob, b) => { blob.style.transform = `translate(${Math.sin(t * 0.6 + b) * 30 * unit}px, ${Math.cos(t * 0.5 + b) * 30 * unit}px)`; });
  }

  function applyTransition(node, kind, p) {
    const e = easeOut(clamp(p));
    const s = node.style;
    s.opacity = ""; s.transform = ""; s.clipPath = ""; s.filter = "";
    if (p >= 1) return;
    switch (kind) {
      case "fade": s.opacity = String(e); break;
      case "slide_left": s.transform = `translateX(${(1 - e) * 100}%)`; break;
      case "slide_up": s.transform = `translateY(${(1 - e) * 100}%)`; break;
      case "mask_wipe": s.clipPath = `circle(${e * 120}% at 50% 50%)`; break;
      case "zoom_through": s.opacity = String(e); s.transform = `scale(${1.35 - 0.35 * e})`; break;
      case "whip": s.transform = `translateX(${(e - 1) * 110}%)`; s.filter = `blur(${(1 - e) * 24 * unit}px)`; break;
      default: break;
    }
  }

  // ---- captions -----------------------------------------------------------
  const phrases = timeline.scenes.map((scene) => {
    const out = [];
    let current = [];
    for (const word of scene.words) {
      current.push(word);
      if (current.length >= 4 || /[.,!?;:]$/.test(word.text)) { out.push(current); current = []; }
    }
    if (current.length) out.push(current);
    return out;
  });
  let captionKey = "";
  function applyCaptions(scene, t) {
    if (timeline.captions === "none" || !scene) { captionBox.replaceChildren(); captionKey = ""; return; }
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
      const now = t >= w.at && t < w.end;
      span.classList.toggle("now", timeline.captions === "word_highlight" && now);
      span.classList.toggle("said", t >= w.at);
    });
  }

  // ---- seek ---------------------------------------------------------------
  globalThis.seekVideoFrame = async (frame) => {
    if (frame < 0 || frame >= timeline.totalFrames) throw new Error("Frame is outside the video.");
    const index = timeline.scenes.findIndex((scene) => frame < scene.end);
    const scene = timeline.scenes[index];
    const local = (frame - scene.start) / fps;
    const inTransition = index > 0 && scene.transition !== "cut" && frame - scene.start < timeline.transitionFrames;
    sceneNodes.forEach((node, i) => {
      const visible = i === index || (inTransition && i === index - 1);
      node.classList.toggle("on", visible);
      node.style.zIndex = i === index ? "2" : "1";
    });
    if (inTransition) {
      const previous = timeline.scenes[index - 1];
      applyScene(index - 1, previous.seconds);
      applyTransition(sceneNodes[index - 1], "none", 1);
    }
    applyScene(index, local);
    applyTransition(sceneNodes[index], scene.transition, (frame - scene.start) / timeline.transitionFrames);
    applyCaptions(scene, local);
  };
}
