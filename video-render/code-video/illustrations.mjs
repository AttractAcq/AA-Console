// The illustration library: flat 2D drawings the story stage animates.
//
// Every asset is code, owned outright and drawn in one house style: flat
// shapes for objects and places, ink-line doodles for people and animals.
// Colours come from CSS custom properties, so every drawing takes on the
// client's brand accent and the stage's palette.
//
// An asset is data, not behaviour:
//   w, h      its drawing box
//   anchor    "bottom" (stands on the ground) or "center" (floats)
//   svg(o)    the drawing; animated pieces are <g data-p="name">
//   origins   the pivot of each animated part, in drawing units
//   actions   what it can do: { dur, loop?, tracks: [{ p, prop, k, e }] }
//   idle      a gentle loop that always runs, so nothing is ever frozen
//
// A track moves one part (p, "" for the whole drawing) on one property:
// r (degrees), tx, ty, s, sx, sy, o (opacity) or draw (0..1 of every
// pathLength="1" stroke in the part). k is [[progress, value], ...] and e the
// easing: io, o, i, l, back, bounce. The stage evaluates tracks from time
// alone, so every frame is exact and repeatable.

const g = (p, body, extra = "") => `<g data-p="${p}"${extra}>${body}</g>`;
const k = (...pairs) => pairs;
const track = (p, prop, keys, e = "io") => ({ p, prop, k: keys, e });
const ink = 'stroke="var(--ink)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"';
const MOODS = ["neutral", "happy", "sad", "worried", "surprised", "thinking", "angry"];

// ---------------------------------------------------------------------------
// People and animals: ink doodles with rigs
// ---------------------------------------------------------------------------

const LOOKS = {
  plain: "",
  hard_hat: `<path d="M60 92 Q62 40 100 38 Q138 40 140 92 Z" fill="var(--gold)"/><rect x="50" y="88" width="100" height="12" rx="6" fill="var(--gold2)"/><path d="M94 40 h12 v30 h-12 z" fill="var(--gold2)" opacity=".5"/>`,
  cap: `<path d="M64 84 Q66 44 100 42 Q134 44 136 84 Z" fill="var(--acc)"/><path d="M128 80 h40 a8 8 0 0 1 0 12 h-44 z" fill="var(--acc2)"/>`,
  glasses: `<g fill="none" stroke="var(--ink)" stroke-width="4"><circle cx="86" cy="122" r="12"/><circle cx="114" cy="122" r="12"/><path d="M98 122 h4"/></g>`,
  tie: `<path d="M100 214 l10 10 -6 46 -4 6 -4 -6 -6 -46 z" fill="var(--acc)"/>`,
  hair_bun: `<circle cx="100" cy="38" r="16" fill="var(--ink)"/><path d="M64 90 Q66 52 100 50 Q134 52 136 90 Q118 70 100 70 Q82 70 64 90 Z" fill="var(--ink)"/>`,
  beanie: `<path d="M62 92 Q62 44 100 42 Q138 44 138 92 Z" fill="var(--red)"/><rect x="58" y="84" width="84" height="14" rx="7" fill="var(--red2)"/><circle cx="100" cy="38" r="9" fill="var(--red2)"/>`,
};

const FACE = `
  <g data-mood="neutral"><circle cx="88" cy="122" r="4.5" fill="var(--ink)"/><circle cx="112" cy="122" r="4.5" fill="var(--ink)"/><path d="M92 150 h16" fill="none" ${ink}/></g>
  <g data-mood="happy"><path d="M83 122 q5 -6 10 0 M107 122 q5 -6 10 0" fill="none" ${ink}/><path d="M86 144 Q100 162 114 144" fill="none" ${ink}/></g>
  <g data-mood="sad"><circle cx="88" cy="124" r="4.5" fill="var(--ink)"/><circle cx="112" cy="124" r="4.5" fill="var(--ink)"/><path d="M80 110 l12 -5 M120 110 l-12 -5" fill="none" ${ink}/><path d="M88 158 Q100 146 112 158" fill="none" ${ink}/></g>
  <g data-mood="worried"><circle cx="88" cy="124" r="4.5" fill="var(--ink)"/><circle cx="112" cy="124" r="4.5" fill="var(--ink)"/><path d="M80 104 l12 6 M120 104 l-12 6" fill="none" ${ink}/><path d="M86 154 q4 -5 8 0 t8 0 t8 0" fill="none" ${ink}/></g>
  <g data-mood="surprised"><circle cx="88" cy="120" r="6" fill="var(--ink)"/><circle cx="112" cy="120" r="6" fill="var(--ink)"/><path d="M80 102 q8 -6 16 0 M104 102 q8 -6 16 0" fill="none" ${ink}/><ellipse cx="100" cy="152" rx="7" ry="9" fill="var(--ink)"/></g>
  <g data-mood="thinking"><circle cx="90" cy="120" r="4.5" fill="var(--ink)"/><circle cx="114" cy="118" r="4.5" fill="var(--ink)"/><path d="M82 106 l14 2 M106 102 l14 -2" fill="none" ${ink}/><path d="M92 152 l18 -4" fill="none" ${ink}/></g>
  <g data-mood="angry"><circle cx="88" cy="126" r="4.5" fill="var(--ink)"/><circle cx="112" cy="126" r="4.5" fill="var(--ink)"/><path d="M78 108 l16 8 M122 108 l-16 8" fill="none" ${ink}/><path d="M88 156 Q100 148 112 156" fill="none" ${ink}/></g>`;

const BODY_FILL = { paper: "var(--paper)", accent: "var(--acc3)", warm: "var(--gold3)", cool: "var(--sky3)", mint: "var(--money3)" };

const person = {
  kind: "character",
  w: 200, h: 440, anchor: "bottom",
  looks: Object.keys(LOOKS),
  colors: Object.keys(BODY_FILL),
  moods: MOODS,
  svg: (o = {}) => g("rig", [
    g("legL", `<path d="M86 322 Q84 380 80 432 h-14" fill="none" ${ink}/>`),
    g("legR", `<path d="M114 322 Q116 380 120 432 h14" fill="none" ${ink}/>`),
    g("body", `<rect x="60" y="58" width="80" height="276" rx="40" fill="${BODY_FILL[o.color] ?? BODY_FILL.paper}" ${ink}/>${LOOKS[o.look] ?? ""}${FACE}`),
    g("armL", `<path d="M66 200 Q50 240 36 288" fill="none" ${ink}/>`),
    g("armR", `<path d="M134 200 Q150 240 164 288" fill="none" ${ink}/>`),
  ].join("")),
  origins: { rig: [100, 440], body: [100, 334], legL: [86, 322], legR: [114, 322], armL: [66, 200], armR: [134, 200] },
  actions: {
    wave: { dur: 1.2, loop: true, tracks: [track("armR", "r", k([0, -128], [0.25, -158], [0.5, -122], [0.75, -158], [1, -128]))] },
    point: { dur: 0.45, tracks: [track("armR", "r", k([0, 0], [1, -82]), "back")] },
    walk: { dur: 0.7, loop: true, tracks: [
      track("legL", "r", k([0, 16], [0.5, -16], [1, 16])), track("legR", "r", k([0, -16], [0.5, 16], [1, -16])),
      track("armL", "r", k([0, -14], [0.5, 14], [1, -14])), track("armR", "r", k([0, 14], [0.5, -14], [1, 14])),
      track("rig", "ty", k([0, 0], [0.25, -7], [0.5, 0], [0.75, -7], [1, 0])),
    ] },
    run: { dur: 0.42, loop: true, tracks: [
      track("legL", "r", k([0, 28], [0.5, -28], [1, 28])), track("legR", "r", k([0, -28], [0.5, 28], [1, -28])),
      track("armL", "r", k([0, -30], [0.5, 30], [1, -30])), track("armR", "r", k([0, 30], [0.5, -30], [1, 30])),
      track("rig", "ty", k([0, 0], [0.25, -12], [0.5, 0], [0.75, -12], [1, 0])), track("rig", "r", k([0, 6], [1, 6]), "l"),
    ] },
    jump: { dur: 0.8, tracks: [
      track("rig", "ty", k([0, 0], [0.15, 6], [0.5, -90], [0.85, 0], [1, 0])),
      track("body", "sy", k([0, 1], [0.15, 0.9], [0.35, 1.06], [0.85, 0.92], [1, 1])),
      track("armL", "r", k([0, 0], [0.5, 120], [1, 0])), track("armR", "r", k([0, 0], [0.5, -120], [1, 0])),
    ] },
    celebrate: { dur: 0.8, loop: true, tracks: [
      track("armL", "r", k([0, 150], [0.5, 128], [1, 150])), track("armR", "r", k([0, -150], [0.5, -128], [1, -150])),
      track("rig", "ty", k([0, 0], [0.5, -26], [1, 0])),
    ] },
    shrug: { dur: 0.5, tracks: [track("armL", "r", k([0, 0], [1, 72]), "back"), track("armR", "r", k([0, 0], [1, -72]), "back"), track("body", "ty", k([0, 0], [1, -6]))] },
    droop: { dur: 0.8, tracks: [track("body", "sy", k([0, 1], [1, 0.93])), track("armL", "r", k([0, 0], [1, -10])), track("armR", "r", k([0, 0], [1, 10])), track("rig", "r", k([0, 0], [1, -4]))] },
    think: { dur: 0.6, tracks: [track("armR", "r", k([0, 0], [1, -142]), "back")] },
    present: { dur: 0.6, tracks: [track("armL", "r", k([0, 0], [1, 62]), "back"), track("armR", "r", k([0, 0], [1, -62]), "back")] },
    shake_head: { dur: 0.7, tracks: [track("body", "r", k([0, 0], [0.2, -6], [0.4, 6], [0.6, -6], [0.8, 6], [1, 0]))] },
    nod: { dur: 0.7, tracks: [track("body", "ty", k([0, 0], [0.25, 6], [0.5, 0], [0.75, 6], [1, 0]))] },
  },
  idle: { period: 3.2, tracks: [track("body", "sy", k([0, 1], [0.5, 1.012], [1, 1])), track("armL", "r", k([0, 0], [0.5, 3], [1, 0])), track("armR", "r", k([0, 0], [0.5, -3], [1, 0]))] },
};

const dog = {
  kind: "animal",
  w: 280, h: 210, anchor: "bottom",
  moods: ["neutral", "happy", "sad"],
  svg: () => g("rig", [
    g("tail", `<path d="M232 96 Q262 70 258 44" fill="none" ${ink}/>`),
    `<path d="M70 142 v62 h12 M98 150 v54 h12 M190 150 v54 h12 M216 142 v62 h12" fill="none" ${ink}/>`,
    g("body", `<path d="M60 96 Q66 70 110 72 H200 Q238 74 238 110 Q236 152 196 156 H98 Q60 154 60 120 Z" fill="var(--paper)" ${ink}/><path d="M118 100 q24 -10 50 0" fill="none" stroke="var(--gold2)" stroke-width="10" stroke-linecap="round" opacity=".55"/>`),
    g("head", `<path d="M14 64 Q16 24 58 22 Q96 24 98 62 Q96 100 58 102 Q18 100 14 64 Z" fill="var(--paper)" ${ink}/><path d="M34 30 Q18 10 10 30 Q8 54 26 56" fill="var(--gold2)" ${ink}/><path d="M78 30 Q96 10 104 30 Q106 54 88 56" fill="var(--gold2)" ${ink}/><ellipse cx="56" cy="78" rx="9" ry="7" fill="var(--ink)"/><g data-mood="neutral"><circle cx="42" cy="56" r="4.5" fill="var(--ink)"/><circle cx="70" cy="56" r="4.5" fill="var(--ink)"/></g><g data-mood="happy"><path d="M36 56 q6 -6 12 0 M64 56 q6 -6 12 0" fill="none" ${ink}/><path d="M48 90 q8 10 16 0" fill="var(--red)" stroke="var(--ink)" stroke-width="4"/></g><g data-mood="sad"><circle cx="42" cy="58" r="4.5" fill="var(--ink)"/><circle cx="70" cy="58" r="4.5" fill="var(--ink)"/><path d="M34 46 l12 -4 M78 46 l-12 -4" fill="none" ${ink}/></g>`),
  ].join("")),
  origins: { rig: [140, 210], tail: [232, 96], head: [58, 96], body: [150, 150] },
  actions: {
    wag: { dur: 0.35, loop: true, tracks: [track("tail", "r", k([0, -18], [0.5, 18], [1, -18]))] },
    bark: { dur: 0.5, loop: true, tracks: [track("head", "r", k([0, 0], [0.3, -10], [0.6, 0], [1, 0])), track("head", "ty", k([0, 0], [0.3, -6], [0.6, 0], [1, 0]))] },
    walk: { dur: 0.6, loop: true, tracks: [track("rig", "ty", k([0, 0], [0.5, -6], [1, 0])), track("tail", "r", k([0, -14], [0.5, 14], [1, -14]))] },
    jump: { dur: 0.7, tracks: [track("rig", "ty", k([0, 0], [0.5, -70], [1, 0])), track("rig", "r", k([0, 0], [0.4, -8], [1, 0]))] },
    droop: { dur: 0.6, tracks: [track("head", "r", k([0, 0], [1, 14])), track("tail", "r", k([0, 0], [1, 60]))] },
  },
  idle: { period: 1.6, tracks: [track("tail", "r", k([0, -6], [0.5, 6], [1, -6])), track("head", "r", k([0, 0], [0.5, -2], [1, 0]))] },
};

const bird = {
  kind: "animal",
  w: 180, h: 160, anchor: "center",
  moods: ["neutral", "happy"],
  svg: () => g("rig", [
    `<path d="M70 132 v18 M92 132 v18 M62 150 h16 M84 150 h16" fill="none" stroke="var(--orange)" stroke-width="5" stroke-linecap="round"/>`,
    `<path d="M26 96 L4 112 L14 82 Z" fill="var(--acc2)" stroke="var(--ink)" stroke-width="4" stroke-linejoin="round"/>`,
    g("body", `<path d="M24 92 Q24 52 66 44 Q86 14 118 22 Q150 32 146 66 Q144 120 92 134 Q30 140 24 92 Z" fill="var(--acc3)" ${ink}/><path d="M60 112 Q90 126 124 104" fill="none" stroke="var(--paper)" stroke-width="10" stroke-linecap="round" opacity=".8"/><circle cx="122" cy="52" r="5" fill="var(--ink)"/><path d="M144 56 l28 8 -28 10 z" fill="var(--gold)" stroke="var(--ink)" stroke-width="4" stroke-linejoin="round"/>`),
    g("wing", `<path d="M54 78 Q78 56 108 72 Q96 104 54 78 Z" fill="var(--acc)" ${ink}/>`),
  ].join("")),
  origins: { rig: [90, 80], wing: [60, 78], body: [86, 90] },
  actions: {
    fly: { dur: 0.36, loop: true, tracks: [track("wing", "r", k([0, 0], [0.5, -48], [1, 0])), track("rig", "ty", k([0, 0], [0.5, -8], [1, 0]))] },
    chirp: { dur: 0.6, loop: true, tracks: [track("body", "r", k([0, 0], [0.3, -8], [0.6, 0], [1, 0]))] },
    hop: { dur: 0.5, loop: true, tracks: [track("rig", "ty", k([0, 0], [0.5, -24], [1, 0]))] },
  },
  idle: { period: 2, tracks: [track("wing", "r", k([0, 0], [0.5, -6], [1, 0]))] },
};

// ---------------------------------------------------------------------------
// Places
// ---------------------------------------------------------------------------

const house = {
  kind: "place", w: 360, h: 330, anchor: "bottom",
  svg: () => [
    g("walls", `<rect x="44" y="150" width="272" height="180" fill="var(--n1)"/><rect x="230" y="150" width="86" height="180" fill="var(--n2)"/>
      <rect x="150" y="226" width="60" height="104" rx="4" fill="var(--wood)"/><circle cx="198" cy="282" r="4" fill="var(--wood2)"/>
      <rect x="74" y="190" width="56" height="52" rx="4" fill="var(--sky)"/><rect x="240" y="190" width="56" height="52" rx="4" fill="var(--sky2)"/>
      <path d="M102 190 v52 M74 216 h56 M268 190 v52 M240 216 h56" stroke="var(--paper)" stroke-width="5"/>`),
    g("lights", `<rect x="74" y="190" width="56" height="52" rx="4" fill="var(--gold)"/><rect x="240" y="190" width="56" height="52" rx="4" fill="var(--gold)"/><path d="M102 190 v52 M74 216 h56 M268 190 v52 M240 216 h56" stroke="var(--gold3)" stroke-width="5"/>`, ' opacity="0"'),
    g("roof", `<rect x="256" y="62" width="30" height="60" fill="var(--n4)"/><path d="M20 160 L180 40 L340 160 Z" fill="var(--acc)"/><path d="M180 40 L340 160 H290 Z" fill="var(--acc2)"/>`),
  ].join(""),
  origins: { walls: [180, 330], roof: [180, 160], lights: [180, 216] },
  actions: {
    build: { dur: 1.1, tracks: [track("walls", "sy", k([0, 0], [0.55, 1]), "back"), track("roof", "ty", k([0, -260], [0.5, -260], [1, 0]), "bounce"), track("roof", "o", k([0, 0], [0.5, 0], [0.55, 1]), "l")] },
    lights_on: { dur: 0.5, tracks: [track("lights", "o", k([0, 0], [1, 1]))] },
    shake: { dur: 0.5, tracks: [track("", "r", k([0, 0], [0.2, -3], [0.4, 3], [0.6, -2], [0.8, 2], [1, 0]))] },
  },
};

const building = {
  kind: "place", w: 440, h: 340, anchor: "bottom",
  svg: () => {
    const cols = [0, 1, 2, 3, 4].map((i) => {
      const x = 74 + i * 66;
      return `<rect x="${x}" y="126" width="34" height="168" fill="var(--n1)"/><rect x="${x + 22}" y="126" width="12" height="168" fill="var(--n2)"/><rect x="${x - 6}" y="118" width="46" height="12" fill="var(--n2)"/><rect x="${x - 6}" y="290" width="46" height="10" fill="var(--n2)"/>`;
    }).join("");
    return [
      `<rect x="24" y="300" width="392" height="20" fill="var(--n3)"/><rect x="8" y="318" width="424" height="22" fill="var(--n4)"/>`,
      `<rect x="54" y="126" width="332" height="168" fill="var(--n3)"/>`,
      g("windows", `<rect x="148" y="160" width="24" height="44" fill="var(--n5)"/><rect x="214" y="160" width="24" height="44" fill="var(--n5)"/><rect x="280" y="160" width="24" height="44" fill="var(--n5)"/><path d="M204 294 v-58 a16 16 0 0 1 32 0 v58 z" fill="var(--n6)"/>`),
      cols,
      g("pediment", `<rect x="40" y="96" width="360" height="24" fill="var(--n2)"/><path d="M40 98 L220 22 L400 98 Z" fill="var(--n2)"/><path d="M80 92 L220 38 L360 92 Z" fill="var(--n3)"/>`),
    ].join("");
  },
  origins: { pediment: [220, 98], windows: [220, 230] },
  actions: {
    rise: { dur: 0.9, tracks: [track("", "sy", k([0, 0], [1, 1]), "back")] },
    shake: { dur: 0.6, loop: true, tracks: [track("", "r", k([0, 0], [0.25, -1.5], [0.75, 1.5], [1, 0]))] },
    crumble: { dur: 1.2, tracks: [track("pediment", "r", k([0, 0], [1, -14]), "bounce"), track("pediment", "ty", k([0, 0], [1, 40]), "bounce"), track("", "sy", k([0, 1], [1, 0.9]))] },
  },
};

const shop = {
  kind: "place", w: 360, h: 320, anchor: "bottom",
  svg: () => {
    const stripes = [0, 1, 2, 3, 4, 5].map((i) => `<path d="M${30 + i * 50} 96 h50 v30 a25 25 0 0 1 -50 0 z" fill="${i % 2 ? "var(--paper)" : "var(--acc)"}"/>`).join("");
    return [
      `<rect x="40" y="110" width="280" height="210" fill="var(--n1)"/><rect x="40" y="56" width="280" height="44" rx="6" fill="var(--n6)"/>`,
      `<rect x="62" y="162" width="130" height="100" rx="6" fill="var(--sky)"/><path d="M70 250 l40 -40 30 30 20 -20 22 30" fill="var(--sky2)"/>`,
      `<rect x="214" y="168" width="82" height="152" rx="4" fill="var(--wood)"/>`,
      g("sign", `<rect x="226" y="190" width="58" height="28" rx="6" fill="var(--paper)"/><rect x="236" y="200" width="38" height="8" rx="4" fill="var(--money)"/>`),
      g("awning", stripes),
    ].join("");
  },
  origins: { sign: [255, 190], awning: [180, 96] },
  actions: {
    open: { dur: 0.6, tracks: [track("sign", "sx", k([0, -1], [0.5, 0], [1, 1]))] },
    busy: { dur: 0.8, loop: true, tracks: [track("awning", "sy", k([0, 1], [0.5, 1.06], [1, 1]))] },
  },
};

// ---------------------------------------------------------------------------
// Trades and work
// ---------------------------------------------------------------------------

const wheel = (cx, name) => g(name, `<circle cx="${cx}" cy="176" r="26" fill="var(--n6)"/><circle cx="${cx}" cy="176" r="11" fill="var(--n2)"/><path d="M${cx - 18} 176 h36 M${cx} 158 v36" stroke="var(--n4)" stroke-width="4"/>`);
const van = {
  kind: "object", w: 400, h: 210, anchor: "bottom",
  svg: () => [
    g("chassis", `<path d="M20 170 V70 Q20 52 40 52 H250 L320 102 Q378 110 380 140 V170 Z" fill="var(--paper)" stroke="var(--n3)" stroke-width="4" stroke-linejoin="round"/><path d="M22 150 H378 V168 H22 Z" fill="var(--n1)"/><path d="M20 120 H380 V140 H20 Z" fill="var(--acc)"/>
      <path d="M262 64 L310 102 H262 Z" fill="var(--sky)"/><rect x="40" y="70" width="120" height="36" rx="6" fill="var(--n1)"/><rect x="376" y="146" width="12" height="16" rx="3" fill="var(--gold)"/><rect x="18" y="168" width="364" height="10" rx="5" fill="var(--n4)"/>`),
    wheel(96, "wheelB"), wheel(304, "wheelF"),
  ].join(""),
  origins: { wheelB: [96, 176], wheelF: [304, 176], chassis: [200, 170] },
  actions: {
    drive: { dur: 0.5, loop: true, tracks: [track("wheelB", "r", k([0, 0], [1, 360]), "l"), track("wheelF", "r", k([0, 0], [1, 360]), "l"), track("chassis", "ty", k([0, 0], [0.5, -3], [1, 0]))] },
    honk: { dur: 0.5, tracks: [track("chassis", "r", k([0, 0], [0.25, -2], [0.5, 2], [0.75, -1], [1, 0]))] },
  },
};

const toolbox = {
  kind: "object", w: 280, h: 200, anchor: "bottom",
  svg: () => [
    `<rect x="160" y="40" width="16" height="70" rx="4" fill="var(--wood)"/><rect x="146" y="30" width="44" height="22" rx="4" fill="var(--n5)"/><rect x="96" y="54" width="10" height="56" rx="4" fill="var(--red)"/><path d="M96 54 l5 -18 5 18 z" fill="var(--n4)"/>`,
    `<rect x="20" y="96" width="240" height="104" rx="10" fill="var(--acc)"/><rect x="20" y="96" width="240" height="20" fill="var(--acc2)"/><rect x="118" y="132" width="44" height="18" rx="4" fill="var(--n2)"/>`,
    g("lid", `<rect x="16" y="78" width="248" height="26" rx="8" fill="var(--acc2)"/><path d="M110 78 v-20 h60 v20" fill="none" stroke="var(--n5)" stroke-width="8" stroke-linejoin="round"/>`),
  ].join(""),
  origins: { lid: [24, 100] },
  actions: { open: { dur: 0.6, tracks: [track("lid", "r", k([0, 0], [1, -104]), "back")] }, close: { dur: 0.4, tracks: [track("lid", "r", k([0, -104], [1, 0]), "bounce")] } },
};

const hammer = {
  kind: "object", w: 200, h: 220, anchor: "center",
  svg: () => g("tool", `<rect x="90" y="70" width="22" height="140" rx="8" fill="var(--wood)"/><rect x="40" y="28" width="122" height="50" rx="8" fill="var(--n5)"/><rect x="40" y="28" width="122" height="16" rx="8" fill="var(--n4)"/>`),
  origins: { tool: [100, 200] },
  actions: { swing: { dur: 0.6, loop: true, tracks: [track("tool", "r", k([0, 0], [0.4, -50], [0.7, 18], [1, 0]))] } },
};

const ladder = {
  kind: "object", w: 160, h: 360, anchor: "bottom",
  svg: () => `<path d="M30 360 L50 0 M130 360 L110 0" stroke="var(--wood)" stroke-width="14" stroke-linecap="round"/>${[0, 1, 2, 3, 4, 5].map((i) => `<path d="M${36 + i * 2.6} ${320 - i * 56} H${124 - i * 2.6}" stroke="var(--wood2)" stroke-width="10" stroke-linecap="round"/>`).join("")}`,
  origins: {},
  actions: { wobble: { dur: 0.8, tracks: [track("", "r", k([0, 0], [0.3, -4], [0.6, 3], [1, 0]))] } },
};

// ---------------------------------------------------------------------------
// Devices and messages
// ---------------------------------------------------------------------------

const bubble = (y, name, w = 130) => g(name, `<rect x="36" y="${y}" width="${w}" height="44" rx="14" fill="var(--paper)"/><circle cx="58" cy="${y + 22}" r="9" fill="var(--acc)"/><rect x="76" y="${y + 14}" width="${w - 56}" height="8" rx="4" fill="var(--n3)"/><rect x="76" y="${y + 26}" width="${w - 80}" height="6" rx="3" fill="var(--n2)"/>`, ' opacity="0"');
const phone = {
  kind: "object", w: 200, h: 380, anchor: "center",
  svg: () => [
    g("device", `<rect x="10" y="4" width="180" height="372" rx="34" fill="var(--n6)"/><rect x="22" y="18" width="156" height="344" rx="24" fill="var(--n1)"/><rect x="78" y="26" width="44" height="10" rx="5" fill="var(--n6)"/>`),
    g("glow", `<rect x="22" y="18" width="156" height="344" rx="24" fill="var(--acc3)"/>`, ' opacity="0"'),
    bubble(80, "n1"), bubble(140, "n2", 120), bubble(200, "n3", 128),
  ].join(""),
  origins: { device: [100, 190], n1: [100, 102], n2: [100, 162], n3: [100, 222] },
  actions: {
    ring: { dur: 0.5, loop: true, tracks: [track("", "r", k([0, 0], [0.15, -9], [0.3, 9], [0.45, -9], [0.6, 9], [0.75, 0], [1, 0]))] },
    notify: { dur: 1.2, tracks: [
      track("n1", "o", k([0, 0], [0.15, 1]), "o"), track("n1", "s", k([0, 0.6], [0.2, 1]), "back"),
      track("n2", "o", k([0, 0], [0.35, 0], [0.5, 1]), "o"), track("n2", "s", k([0, 0.6], [0.35, 0.6], [0.55, 1]), "back"),
      track("n3", "o", k([0, 0], [0.7, 0], [0.85, 1]), "o"), track("n3", "s", k([0, 0.6], [0.7, 0.6], [0.9, 1]), "back"),
    ] },
    light_up: { dur: 0.4, tracks: [track("glow", "o", k([0, 0], [1, 0.9]))] },
    silent: { dur: 0.6, tracks: [track("glow", "o", k([0, 0.9], [1, 0])), track("n1", "o", k([0, 1], [1, 0])), track("n2", "o", k([0, 1], [1, 0])), track("n3", "o", k([0, 1], [1, 0]))] },
  },
};

const laptop = {
  kind: "object", w: 380, h: 260, anchor: "bottom",
  svg: () => [
    `<rect x="46" y="10" width="288" height="190" rx="14" fill="var(--n6)"/><rect x="60" y="24" width="260" height="162" rx="6" fill="var(--paper)"/><path d="M6 206 H374 L352 250 H28 Z" fill="var(--n3)"/><rect x="150" y="212" width="80" height="10" rx="5" fill="var(--n4)"/>`,
    g("graph", `<path d="M84 160 L140 128 L188 140 L240 92 L298 58" fill="none" stroke="var(--acc)" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="dr"/>`),
  ].join(""),
  origins: {},
  actions: { draw: { dur: 1, tracks: [track("graph", "draw", k([0, 0], [1, 1]))] } },
};

const speech = {
  kind: "object", w: 300, h: 210, anchor: "center",
  svg: () => [
    `<path d="M30 20 H270 Q290 20 290 40 V140 Q290 160 270 160 H120 L70 200 L80 160 H30 Q10 160 10 140 V40 Q10 20 30 20 Z" fill="var(--paper)" stroke="var(--n2)" stroke-width="4"/>`,
    g("d1", `<circle cx="100" cy="90" r="14" fill="var(--n4)"/>`), g("d2", `<circle cx="150" cy="90" r="14" fill="var(--n4)"/>`), g("d3", `<circle cx="200" cy="90" r="14" fill="var(--n4)"/>`),
  ].join(""),
  origins: { d1: [100, 90], d2: [150, 90], d3: [200, 90] },
  actions: {
    typing: { dur: 0.9, loop: true, tracks: [
      track("d1", "ty", k([0, 0], [0.2, -12], [0.4, 0], [1, 0])), track("d2", "ty", k([0, 0], [0.2, 0], [0.4, -12], [0.6, 0], [1, 0])), track("d3", "ty", k([0, 0], [0.4, 0], [0.6, -12], [0.8, 0], [1, 0])),
    ] },
  },
};

const envelope = {
  kind: "object", w: 280, h: 220, anchor: "center",
  svg: () => [
    g("letter", `<rect x="50" y="40" width="180" height="140" rx="6" fill="var(--paper)" stroke="var(--n2)" stroke-width="3"/><rect x="72" y="66" width="120" height="10" rx="5" fill="var(--n3)"/><rect x="72" y="88" width="136" height="8" rx="4" fill="var(--n2)"/><rect x="72" y="106" width="100" height="8" rx="4" fill="var(--n2)"/>`),
    `<path d="M20 80 V200 H260 V80 L140 150 Z" fill="var(--n1)"/><path d="M20 200 L120 130 M260 200 L160 130" stroke="var(--n2)" stroke-width="4"/>`,
    g("flap", `<path d="M20 80 L140 150 L260 80 Z" fill="var(--acc)"/>`),
  ].join(""),
  origins: { flap: [140, 80], letter: [140, 120] },
  actions: {
    open: { dur: 1, tracks: [track("flap", "sy", k([0, 1], [0.4, -1])), track("letter", "ty", k([0, 0], [0.4, 0], [1, -90]), "back")] },
  },
};

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

const coin = {
  kind: "object", w: 170, h: 170, anchor: "center",
  svg: (o = {}) => g("face", `<circle cx="85" cy="85" r="80" fill="var(--gold2)"/><circle cx="85" cy="79" r="76" fill="var(--gold)"/><circle cx="85" cy="79" r="56" fill="none" stroke="var(--gold2)" stroke-width="6"/><text x="85" y="104" text-anchor="middle" font-family="var(--font-head)" font-weight="800" font-size="74" fill="var(--gold2)">${CURRENCY[o.symbol] ?? "$"}</text><path d="M40 52 Q60 24 96 20" fill="none" stroke="var(--gold3)" stroke-width="8" stroke-linecap="round"/>`),
  origins: { face: [85, 85] },
  actions: {
    flip: { dur: 0.8, loop: true, tracks: [track("face", "sx", k([0, 1], [0.25, 0.05], [0.5, -1], [0.75, 0.05], [1, 1]), "l")] },
    drop: { dur: 0.7, tracks: [track("", "ty", k([0, -420], [1, 0]), "bounce")] },
    balance: { dur: 2, loop: true, tracks: [track("", "r", k([0, -8], [0.5, 8], [1, -8]))] },
  },
};
const CURRENCY = { dollar: "$", pound: "£", euro: "€", rand: "R" };

const coinStack = {
  kind: "object", w: 200, h: 230, anchor: "bottom",
  svg: () => [5, 4, 3, 2, 1, 0].map((i) => g(`c${i}`, `<ellipse cx="100" cy="${206 - i * 30}" rx="86" ry="22" fill="var(--gold2)"/><rect x="14" y="${190 - i * 30}" width="172" height="16" fill="var(--gold2)"/><ellipse cx="100" cy="${190 - i * 30}" rx="86" ry="22" fill="var(--gold)"/><ellipse cx="100" cy="${190 - i * 30}" rx="56" ry="12" fill="none" stroke="var(--gold3)" stroke-width="4"/>`)).join(""),
  origins: {},
  actions: {
    stack: { dur: 1.4, tracks: [0, 1, 2, 3, 4, 5].flatMap((i) => [track(`c${i}`, "ty", k([0, -360], [i / 7, -360], [(i + 1.6) / 7, 0]), "bounce"), track(`c${i}`, "o", k([0, 0], [i / 7, 0], [(i + 0.3) / 7, 1]), "l")]) },
    shrink: { dur: 1.2, tracks: [5, 4, 3, 2, 1].flatMap((i, n) => [track(`c${i}`, "o", k([0, 1], [n / 6, 1], [(n + 1) / 6, 0]), "l"), track(`c${i}`, "ty", k([0, 0], [n / 6, 0], [(n + 1) / 6, -60]))]) },
  },
};

const banknote = {
  kind: "object", w: 260, h: 140, anchor: "center",
  svg: (o = {}) => g("note", `<rect x="4" y="4" width="252" height="132" rx="12" fill="var(--money2)"/><rect x="4" y="0" width="252" height="132" rx="12" fill="var(--money)"/><rect x="18" y="14" width="224" height="104" rx="8" fill="none" stroke="var(--money3)" stroke-width="5"/><circle cx="130" cy="66" r="36" fill="var(--money2)"/><text x="130" y="88" text-anchor="middle" font-family="var(--font-head)" font-weight="800" font-size="54" fill="var(--money3)">${CURRENCY[o.symbol] ?? "$"}</text><circle cx="44" cy="40" r="8" fill="var(--money3)"/><circle cx="216" cy="94" r="8" fill="var(--money3)"/>`),
  origins: { note: [130, 70] },
  actions: {
    flutter: { dur: 1.6, loop: true, tracks: [track("note", "r", k([0, -10], [0.5, 10], [1, -10])), track("note", "ty", k([0, 0], [0.5, -14], [1, 0]))] },
    fly_away: { dur: 1.2, tracks: [track("", "tx", k([0, 0], [1, 520]), "i"), track("", "ty", k([0, 0], [1, -380]), "i"), track("", "r", k([0, 0], [1, 40]), "i"), track("", "o", k([0, 1], [0.8, 1], [1, 0]), "l")] },
    burn: { dur: 1, tracks: [track("note", "sy", k([0, 1], [1, 0]), "i"), track("", "o", k([0, 1], [1, 0]), "i")] },
  },
};

const piggy = {
  kind: "object", w: 290, h: 240, anchor: "bottom",
  svg: () => [
    g("coin", `<ellipse cx="150" cy="30" rx="10" ry="26" fill="var(--gold)" stroke="var(--gold2)" stroke-width="4"/>`, ' opacity="0"'),
    g("pig", `<rect x="70" y="190" width="30" height="44" rx="10" fill="var(--pink2)"/><rect x="188" y="190" width="30" height="44" rx="10" fill="var(--pink2)"/>
      <ellipse cx="146" cy="138" rx="120" ry="84" fill="var(--pink)"/><path d="M84 66 l12 -40 30 28 z" fill="var(--pink2)"/><rect x="128" y="58" width="44" height="10" rx="5" fill="var(--pink2)"/>
      <ellipse cx="258" cy="140" rx="28" ry="24" fill="var(--pink2)"/><circle cx="252" cy="136" r="5" fill="var(--ink)"/><circle cx="266" cy="144" r="5" fill="var(--ink)"/><circle cx="214" cy="108" r="7" fill="var(--ink)"/><path d="M26 132 q-20 -10 -8 -30" fill="none" stroke="var(--pink2)" stroke-width="8" stroke-linecap="round"/>`),
  ].join(""),
  origins: { pig: [146, 234], coin: [150, 30] },
  actions: {
    save: { dur: 1, loop: true, tracks: [track("coin", "o", k([0, 0], [0.1, 1], [0.7, 1], [0.75, 0]), "l"), track("coin", "ty", k([0, -80], [0.7, 40]), "i"), track("pig", "sy", k([0, 1], [0.72, 1], [0.8, 0.95], [0.9, 1]))] },
    shake: { dur: 0.5, loop: true, tracks: [track("pig", "r", k([0, 0], [0.25, -6], [0.75, 6], [1, 0]))] },
  },
};

const vault = {
  kind: "object", w: 340, h: 340, anchor: "center",
  svg: () => {
    const bolts = Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return `<circle cx="${(170 + Math.cos(a) * 140).toFixed(1)}" cy="${(170 + Math.sin(a) * 140).toFixed(1)}" r="7" fill="var(--n4)"/>`; }).join("");
    return [
      `<circle cx="170" cy="170" r="164" fill="var(--n3)"/><circle cx="170" cy="170" r="150" fill="var(--n2)"/>${bolts}<circle cx="170" cy="170" r="122" fill="#2b1316"/>`,
      g("gold", `${[0, 1, 2].map((i) => `<rect x="${108 + i * 44}" y="${150 - i * 18}" width="52" height="${110 + i * 18}" rx="6" fill="var(--gold)"/><path d="M${108 + i * 44} ${170 - i * 18} h52 M${108 + i * 44} ${200 - i * 18} h52 M${108 + i * 44} ${230 - i * 18} h52" stroke="var(--gold2)" stroke-width="6"/>`).join("")}`),
      g("door", `<circle cx="170" cy="170" r="124" fill="var(--n2)"/><circle cx="170" cy="170" r="104" fill="var(--n1)"/><circle cx="170" cy="170" r="30" fill="var(--n4)"/><path d="M170 120 v100 M120 170 h100" stroke="var(--n4)" stroke-width="12" stroke-linecap="round"/>`),
    ].join("");
  },
  origins: { door: [46, 170], gold: [170, 260] },
  actions: {
    open: { dur: 1.2, tracks: [track("door", "sx", k([0, 1], [1, 0.12]), "io"), track("gold", "s", k([0, 0.96], [1, 1]))] },
    close: { dur: 0.8, tracks: [track("door", "sx", k([0, 0.12], [1, 1]), "bounce")] },
    empty: { dur: 1.2, tracks: [track("gold", "sy", k([0, 1], [1, 0]), "i"), track("gold", "o", k([0, 1], [1, 0.2]))] },
  },
};

const drain = {
  kind: "object", w: 460, h: 200, anchor: "bottom",
  svg: () => [
    `<ellipse cx="230" cy="110" rx="226" ry="84" fill="var(--water)"/><ellipse cx="230" cy="110" rx="160" ry="56" fill="var(--water2)" opacity=".55"/>`,
    g("swirl", `<path d="M230 110 m-120 0 a120 42 0 1 1 240 0 a90 32 0 1 1 -180 0 a60 22 0 1 1 120 0" fill="none" stroke="var(--sky3)" stroke-width="6" stroke-linecap="round" opacity=".7"/>`),
    `<ellipse cx="230" cy="110" rx="40" ry="16" fill="var(--n5)"/>${[-20, -7, 7, 20].map((dx) => `<ellipse cx="${230 + dx}" cy="110" rx="3" ry="8" fill="var(--n6)"/>`).join("")}`,
    g("orbit", [0, 1, 2].map((i) => { const a = (i / 3) * Math.PI * 2; return `<g transform="translate(${(230 + Math.cos(a) * 140).toFixed(0)} ${(104 + Math.sin(a) * 46).toFixed(0)}) rotate(${i * 40 - 20})"><rect x="-34" y="-20" width="68" height="40" rx="6" fill="var(--money)"/><circle cx="0" cy="0" r="10" fill="var(--money2)"/></g>`; }).join("")),
  ].join(""),
  origins: { swirl: [230, 110], orbit: [230, 106] },
  actions: {
    drain: { dur: 2.4, tracks: [track("swirl", "r", k([0, 0], [1, 720]), "l"), track("orbit", "r", k([0, 0], [1, 540]), "i"), track("orbit", "s", k([0, 1], [1, 0.05]), "i"), track("orbit", "o", k([0, 1], [0.85, 1], [1, 0]), "l")] },
    swirl: { dur: 3, loop: true, tracks: [track("swirl", "r", k([0, 0], [1, 360]), "l"), track("orbit", "r", k([0, 0], [1, 360]), "l")] },
  },
};

// ---------------------------------------------------------------------------
// Charts, lines, cutting
// ---------------------------------------------------------------------------

const TRENDS = {
  up: "M40 250 C110 240 150 230 190 190 S270 150 300 110 S350 50 380 40",
  down: "M40 60 C100 70 150 90 190 140 S260 200 300 230 S350 255 380 262",
  volatile: "M40 200 L90 140 L130 210 L180 110 L220 190 L270 80 L310 160 L380 60",
  flat: "M40 170 C120 168 200 172 280 168 S360 170 380 170",
};
const chart = {
  kind: "object", w: 420, h: 300, anchor: "bottom",
  svg: (o = {}) => [
    g("axes", `<path d="M30 10 V290 H410" fill="none" stroke="var(--ink)" stroke-width="5" stroke-linecap="round" pathLength="1" class="dr"/>`),
    g("trend", `<path d="${TRENDS[o.trend] ?? TRENDS.up}" fill="none" stroke="${o.trend === "down" ? "var(--red)" : "var(--acc)"}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="dr"/>`),
  ].join(""),
  origins: {},
  actions: {
    draw: { dur: 1.6, tracks: [track("axes", "draw", k([0, 0], [0.3, 1])), track("trend", "draw", k([0, 0], [0.25, 0], [1, 1]), "io")] },
  },
};

const bars = {
  kind: "object", w: 380, h: 290, anchor: "bottom",
  svg: (o = {}) => {
    const hs = o.trend === "down" ? [220, 170, 110, 60] : o.trend === "flat" ? [140, 150, 140, 145] : [70, 120, 175, 240];
    return `<path d="M20 288 H360" stroke="var(--ink)" stroke-width="5" stroke-linecap="round"/>${hs.map((h, i) => g(`b${i}`, `<rect x="${44 + i * 80}" y="${286 - h}" width="56" height="${h}" rx="8" fill="${i === 3 ? "var(--acc)" : "var(--n3)"}"/>`)).join("")}`;
  },
  origins: { b0: [72, 286], b1: [152, 286], b2: [232, 286], b3: [312, 286] },
  actions: { grow: { dur: 1.2, tracks: [0, 1, 2, 3].map((i) => track(`b${i}`, "sy", k([0, 0], [i * 0.18, 0], [i * 0.18 + 0.4, 1]), "back")) } },
};

const line = {
  kind: "object", w: 640, h: 60, anchor: "center",
  svg: () => [
    g("left", `<path d="M10 30 H320" stroke="var(--blue)" stroke-width="7" stroke-linecap="round" pathLength="1" class="dr"/>`),
    g("right", `<path d="M320 30 H630" stroke="var(--blue)" stroke-width="7" stroke-linecap="round" pathLength="1" class="dr"/>`),
  ].join(""),
  origins: { left: [320, 30], right: [320, 30] },
  actions: {
    draw: { dur: 0.9, tracks: [track("left", "draw", k([0, 0], [0.5, 1]), "l"), track("right", "draw", k([0, 0], [0.5, 0], [1, 1]), "l")] },
    cut: { dur: 0.9, tracks: [track("left", "r", k([0, 0], [1, 14]), "bounce"), track("right", "r", k([0, 0], [1, -14]), "bounce"), track("left", "tx", k([0, 0], [1, -24])), track("right", "tx", k([0, 0], [1, 24]))] },
  },
};

const scissors = {
  kind: "object", w: 300, h: 250, anchor: "center",
  svg: () => [
    g("bladeA", `<path d="M140 132 L288 34 Q300 44 292 58 L156 136 Z" fill="var(--n3)"/><path d="M150 125 L120 150" stroke="var(--n4)" stroke-width="12" stroke-linecap="round"/><circle cx="92" cy="176" r="40" fill="none" stroke="var(--money2)" stroke-width="18"/>`),
    g("bladeB", `<path d="M140 118 L288 216 Q300 206 292 192 L156 114 Z" fill="var(--n2)"/><path d="M150 125 L120 100" stroke="var(--n4)" stroke-width="12" stroke-linecap="round"/><circle cx="92" cy="74" r="40" fill="none" stroke="var(--money)" stroke-width="18"/>`),
    `<circle cx="150" cy="125" r="9" fill="var(--n5)"/>`,
  ].join(""),
  origins: { bladeA: [150, 125], bladeB: [150, 125] },
  actions: { snip: { dur: 0.5, loop: true, tracks: [track("bladeA", "r", k([0, 0], [0.5, 22], [1, 0])), track("bladeB", "r", k([0, 0], [0.5, -22], [1, 0]))] } },
};

// ---------------------------------------------------------------------------
// Time, ideas, signals
// ---------------------------------------------------------------------------

const calendar = {
  kind: "object", w: 270, h: 290, anchor: "bottom",
  svg: () => {
    const days = Array.from({ length: 15 }, (_, i) => `<rect x="${36 + (i % 5) * 42}" y="${120 + Math.floor(i / 5) * 46}" width="30" height="30" rx="6" fill="var(--n1)"/>`).join("");
    return [
      `<rect x="10" y="30" width="250" height="260" rx="18" fill="var(--paper)" stroke="var(--n2)" stroke-width="4"/><rect x="10" y="30" width="250" height="70" rx="18" fill="var(--acc)"/><rect x="10" y="80" width="250" height="20" fill="var(--acc)"/>${days}`,
      `<rect x="66" y="10" width="14" height="44" rx="7" fill="var(--n5)"/><rect x="190" y="10" width="14" height="44" rx="7" fill="var(--n5)"/>`,
      g("page", `<rect x="10" y="100" width="250" height="190" rx="18" fill="var(--paper)" opacity=".96"/>`, ' opacity="0"'),
      g("mark", `<circle cx="141" cy="181" r="28" fill="none" stroke="var(--red)" stroke-width="7" pathLength="1" class="dr"/>`),
    ].join("");
  },
  origins: { page: [135, 100] },
  actions: {
    flip: { dur: 0.6, loop: true, tracks: [track("page", "o", k([0, 1], [0.6, 1], [0.7, 0]), "l"), track("page", "sy", k([0, 1], [0.6, -0.1]), "i")] },
    mark: { dur: 0.7, tracks: [track("mark", "draw", k([0, 0], [1, 1]))] },
  },
};

const clock = {
  kind: "object", w: 240, h: 240, anchor: "center",
  svg: () => [
    `<circle cx="120" cy="120" r="114" fill="var(--n5)"/><circle cx="120" cy="120" r="100" fill="var(--paper)"/>${Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return `<circle cx="${(120 + Math.cos(a) * 82).toFixed(1)}" cy="${(120 + Math.sin(a) * 82).toFixed(1)}" r="${i % 3 ? 3 : 6}" fill="var(--n4)"/>`; }).join("")}`,
    g("hour", `<path d="M120 120 V72" stroke="var(--ink)" stroke-width="10" stroke-linecap="round"/>`),
    g("minute", `<path d="M120 120 V44" stroke="var(--acc)" stroke-width="7" stroke-linecap="round"/>`),
    `<circle cx="120" cy="120" r="9" fill="var(--ink)"/>`,
  ].join(""),
  origins: { hour: [120, 120], minute: [120, 120] },
  actions: {
    tick: { dur: 2, loop: true, tracks: [track("minute", "r", k([0, 0], [1, 360]), "l"), track("hour", "r", k([0, 0], [1, 30]), "l")] },
    rush: { dur: 0.6, loop: true, tracks: [track("minute", "r", k([0, 0], [1, 360]), "l"), track("hour", "r", k([0, 0], [1, 60]), "l")] },
  },
};

const hourglass = {
  kind: "object", w: 180, h: 270, anchor: "center",
  svg: () => [
    `<rect x="16" y="6" width="148" height="18" rx="8" fill="var(--wood)"/><rect x="16" y="246" width="148" height="18" rx="8" fill="var(--wood)"/>`,
    `<path d="M34 24 H146 Q146 110 96 135 Q146 160 146 246 H34 Q34 160 84 135 Q34 110 34 24 Z" fill="var(--sky3)" opacity=".6"/>`,
    g("top", `<path d="M44 40 H136 Q132 100 90 128 Q48 100 44 40 Z" fill="var(--gold)"/>`),
    g("bottom", `<path d="M46 240 H134 Q130 190 90 172 Q50 190 46 240 Z" fill="var(--gold)"/>`),
  ].join(""),
  origins: { top: [90, 128], bottom: [90, 240] },
  actions: { run: { dur: 3, tracks: [track("top", "s", k([0, 1], [1, 0.05]), "l"), track("bottom", "sy", k([0, 0.05], [1, 1]), "l")] } },
};

const bulb = {
  kind: "object", w: 220, h: 290, anchor: "center",
  svg: () => [
    g("rays", Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2 - Math.PI / 2; return `<path d="M${(110 + Math.cos(a) * 92).toFixed(0)} ${(110 + Math.sin(a) * 92).toFixed(0)} L${(110 + Math.cos(a) * 110).toFixed(0)} ${(110 + Math.sin(a) * 110).toFixed(0)}" stroke="var(--gold)" stroke-width="10" stroke-linecap="round"/>`; }).join(""), ' opacity="0"'),
    g("glow", `<circle cx="110" cy="110" r="84" fill="var(--gold3)"/>`, ' opacity="0"'),
    `<path d="M110 30 a70 70 0 0 1 40 128 v26 h-80 v-26 a70 70 0 0 1 40 -128 Z" fill="var(--paper)" stroke="var(--n3)" stroke-width="5"/>`,
    g("lit", `<path d="M110 30 a70 70 0 0 1 40 128 v26 h-80 v-26 a70 70 0 0 1 40 -128 Z" fill="var(--gold)"/>`, ' opacity="0"'),
    `<path d="M92 184 v-46 l18 -22 18 22 v46" fill="none" stroke="var(--n5)" stroke-width="5" stroke-linejoin="round"/><rect x="72" y="184" width="76" height="20" rx="6" fill="var(--n4)"/><rect x="76" y="204" width="68" height="18" rx="6" fill="var(--n5)"/><rect x="88" y="222" width="44" height="14" rx="6" fill="var(--n4)"/>`,
  ].join(""),
  origins: { rays: [110, 110], glow: [110, 110] },
  actions: { light: { dur: 0.6, tracks: [track("lit", "o", k([0, 0], [1, 1])), track("glow", "o", k([0, 0], [1, 0.6])), track("rays", "o", k([0, 0], [1, 1])), track("rays", "s", k([0, 0.7], [1, 1]), "back")] } },
  idle: { period: 2, tracks: [track("rays", "s", k([0, 1], [0.5, 1.05], [1, 1]))] },
};

const magnet = {
  kind: "object", w: 260, h: 250, anchor: "center",
  svg: () => [
    g("field", [1, 2, 3].map((i) => `<path d="M${130 - 40 - i * 22} ${210 + i * 6} q${40 + i * 22} ${30 + i * 14} ${80 + i * 44} 0" fill="none" stroke="var(--acc)" stroke-width="5" stroke-linecap="round" stroke-dasharray="10 12" opacity="${1 - i * 0.22}"/>`).join("")),
    `<path d="M40 30 V120 A90 90 0 0 0 220 120 V30 H170 V120 A40 40 0 0 1 90 120 V30 Z" fill="var(--red)"/><rect x="40" y="30" width="50" height="40" fill="var(--n2)"/><rect x="170" y="30" width="50" height="40" fill="var(--n2)"/>`,
  ].join(""),
  origins: { field: [130, 220] },
  actions: { pull: { dur: 0.8, loop: true, tracks: [track("field", "ty", k([0, 20], [1, -10]), "l"), track("field", "o", k([0, 0], [0.3, 1], [1, 0]), "l"), track("", "r", k([0, -2], [0.5, 2], [1, -2]))] } },
};

const megaphone = {
  kind: "object", w: 300, h: 220, anchor: "center",
  svg: () => [
    `<path d="M40 86 L170 30 V190 L40 134 Z" fill="var(--acc)"/><path d="M170 30 V190" stroke="var(--acc2)" stroke-width="10"/><rect x="18" y="80" width="30" height="60" rx="8" fill="var(--n5)"/><path d="M70 136 l10 54 h24 l-6 -44" fill="var(--n5)"/>`,
    ...[0, 1, 2].map((i) => g(`w${i}`, `<path d="M${200 + i * 30} ${70 - i * 12} q${30} ${40 + i * 12} 0 ${80 + i * 24}" fill="none" stroke="var(--acc)" stroke-width="8" stroke-linecap="round"/>`, ' opacity="0"')),
  ].join(""),
  origins: { w0: [200, 110], w1: [230, 110], w2: [260, 110] },
  actions: { shout: { dur: 0.9, loop: true, tracks: [0, 1, 2].flatMap((i) => [track(`w${i}`, "o", k([0, 0], [i * 0.2, 0], [i * 0.2 + 0.15, 1], [i * 0.2 + 0.5, 0]), "l"), track(`w${i}`, "s", k([0, 0.7], [i * 0.2, 0.7], [i * 0.2 + 0.5, 1.15]))]) } },
};

const starPath = (cx, cy, r) => { const pts = []; for (let i = 0; i < 10; i += 1) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2; const rr = i % 2 ? r * 0.45 : r; pts.push(`${(cx + Math.cos(a) * rr).toFixed(1)},${(cy + Math.sin(a) * rr).toFixed(1)}`); } return `M${pts.join(" L")} Z`; };
const stars = {
  kind: "object", w: 420, h: 100, anchor: "center",
  svg: () => [0, 1, 2, 3, 4].map((i) => `<path d="${starPath(50 + i * 80, 50, 38)}" fill="var(--n2)"/>${g(`s${i}`, `<path d="${starPath(50 + i * 80, 50, 38)}" fill="var(--gold)"/>`, ' opacity="0"')}`).join(""),
  origins: Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`s${i}`, [50 + i * 80, 50]])),
  actions: { rate: { dur: 1.2, tracks: [0, 1, 2, 3, 4].flatMap((i) => [track(`s${i}`, "o", k([0, 0], [i * 0.16, 0], [i * 0.16 + 0.05, 1]), "l"), track(`s${i}`, "s", k([0, 0.3], [i * 0.16, 0.3], [i * 0.16 + 0.22, 1]), "back")]) } },
};

const magnifier = {
  kind: "object", w: 240, h: 240, anchor: "center",
  svg: () => `<path d="M150 150 L220 220" stroke="var(--n5)" stroke-width="26" stroke-linecap="round"/><circle cx="96" cy="96" r="80" fill="var(--sky3)" opacity=".55"/><circle cx="96" cy="96" r="80" fill="none" stroke="var(--n5)" stroke-width="18"/><path d="M52 70 q16 -28 48 -30" fill="none" stroke="var(--paper)" stroke-width="10" stroke-linecap="round"/>`,
  origins: {},
  actions: { scan: { dur: 1.6, loop: true, tracks: [track("", "tx", k([0, -50], [0.5, 50], [1, -50])), track("", "ty", k([0, 0], [0.25, -20], [0.5, 0], [0.75, -20], [1, 0]))] } },
};

const target = {
  kind: "object", w: 300, h: 280, anchor: "center",
  svg: () => [
    `<circle cx="130" cy="140" r="120" fill="var(--red)"/><circle cx="130" cy="140" r="90" fill="var(--paper)"/><circle cx="130" cy="140" r="60" fill="var(--red)"/><circle cx="130" cy="140" r="30" fill="var(--paper)"/><circle cx="130" cy="140" r="12" fill="var(--red)"/>`,
    g("arrow", `<path d="M130 140 L290 60" stroke="var(--wood2)" stroke-width="9" stroke-linecap="round"/><path d="M270 56 l26 -6 -10 26 z M262 76 l26 -6 -10 26 z" fill="var(--acc)"/>`),
  ].join(""),
  origins: { arrow: [130, 140] },
  actions: { hit: { dur: 0.9, tracks: [track("arrow", "tx", k([0, 320], [0.45, 0]), "i"), track("arrow", "ty", k([0, -160], [0.45, 0]), "i"), track("arrow", "r", k([0, 0], [0.45, 0], [0.6, -4], [0.75, 3], [1, 0])), track("", "s", k([0, 1], [0.45, 1], [0.55, 0.96], [0.7, 1]))] } },
};

const trophy = {
  kind: "object", w: 240, h: 280, anchor: "bottom",
  svg: () => [
    `<path d="M60 40 H180 V110 A60 60 0 0 1 60 110 Z" fill="var(--gold)"/><path d="M60 60 H26 a30 40 0 0 0 40 70 M180 60 h34 a30 40 0 0 1 -40 70" fill="none" stroke="var(--gold)" stroke-width="14"/><rect x="106" y="168" width="28" height="50" fill="var(--gold2)"/><rect x="66" y="218" width="108" height="22" rx="6" fill="var(--n5)"/><rect x="50" y="238" width="140" height="40" rx="8" fill="var(--n6)"/>`,
    g("shine", `<path d="M86 54 q-6 40 14 70" fill="none" stroke="var(--gold3)" stroke-width="12" stroke-linecap="round"/>`, ' opacity="0.4"'),
  ].join(""),
  origins: {},
  actions: { shine: { dur: 1.2, loop: true, tracks: [track("shine", "o", k([0, 0.3], [0.5, 1], [1, 0.3]))] }, rise: { dur: 0.8, tracks: [track("", "ty", k([0, 140], [1, 0]), "back"), track("", "o", k([0, 0], [0.3, 1]), "l")] } },
};

const padlock = {
  kind: "object", w: 200, h: 260, anchor: "bottom",
  svg: () => [
    g("shackle", `<path d="M54 120 V78 a46 46 0 0 1 92 0 V120" fill="none" stroke="var(--n4)" stroke-width="22"/>`),
    `<rect x="24" y="112" width="152" height="140" rx="20" fill="var(--gold)"/><rect x="24" y="112" width="152" height="30" rx="14" fill="var(--gold2)"/><circle cx="100" cy="176" r="16" fill="var(--n6)"/><rect x="93" y="180" width="14" height="36" rx="6" fill="var(--n6)"/>`,
  ].join(""),
  origins: { shackle: [146, 120] },
  actions: { unlock: { dur: 0.7, tracks: [track("shackle", "ty", k([0, 0], [0.5, -34]), "back"), track("shackle", "r", k([0, 0], [0.5, 0], [1, -28]), "back")] } },
};

const rocket = {
  kind: "object", w: 200, h: 360, anchor: "bottom",
  svg: () => [
    g("flame", `<path d="M78 290 Q100 360 122 290 Z" fill="var(--orange)"/><path d="M88 290 Q100 330 112 290 Z" fill="var(--gold)"/>`, ' opacity="0"'),
    `<path d="M100 10 Q150 70 150 180 V280 H50 V180 Q50 70 100 10 Z" fill="var(--paper)" stroke="var(--n3)" stroke-width="5" stroke-linejoin="round"/><path d="M100 10 Q150 70 150 180 V280 H124 V180 Q124 70 100 10 Z" fill="var(--n1)"/><circle cx="100" cy="130" r="24" fill="var(--sky)" stroke="var(--n3)" stroke-width="6"/><path d="M50 210 L14 280 H50 Z M150 210 L186 280 H150 Z" fill="var(--acc)"/><rect x="62" y="276" width="76" height="16" rx="6" fill="var(--n4)"/>`,
  ].join(""),
  origins: { flame: [100, 290] },
  actions: { launch: { dur: 1.6, tracks: [track("flame", "o", k([0, 0], [0.1, 1]), "l"), track("flame", "sy", k([0, 0.6], [0.2, 1.2], [0.4, 0.9], [0.6, 1.3], [1, 1.1])), track("", "ty", k([0, 0], [0.2, 4], [1, -900]), "i")] }, rumble: { dur: 0.3, loop: true, tracks: [track("flame", "o", k([0, 1], [1, 1]), "l"), track("flame", "sy", k([0, 0.8], [0.5, 1.15], [1, 0.8])), track("", "tx", k([0, -2], [0.5, 2], [1, -2]))] } },
};

const pin = {
  kind: "object", w: 170, h: 240, anchor: "bottom",
  svg: () => [
    g("shadow", `<ellipse cx="85" cy="228" rx="40" ry="10" fill="var(--n2)"/>`),
    g("marker", `<path d="M85 220 Q30 140 30 90 a55 55 0 0 1 110 0 Q140 140 85 220 Z" fill="var(--acc)"/><circle cx="85" cy="90" r="22" fill="var(--paper)"/>`),
  ].join(""),
  origins: { shadow: [85, 228], marker: [85, 220] },
  actions: { drop: { dur: 0.9, tracks: [track("marker", "ty", k([0, -380], [1, 0]), "bounce"), track("shadow", "s", k([0, 0.3], [1, 1]), "bounce")] } },
};

const cloud = {
  kind: "object", w: 320, h: 280, anchor: "center",
  svg: () => [
    ...[0, 1, 2, 3].map((i) => g(`r${i}`, `<path d="M${80 + i * 50} 150 l-10 30" stroke="var(--water)" stroke-width="8" stroke-linecap="round"/>`, ' opacity="0"')),
    `<path d="M60 150 a50 50 0 0 1 20 -96 a70 70 0 0 1 130 -10 a56 56 0 0 1 50 106 Z" fill="var(--n3)"/><path d="M60 150 a50 50 0 0 1 4 -80 q10 60 196 80 Z" fill="var(--n4)" opacity=".5"/>`,
  ].join(""),
  origins: {},
  actions: { rain: { dur: 0.6, loop: true, tracks: [0, 1, 2, 3].flatMap((i) => [track(`r${i}`, "ty", k([0, 0], [1, 100]), "l"), track(`r${i}`, "o", k([0, 0], [0.1, 1], [0.8, 1], [1, 0]), "l")]) } },
  idle: { period: 4, tracks: [track("", "tx", k([0, 0], [0.5, 10], [1, 0]))] },
};

const sun = {
  kind: "object", w: 240, h: 240, anchor: "center",
  svg: () => [
    g("rays", Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return `<path d="M${(120 + Math.cos(a) * 78).toFixed(0)} ${(120 + Math.sin(a) * 78).toFixed(0)} L${(120 + Math.cos(a) * 112).toFixed(0)} ${(120 + Math.sin(a) * 112).toFixed(0)}" stroke="var(--gold)" stroke-width="12" stroke-linecap="round"/>`; }).join("")),
    `<circle cx="120" cy="120" r="62" fill="var(--gold)"/><circle cx="120" cy="120" r="48" fill="var(--gold3)" opacity=".6"/>`,
  ].join(""),
  origins: { rays: [120, 120] },
  actions: { shine: { dur: 1.2, tracks: [track("rays", "s", k([0, 0.4], [1, 1]), "back"), track("rays", "o", k([0, 0], [0.4, 1]), "l")] } },
  idle: { period: 12, tracks: [track("rays", "r", k([0, 0], [1, 360]), "l")] },
};

const plant = {
  kind: "object", w: 220, h: 300, anchor: "bottom",
  svg: () => [
    g("stem", `<path d="M110 222 C108 170 116 120 110 60" fill="none" stroke="var(--leaf2)" stroke-width="10" stroke-linecap="round" pathLength="1" class="dr"/>`),
    g("leafA", `<path d="M110 170 Q60 150 50 110 Q100 110 110 170 Z" fill="var(--leaf)"/>`),
    g("leafB", `<path d="M112 130 Q166 112 176 70 Q122 72 112 130 Z" fill="var(--leaf2)"/>`),
    g("leafC", `<path d="M110 66 Q80 40 90 10 Q124 30 110 66 Z" fill="var(--leaf)"/>`),
    `<path d="M50 220 H170 L156 300 H64 Z" fill="var(--wood)"/><rect x="40" y="210" width="140" height="24" rx="8" fill="var(--wood2)"/>`,
  ].join(""),
  origins: { leafA: [110, 170], leafB: [112, 130], leafC: [110, 66] },
  actions: { grow: { dur: 1.6, tracks: [track("stem", "draw", k([0, 0], [0.6, 1])), track("leafA", "s", k([0, 0], [0.35, 0], [0.6, 1]), "back"), track("leafB", "s", k([0, 0], [0.5, 0], [0.75, 1]), "back"), track("leafC", "s", k([0, 0], [0.65, 0], [0.95, 1]), "back")] } },
  idle: { period: 3, tracks: [track("leafC", "r", k([0, -3], [0.5, 3], [1, -3]))] },
};

const receipt = {
  kind: "object", w: 220, h: 320, anchor: "bottom",
  svg: () => [
    g("paper", `<path d="M30 10 H190 V300 l-16 -12 -16 12 -16 -12 -16 12 -16 -12 -16 12 -16 -12 -16 12 -16 -12 -16 12 Z" fill="var(--paper)" stroke="var(--n2)" stroke-width="3"/>${[0, 1, 2, 3, 4].map((i) => `<rect x="50" y="${50 + i * 36}" width="${70 + (i % 2) * 30}" height="10" rx="5" fill="var(--n3)"/><rect x="${150 - (i % 3) * 6}" y="${50 + i * 36}" width="24" height="10" rx="5" fill="var(--n2)"/>`).join("")}<rect x="50" y="238" width="120" height="16" rx="6" fill="var(--acc)"/>`),
  ].join(""),
  origins: { paper: [110, 10] },
  actions: { print: { dur: 1.2, tracks: [track("paper", "sy", k([0, 0], [1, 1]), "o")] } },
};

const arrowUp = {
  kind: "object", w: 220, h: 280, anchor: "center",
  svg: (o = {}) => g("arrow", `<path d="M110 10 L200 110 H144 V270 H76 V110 H20 Z" fill="${o.trend === "down" ? "var(--red)" : "var(--money)"}"/>`, o.trend === "down" ? ' transform="rotate(180 110 140)"' : ""),
  origins: { arrow: [110, 140] },
  actions: { rise: { dur: 0.8, tracks: [track("arrow", "ty", k([0, 120], [1, 0]), "back"), track("arrow", "o", k([0, 0], [0.3, 1]), "l")] }, bounce: { dur: 0.8, loop: true, tracks: [track("arrow", "ty", k([0, 0], [0.5, -16], [1, 0]))] } },
};

const heart = {
  kind: "object", w: 200, h: 180, anchor: "center",
  svg: () => g("shape", `<path d="M100 170 C20 110 0 70 20 36 C44 0 90 10 100 44 C110 10 156 0 180 36 C200 70 180 110 100 170 Z" fill="var(--red)"/><path d="M46 46 q14 -16 34 -8" fill="none" stroke="var(--paper)" stroke-width="8" stroke-linecap="round" opacity=".6"/>`),
  origins: { shape: [100, 90] },
  actions: { beat: { dur: 0.8, loop: true, tracks: [track("shape", "s", k([0, 1], [0.15, 1.15], [0.3, 1], [0.45, 1.1], [0.6, 1], [1, 1]))] } },
};

const question = {
  kind: "object", w: 150, h: 230, anchor: "center",
  svg: () => g("mark", `<path d="M40 70 a36 36 0 1 1 52 32 q-18 10 -18 34 v16" fill="none" stroke="var(--acc)" stroke-width="22" stroke-linecap="round"/><circle cx="74" cy="200" r="14" fill="var(--acc)"/>`),
  origins: { mark: [75, 115] },
  actions: { wobble: { dur: 1.2, loop: true, tracks: [track("mark", "r", k([0, -8], [0.5, 8], [1, -8]))] } },
};

const checkmark = {
  kind: "object", w: 220, h: 220, anchor: "center",
  svg: () => [`<circle cx="110" cy="110" r="100" fill="var(--money)"/>`, g("tick", `<path d="M62 114 L96 148 L160 76" fill="none" stroke="var(--paper)" stroke-width="22" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="dr"/>`)].join(""),
  origins: {},
  actions: { tick: { dur: 0.6, tracks: [track("tick", "draw", k([0, 0], [1, 1]))] } },
};

const cross = {
  kind: "object", w: 220, h: 220, anchor: "center",
  svg: () => [`<circle cx="110" cy="110" r="100" fill="var(--red)"/>`, g("x", `<path d="M70 70 L150 150 M150 70 L70 150" fill="none" stroke="var(--paper)" stroke-width="22" stroke-linecap="round" pathLength="1" class="dr"/>`)].join(""),
  origins: {},
  actions: { strike: { dur: 0.6, tracks: [track("x", "draw", k([0, 0], [1, 1]))] } },
};

/** Every drawing, by the id a storyboard's cast uses. */
export const ASSETS = Object.freeze({
  person, dog, bird,
  house, building, shop,
  van, toolbox, hammer, ladder,
  phone, laptop, speech_bubble: speech, envelope,
  coin, coin_stack: coinStack, banknote, piggy_bank: piggy, vault, drain,
  chart, bar_chart: bars, line, scissors,
  calendar, clock, hourglass, lightbulb: bulb, magnet, megaphone, star_rating: stars, magnifier, target, trophy, padlock, rocket, map_pin: pin,
  rain_cloud: cloud, sun, plant, receipt, arrow: arrowUp, heart, question_mark: question, checkmark, cross,
});

/** Universal actions every actor can do, on top of its own. */
export const COMMON_ACTIONS = Object.freeze({
  none: { dur: 0.1, tracks: [] },
  bounce: { dur: 0.7, tracks: [track("", "ty", k([0, 0], [0.35, -48], [0.7, 0], [0.85, -10], [1, 0]))] },
  shake: { dur: 0.6, tracks: [track("", "tx", k([0, 0], [0.15, -14], [0.3, 14], [0.45, -10], [0.6, 10], [0.8, -4], [1, 0]))] },
  pulse: { dur: 0.9, loop: true, tracks: [track("", "s", k([0, 1], [0.5, 1.07], [1, 1]))] },
  spin: { dur: 1, tracks: [track("", "r", k([0, 0], [1, 360]))] },
  grow: { dur: 0.7, tracks: [track("", "s", k([0, 1], [1, 1.35]), "back")] },
  shrink: { dur: 0.7, tracks: [track("", "s", k([0, 1], [1, 0.6]))] },
  float: { dur: 2.4, loop: true, tracks: [track("", "ty", k([0, 0], [0.5, -18], [1, 0]))] },
  tilt: { dur: 0.5, tracks: [track("", "r", k([0, 0], [1, -12]), "back")] },
  fall: { dur: 0.8, tracks: [track("", "r", k([0, 0], [1, 90]), "bounce")] },
});

/** What a cast member can do: its own actions, then the universal ones. */
export function actionsFor(assetId) {
  const asset = ASSETS[assetId];
  if (!asset) return [];
  return [...Object.keys(asset.actions ?? {}), ...Object.keys(COMMON_ACTIONS)];
}

/** One line per asset for the storyboard writer: id, kind and its actions. */
export function assetMenu() {
  return Object.entries(ASSETS).map(([id, a]) => {
    const extras = [a.looks && `looks: ${a.looks.join(", ")}`, a.moods && `moods: ${a.moods.join(", ")}`, a.colors && `colors: ${a.colors.join(", ")}`].filter(Boolean).join("; ");
    return `${id} (${a.kind}): ${Object.keys(a.actions ?? {}).join(", ")}${extras ? ` — ${extras}` : ""}`;
  }).join("\n");
}

/**
 * Everything the stage needs to draw and animate one cast member: plain
 * data that crosses into the page.
 */
export function buildActor(member) {
  const asset = ASSETS[member.asset];
  if (!asset) throw new Error(`Unknown illustration: ${member.asset}.`);
  const options = { look: member.look, color: member.color, trend: member.trend, symbol: member.symbol };
  return {
    id: member.id,
    asset: member.asset,
    kind: asset.kind,
    w: asset.w,
    h: asset.h,
    anchor: asset.anchor,
    svg: asset.svg(options),
    origins: asset.origins ?? {},
    actions: { ...COMMON_ACTIONS, ...(asset.actions ?? {}) },
    idle: asset.idle ?? null,
    moods: asset.moods ?? null,
  };
}
