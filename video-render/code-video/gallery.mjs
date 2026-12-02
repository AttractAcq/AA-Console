// A contact sheet of the illustration library, for checking drawings by eye.
//
// Usage: node gallery.mjs OUT.png [ACCENT] [PROGRESS]
// PROGRESS (0..1) poses every asset partway through its first action.
// CHROME_PATH may point at an installed Chrome.

import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { ASSETS, buildActor } from "./illustrations.mjs";
import { PALETTE_CSS } from "./palette.mjs";

const [out, accent = "#6f00ff", progress] = process.argv.slice(2);
if (!out) throw new Error("Usage: node gallery.mjs OUT.png [ACCENT] [PROGRESS]");

const cells = Object.keys(ASSETS).map((id) => {
  const actor = buildActor({ id, asset: id, look: id === "person" ? "hard_hat" : undefined, trend: "up" });
  return { id, actor, first: Object.keys(ASSETS[id].actions ?? {})[0] ?? null };
});
const html = `<!doctype html><html><head><meta charset="utf-8"><style>${PALETTE_CSS}
:root{--accent:${accent};--font-head:system-ui,-apple-system,Arial,sans-serif}
body{margin:0;background:#eceef2;font:14px system-ui;display:grid;grid-template-columns:repeat(8,220px);gap:10px;padding:10px}
figure{margin:0;background:#f6f7f9;border-radius:10px;height:230px;display:flex;flex-direction:column;align-items:center;justify-content:center}
svg{width:190px;height:180px}figcaption{color:#555;margin-top:4px}</style></head><body>
${cells.map((c) => `<figure><svg viewBox="0 0 ${c.actor.w} ${c.actor.h}" data-id="${c.id}">${c.actor.svg}</svg><figcaption>${c.id}${c.first ? ` · ${c.first}` : ""}</figcaption></figure>`).join("")}
</body></html>`;

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
try {
  const page = await browser.newPage({ viewport: { width: 1860, height: 1500 }, deviceScaleFactor: 1 });
  await page.setContent(html);
  await page.evaluate(({ cells, progress }) => {
    // Show the neutral mood; optionally pose each asset mid-action.
    for (const node of document.querySelectorAll("[data-mood]")) node.style.display = node.dataset.mood === "neutral" ? "" : "none";
    if (progress === null) return;
    const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
    for (const c of cells) {
      const svg = document.querySelector(`svg[data-id="${c.id}"]`);
      const action = c.first && c.actor.actions[c.first];
      if (!action) continue;
      const values = {};
      for (const t of action.tracks) {
        const keys = t.k;
        let v = keys[0][1];
        for (let i = 1; i < keys.length; i += 1) {
          if (progress <= keys[i][0]) { const [t0, v0] = keys[i - 1]; const [t1, v1] = keys[i]; const f = t1 > t0 ? ease((progress - t0) / (t1 - t0)) : 1; v = v0 + (v1 - v0) * f; break; }
          v = keys[i][1];
        }
        (values[t.p] ??= {})[t.prop] = v;
      }
      for (const [p, props] of Object.entries(values)) {
        const node = p ? svg.querySelector(`[data-p="${p}"]`) : null;
        if (p && !node) continue;
        const [ox, oy] = c.actor.origins[p] ?? [c.actor.w / 2, c.actor.h / 2];
        const target = node ?? svg;
        if ("o" in props) target.style.opacity = String(props.o);
        if ("draw" in props) target.querySelectorAll(".dr").forEach((d) => { d.style.strokeDasharray = "1"; d.style.strokeDashoffset = String(1 - props.draw); });
        if (node) node.setAttribute("transform", `translate(${props.tx ?? 0} ${props.ty ?? 0}) translate(${ox} ${oy}) rotate(${props.r ?? 0}) scale(${(props.s ?? 1) * (props.sx ?? 1)} ${(props.s ?? 1) * (props.sy ?? 1)}) translate(${-ox} ${-oy})`);
      }
    }
  }, { cells: cells.map((c) => ({ id: c.id, actor: c.actor, first: c.first })), progress: progress === undefined ? null : Number(progress) });
  await writeFile(out, await page.screenshot({ fullPage: true }));
  console.log(out);
} finally {
  await browser.close();
}
