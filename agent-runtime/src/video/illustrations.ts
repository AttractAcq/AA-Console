// The illustrations the story stage can animate: what each is and what it
// can do. The worker's video-render/code-video/illustrations.mjs is the full
// library with the drawings; a test keeps this menu identical to it.

export interface IllustrationEntry {
  kind: "character" | "animal" | "place" | "object";
  actions: readonly string[];
  looks?: readonly string[];
  moods?: readonly string[];
  colors?: readonly string[];
}

export const ILLUSTRATIONS = {
  person: { kind: "character", actions: ["wave", "point", "walk", "run", "jump", "celebrate", "shrug", "droop", "think", "present", "shake_head", "nod"], looks: ["plain", "hard_hat", "cap", "glasses", "tie", "hair_bun", "beanie"], moods: ["neutral", "happy", "sad", "worried", "surprised", "thinking", "angry"], colors: ["paper", "accent", "warm", "cool", "mint"] },
  dog: { kind: "animal", actions: ["wag", "bark", "walk", "jump", "droop"], moods: ["neutral", "happy", "sad"] },
  bird: { kind: "animal", actions: ["fly", "chirp", "hop"], moods: ["neutral", "happy"] },
  house: { kind: "place", actions: ["build", "lights_on", "shake"] },
  building: { kind: "place", actions: ["rise", "shake", "crumble"] },
  shop: { kind: "place", actions: ["open", "busy"] },
  van: { kind: "object", actions: ["drive", "honk"] },
  toolbox: { kind: "object", actions: ["open", "close"] },
  hammer: { kind: "object", actions: ["swing"] },
  ladder: { kind: "object", actions: ["wobble"] },
  phone: { kind: "object", actions: ["ring", "notify", "light_up", "silent"] },
  laptop: { kind: "object", actions: ["draw"] },
  speech_bubble: { kind: "object", actions: ["typing"] },
  envelope: { kind: "object", actions: ["open"] },
  coin: { kind: "object", actions: ["flip", "drop", "balance"] },
  coin_stack: { kind: "object", actions: ["stack", "shrink"] },
  banknote: { kind: "object", actions: ["flutter", "fly_away", "burn"] },
  piggy_bank: { kind: "object", actions: ["save", "shake"] },
  vault: { kind: "object", actions: ["open", "close", "empty"] },
  drain: { kind: "object", actions: ["drain", "swirl"] },
  chart: { kind: "object", actions: ["draw"] },
  bar_chart: { kind: "object", actions: ["grow"] },
  line: { kind: "object", actions: ["draw", "cut"] },
  scissors: { kind: "object", actions: ["snip"] },
  calendar: { kind: "object", actions: ["flip", "mark"] },
  clock: { kind: "object", actions: ["tick", "rush"] },
  hourglass: { kind: "object", actions: ["run"] },
  lightbulb: { kind: "object", actions: ["light"] },
  magnet: { kind: "object", actions: ["pull"] },
  megaphone: { kind: "object", actions: ["shout"] },
  star_rating: { kind: "object", actions: ["rate"] },
  magnifier: { kind: "object", actions: ["scan"] },
  target: { kind: "object", actions: ["hit"] },
  trophy: { kind: "object", actions: ["shine", "rise"] },
  padlock: { kind: "object", actions: ["unlock"] },
  rocket: { kind: "object", actions: ["launch", "rumble"] },
  map_pin: { kind: "object", actions: ["drop"] },
  rain_cloud: { kind: "object", actions: ["rain"] },
  sun: { kind: "object", actions: ["shine"] },
  plant: { kind: "object", actions: ["grow"] },
  receipt: { kind: "object", actions: ["print"] },
  arrow: { kind: "object", actions: ["rise", "bounce"] },
  heart: { kind: "object", actions: ["beat"] },
  question_mark: { kind: "object", actions: ["wobble"] },
  checkmark: { kind: "object", actions: ["tick"] },
  cross: { kind: "object", actions: ["strike"] },
} as const satisfies Record<string, IllustrationEntry>;

export type IllustrationId = keyof typeof ILLUSTRATIONS;
export const ILLUSTRATION_IDS = Object.keys(ILLUSTRATIONS) as IllustrationId[];

/** Actions every actor can do, on top of its own. */
export const COMMON_ACTIONS = ["none", "bounce", "shake", "pulse", "spin", "grow", "shrink", "float", "tilt", "fall"] as const;

export const TRENDS = ["up", "down", "volatile", "flat"] as const;
export const CURRENCY_SYMBOLS = ["dollar", "pound", "euro", "rand"] as const;

export function actionsFor(id: string): string[] {
  const entry = (ILLUSTRATIONS as Record<string, IllustrationEntry>)[id];
  return entry ? [...entry.actions, ...COMMON_ACTIONS] : [];
}

/** One line per illustration, for the storyboard writer. */
export function illustrationMenu(): string {
  return Object.entries(ILLUSTRATIONS as Record<string, IllustrationEntry>).map(([id, a]) => {
    const extras = [a.looks && `looks: ${a.looks.join(", ")}`, a.moods && `moods: ${a.moods.join(", ")}`, a.colors && `colors: ${a.colors.join(", ")}`].filter(Boolean).join("; ");
    return `${id} (${a.kind}): ${a.actions.join(", ")}${extras ? ` — ${extras}` : ""}`;
  }).join("\n");
}
