// Realistic page specs for tests and previews.
//
// AA_V3_PROOF_SPRINT is the AA v3 "Proof Sprint" campaign page (Cape Town
// two-crew trades), rewritten into the house contract from the page the
// free-form builder produced on 2026-12-01. Every fact in it appeared there.
//
// The other two are FICTIONAL businesses, here only to prove the same
// template reads as very different brands. They are never published.

import type { BrandProfile } from "../../creative_build/brand.js";
import type { ClientIdentity } from "../../identity.js";
import type { PageSpec } from "./spec.js";
import { HOUSE_THEME } from "./theme.js";

/** Every section's fields, empty — a spec only renders what its order lists. */
export function emptySections(): Omit<PageSpec, "order" | "theme" | "cta" | "hero" | "faq" | "final_cta" | "footer"> {
  return {
    fact_strip: { layout: "band", items: [] },
    problem: { layout: "split", eyebrow: "", headline: "", symptoms: [], punchline: "" },
    audience: { layout: "columns", eyebrow: "", headline: "", for_label: "", for_items: [], not_label: "", not_items: [] },
    offer: { layout: "cards", eyebrow: "", headline: "", intro: "", cards: [] },
    services: { layout: "grid", eyebrow: "", headline: "", intro: "", items: [] },
    included: { layout: "checklist", eyebrow: "", headline: "", items: [] },
    proof_gallery: { layout: "grid", eyebrow: "", headline: "", intro: "", items: [] },
    process: { layout: "cards", eyebrow: "", headline: "", intro: "", steps: [] },
    comparison: { layout: "table", eyebrow: "", headline: "", us_label: "", them_label: "", rows: [] },
    pricing: { layout: "cards", eyebrow: "", headline: "", intro: "", plans: [] },
    guarantee: { layout: "cards", eyebrow: "", headline: "", intro: "", cards: [], fine_print: [] },
    objection: { layout: "quote", quote: "", headline: "", body: "" },
    testimonials: { layout: "grid", headline: "", items: [] },
    about: { layout: "split", eyebrow: "", headline: "", paragraphs: [], facts: [], signoff: "" },
    cta_band: { layout: "accent", headline: "", line: "" },
    contact: { layout: "cards", eyebrow: "", headline: "", body: "" },
  };
}

// ---------------------------------------------------------------------------
// AA v3 — the acquisition.com look
// ---------------------------------------------------------------------------

export const AA_V3_IDENTITY: ClientIdentity = {
  businessName: "Attract Acquisition v3",
  contactName: "Alex",
  phone: null,
  whatsapp: "+27671434792",
  website: "https://attractacq.com",
  instagram: "@attractcq",
  address: null,
};

export const AA_V3_PROOF_SPRINT: PageSpec = {
  ...emptySections(),
  order: ["hero", "fact_strip", "problem", "offer", "included", "process", "guarantee", "objection", "about", "faq", "final_cta"],
  theme: HOUSE_THEME,
  cta: { label: "WhatsApp Alex to book", target: "whatsapp" },
  hero: {
    layout: "center",
    pill: "For Cape Town trades",
    headline: "Your best work is on your phone. Nobody's seen it.",
    highlight: "Nobody's seen it.",
    subheadline:
      "We get your job photos off your phone, shoot a day on your site, release the work and build you a page you send with every quote.",
    micro: "Opens a WhatsApp chat with Alex. No form, no portal, no logins.",
    trust_line: "Every deliverable has a date on your contract.",
    proof_ref: "",
    visual: {
      label: "Proof Sprint",
      title: "One full turn of the loop",
      price: "R7,500 once-off",
      points: ["Camera Roll Rescue", "One capture day on your site", "Your Quote Pack page", "Ad account in your name"],
    },
  },
  fact_strip: { layout: "band", items: ["R7,500 once-off", "Dates on the contract", "Delivered or refunded", "You own everything"] },
  problem: {
    layout: "split",
    eyebrow: "Where work comes from",
    headline: "You've got the skill and the proof. Not the reach.",
    symptoms: [
      "You live on referrals, and nobody can turn referrals up.",
      "You buy marketplace leads and end up one of four quotes.",
      "You post at night after quoting, until the week you're busy.",
      "Ten years of finished jobs sit in your camera roll.",
    ],
    punchline:
      "None of that is a skill problem. It's a reach problem. You want calls that start with \"I saw your work\", not \"what do you charge?\".",
  },
  offer: {
    layout: "cards",
    eyebrow: "The offer",
    headline: "What R7,500 once-off buys",
    intro: "One complete turn of the loop on one play. Every item is named on the contract with a date.",
    cards: [
      { title: "Camera Roll Rescue", body: "Your phone and your foreman's pulled, backed up to a drive you own, and sorted by job and before/after." },
      { title: "One capture day", body: "On your site, inside your working day. The work is the subject. No script, no chair, no pieces to camera." },
      { title: "Released, and a page you own", body: "The material produced and released, plus your Quote Pack page with a WhatsApp button, built to send with every quote." },
      { title: "Set up in your name", body: "Ad account, pixel, page build and campaign research, all on your account, so it stays yours." },
    ],
  },
  included: {
    layout: "checklist",
    eyebrow: "Everything on the contract",
    headline: "The full list, in writing",
    items: [
      "Phone photos backed up to a drive that's yours",
      "Library sorted by job, trade and before/after pair",
      "Best back-catalogue work selected and treated",
      "One capture day plus a booked rain-date",
      "Production and release of the material",
      "Quote Pack conversion page on a page you own",
      "Three saved WhatsApp replies in your own words",
      "Ad account and pixel set up in your name",
      "Kitchen Table Sheet: costs, dates and what you keep",
      "One client per trade inside your working radius",
    ],
  },
  process: {
    layout: "cards",
    eyebrow: "How it runs",
    headline: "The order it happens in",
    intro: "Scope, timeline, price, exclusions — the way you quote. Every step carries a date.",
    steps: [
      { title: "The call with Alex", body: "Your last ten jobs, your quiet months, your two-crew ceiling. Then one play, or an honest no." },
      { title: "Signature", body: "Contract with a date on every deliverable. Capture day and rain-date fixed there and then." },
      { title: "Camera Roll Rescue", body: "Before anything new is shot, your existing work comes off the phones and gets sorted." },
      { title: "Capture day", body: "On your site, in your gear. The camera is on the work, not on you." },
      { title: "Approved and released", body: "You see the first cut before anyone else. Nothing goes out without your yes." },
      { title: "Sprint review", body: "What was delivered and what it did. Monthly work is a separate decision." },
    ],
  },
  guarantee: {
    layout: "cards",
    eyebrow: "The guarantee",
    headline: "We guarantee what we control. Nothing else.",
    intro: "",
    cards: [
      { title: "Delivered by the date", body: "Miss a date on our side and the R7,500 is refunded in full. You keep everything already produced." },
      { title: "One free re-shoot", body: "If the capture day produces work you won't put your name on, we re-shoot once at our cost." },
      { title: "Your veto", body: "Nothing is published until you say yes. You can kill any piece, for any reason, even after it's out." },
      { title: "It's yours if you stop", body: "Ad account, footage, edits and page are in your name and stay yours." },
    ],
    fine_print: [
      "Media spend is not included. It sits on your card, in your account, pausable by you.",
      "No guaranteed enquiries, jobs, bookings, cost-per-lead or return.",
      "The refund covers our fee only, never media spend.",
      "Dates move if you postpone the capture day, site access fails, or weather forces the rain-date.",
      "We do not answer your customers. Someone in your business is named before launch.",
    ],
  },
  objection: {
    layout: "quote",
    quote: "Who else in Cape Town have you done this for?",
    headline: "Nobody yet. Here's what you can hold us to instead.",
    body: "We're a new company with no client results, and we won't borrow anybody else's. What you get is a list of deliverables, a date against each one, and your money back if we miss one.",
  },
  about: {
    layout: "split",
    eyebrow: "Who you're dealing with",
    headline: "A Cape Town distribution agency",
    paragraphs: [
      "We put proof out, in volume, consistently, and hand you the account and the assets so it's yours.",
      "Alex runs the call himself. One conversation, on the phone or on your site. Not a sales team.",
    ],
    facts: [
      "Registered company 2026/283212/07",
      "Founder built and sells the WatchSchedule SaaS",
      "120+ automation builds",
      "Triple Meta certified, five Google specialisations",
    ],
    signoff: "Alex",
  },
  faq: {
    layout: "accordion",
    headline: "Questions trades ask before they book",
    items: [
      { question: "Is the ad money included, or on top?", answer: "On top, on purpose. Media spend sits on your own card in your own ad account, set by you and pausable by you. The R7,500 is our fee." },
      { question: "Do I have to be on camera?", answer: "No. The work is the subject: close-ups, the fix, the rescue job. Your foreman or a crew member can carry the parts you don't want to." },
      { question: "How long is the capture day?", answer: "One day on your site, inside your working day. Alex gives you the exact hours on the call before you sign, and we keep to them." },
      { question: "Will you work with my competition down the road?", answer: "No. One client per trade inside an agreed radius, written into the contract. The radius comes from where your last ten jobs actually were." },
      { question: "Am I tied in after the sprint?", answer: "No. It's once-off. Monthly work is a separate decision after the sprint review, month-to-month with notice." },
      { question: "What if it brings more work than two crews can do?", answer: "Spend is tied to your diary: up before a window, paused when both crews are committed. It's your account, so you hold the pause button." },
    ],
  },
  final_cta: {
    layout: "dark",
    headline: "Ready to put your work in front of strangers?",
    lines: ["One call with Alex.", "R7,500 once-off. Every date on the contract."],
    micro: "Capture days are limited before the mid-December shutdown. Ask Alex what's left.",
  },
  footer: { disclaimer: "No result is promised. We guarantee delivery of named deliverables by named dates and nothing beyond that." },
};

/** What the AA v3 page was given, for the figures check in tests. */
export const AA_V3_SOURCE = `Proof Sprint R7,500 once-off. Registration 2026/283212/07. Founder built WatchSchedule, 120+ automation builds. Triple Meta certification and five Google specialisations. WhatsApp +27671434792.`;

// ---------------------------------------------------------------------------
// FICTIONAL: a pool renovation company with before/after photos
// ---------------------------------------------------------------------------

export const POOLS_IDENTITY: ClientIdentity = {
  businessName: "Blue Line Pools",
  contactName: "Sam",
  phone: "+27 21 555 0142",
  whatsapp: "+27 82 555 0142",
  website: null,
  instagram: "@bluelinepools",
  address: "Durbanville, Cape Town",
};

export const POOLS_BRAND: BrandProfile = {
  colour_primary: "#0b3d5c",
  colour_secondary: "#06263a",
  colour_accent: "#ffb703",
  colour_background: null,
  colour_text: null,
  font_heading: "Bebas Neue",
  font_body: "Barlow",
  imagery_style: "bright daylight water, before/after pairs",
  lighting: null,
  mood: "confident, practical, sunny",
  composition_notes: null,
  never_do: "no pastel colours",
};

export const POOLS_PAGE: PageSpec = {
  ...emptySections(),
  order: ["hero", "fact_strip", "proof_gallery", "services", "process", "comparison", "cta_band", "faq", "contact", "final_cta"],
  theme: {
    heading_font: "bebas_neue",
    body_font: "barlow",
    radius: "sharp",
    border: "bold",
    shadow: "none",
    button: "offset",
    button_case: "upper",
    heading_case: "upper",
    surface: "light",
    hero_tone: "dark",
    eyebrow: "rule",
    density: "compact",
  },
  cta: { label: "Get a pool quote", target: "whatsapp" },
  hero: {
    layout: "photo",
    pill: "Pool renovations, Northern Suburbs",
    headline: "Swim before summer, not after it.",
    highlight: "not after it.",
    subheadline: "Resurfacing, tiling and pumps, booked in winter so your pool is ready when the heat arrives.",
    micro: "Send a photo of your pool on WhatsApp. We reply with a price range.",
    trust_line: "",
    proof_ref: "PRF-0101",
    visual: { label: "", title: "Fibreglass resurface", price: "Durbanville", points: [] },
  },
  fact_strip: { layout: "tiles", items: ["Winter bookings open", "Fixed written quote", "Local crew", "WhatsApp updates"] },
  proof_gallery: {
    layout: "before_after",
    eyebrow: "Recent work",
    headline: "Same pools. Different summer.",
    intro: "",
    items: [
      { proof_ref: "PRF-0102", caption: "Marble plaster, stained and rough" },
      { proof_ref: "PRF-0101", caption: "Resurfaced in fibreglass, Durbanville" },
      { proof_ref: "PRF-0104", caption: "Cracked waterline tiles" },
      { proof_ref: "PRF-0103", caption: "New mosaic waterline, Bellville" },
    ],
  },
  services: {
    layout: "tiles",
    eyebrow: "What we do",
    headline: "One crew for the whole pool",
    intro: "",
    items: [
      { title: "Resurfacing", body: "Fibreglass or marble plaster over a tired, rough or leaking shell." },
      { title: "Waterline tiling", body: "Mosaic and border tiles replaced, levelled and grouted." },
      { title: "Pumps and filters", body: "Sized, supplied and fitted, with the old kit taken away." },
      { title: "Leak detection", body: "Find the leak before you pay to fix the wrong thing." },
      { title: "Paving and coping", body: "Coping stones and surrounds lifted, relaid and sealed." },
      { title: "Green-to-clean", body: "A neglected pool brought back to clear water." },
    ],
  },
  process: {
    layout: "columns",
    eyebrow: "How it works",
    headline: "From photo to first swim",
    intro: "",
    steps: [
      { title: "Send a photo", body: "WhatsApp a picture of the pool. We reply with a price range." },
      { title: "Site visit", body: "Sam measures up and gives you a fixed written quote." },
      { title: "We book your dates", body: "Start and finish dates in writing, before you pay a deposit." },
      { title: "Fill and swim", body: "We balance the water and show you the new pump settings." },
    ],
  },
  comparison: {
    layout: "table",
    eyebrow: "Why book in winter",
    headline: "Book now or queue in November",
    us_label: "Booked in winter",
    them_label: "Booked in summer",
    rows: [
      { point: "Start date", us: "Within weeks", them: "Behind everyone else" },
      { point: "Curing time", us: "Cures before you need it", them: "Pool closed in peak season" },
      { point: "Choice of finish", us: "Full range in stock", them: "Whatever is left" },
    ],
  },
  cta_band: { layout: "accent", headline: "Winter is the cheapest time to fix a pool.", line: "Send a photo today and get your dates in writing." },
  faq: {
    layout: "columns",
    headline: "Questions before we quote",
    items: [
      { question: "Can you quote from a photo?", answer: "We can give a price range from a photo. The fixed quote comes after Sam measures up on site." },
      { question: "How long does resurfacing take?", answer: "Sam gives you the start and finish dates in writing with the quote, before any deposit." },
      { question: "Do you take the old pump away?", answer: "Yes. Old pumps and filters are removed when we fit the new ones." },
      { question: "Which areas do you cover?", answer: "The Northern Suburbs of Cape Town, from our base in Durbanville." },
    ],
  },
  contact: { layout: "split", eyebrow: "Talk to Sam", headline: "Get a price range today", body: "WhatsApp is quickest. Send a photo of the pool and your suburb." },
  final_cta: { layout: "accent", headline: "Ready for a pool you want to swim in?", lines: ["Send one photo.", "Get a price range back."], micro: "" },
  footer: { disclaimer: "" },
};

// ---------------------------------------------------------------------------
// FICTIONAL: a family dental practice, soft and calm
// ---------------------------------------------------------------------------

export const DENTAL_IDENTITY: ClientIdentity = {
  businessName: "Harbour Family Dental",
  contactName: "Dr Naidoo",
  phone: "+27 21 555 0199",
  whatsapp: null,
  website: "harbourfamilydental.example",
  instagram: null,
  address: "Hout Bay Main Road, Hout Bay",
};

export const DENTAL_BRAND: BrandProfile = {
  colour_primary: "#2a7f78",
  colour_secondary: null,
  colour_accent: "#2a7f78",
  colour_background: "#fbf7f2",
  colour_text: "#23302e",
  font_heading: "Playfair Display",
  font_body: "DM Sans",
  imagery_style: null,
  lighting: null,
  mood: "calm, gentle, reassuring",
  composition_notes: null,
  never_do: "never loud or salesy",
};

export const DENTAL_PAGE: PageSpec = {
  ...emptySections(),
  order: ["hero", "audience", "services", "about", "process", "faq", "contact", "final_cta"],
  theme: {
    heading_font: "playfair_display",
    body_font: "dm_sans",
    radius: "round",
    border: "none",
    shadow: "soft",
    button: "pill",
    button_case: "sentence",
    heading_case: "sentence",
    surface: "warm",
    hero_tone: "light",
    eyebrow: "pill",
    density: "airy",
  },
  cta: { label: "Call to book a check-up", target: "phone" },
  hero: {
    layout: "split",
    pill: "Hout Bay family dentist",
    headline: "A dentist your children won't dread.",
    highlight: "won't dread.",
    subheadline: "Unhurried check-ups for the whole family, with time to explain every step before we start.",
    micro: "Our front desk answers and finds a time that suits you.",
    trust_line: "",
    proof_ref: "",
    visual: { label: "New patients", title: "Family check-up", price: "", points: ["Children and adults", "Gentle cleaning", "Every step explained"] },
  },
  audience: {
    layout: "columns",
    eyebrow: "Is this you?",
    headline: "We're a good fit if",
    for_label: "You'll feel at home if",
    for_items: ["Your child is nervous about the dentist", "You want things explained before they happen", "You'd rather not be rushed"],
    not_label: "Not the right fit if",
    not_items: ["You need emergency surgery tonight"],
  },
  services: {
    layout: "list",
    eyebrow: "What we do",
    headline: "Everyday dentistry, done gently",
    intro: "",
    items: [
      { title: "Check-ups and cleaning", body: "A full check, a gentle clean and a plain-language plan." },
      { title: "Children's dentistry", body: "Short, calm visits that build trust from the first one." },
      { title: "Fillings", body: "Tooth-coloured fillings, numbed properly, explained first." },
    ],
  },
  about: {
    layout: "letter",
    eyebrow: "From Dr Naidoo",
    headline: "Why we take our time",
    paragraphs: [
      "Most people who avoid the dentist had one rushed, painful visit years ago. We'd like yours to be different.",
      "We book longer appointments so there is time to talk, to stop when you need to, and to explain what we see.",
    ],
    facts: [],
    signoff: "Dr Naidoo",
  },
  process: {
    layout: "timeline",
    eyebrow: "Your first visit",
    headline: "What happens when you come in",
    intro: "",
    steps: [
      { title: "A conversation first", body: "We ask what worries you before anyone looks in your mouth." },
      { title: "A gentle check", body: "We look, explain what we see, and agree what happens next." },
      { title: "A plan you understand", body: "You leave with a plain-language plan and no pressure to start today." },
    ],
  },
  faq: {
    layout: "accordion",
    headline: "Questions parents ask",
    items: [
      { question: "What age should my child first visit?", answer: "Bring them along to your own check-up first, so the chair is familiar before it's their turn." },
      { question: "Can I stay in the room with my child?", answer: "Yes. Parents are welcome to stay for the whole visit." },
      { question: "Do you see adults too?", answer: "Yes. We see the whole family, often in back-to-back appointments." },
    ],
  },
  contact: { layout: "cards", eyebrow: "Find us", headline: "Visit or call the practice", body: "" },
  final_cta: { layout: "card", headline: "Book a calm, unhurried check-up.", lines: ["For you, your children, or both."], micro: "" },
  footer: { disclaimer: "" },
};
