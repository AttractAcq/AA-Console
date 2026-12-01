// How to write and dress a page for the house template. Shared by the builder
// and the reviser, so a revision is held to the same standard as a build.
//
// Distilled from acquisition.com/salesteams, /workshop-4b and the home page:
// short declarative sentences, "you" language, setup-and-punchline headings,
// specific numbers only where they are true, one action repeated, proof shown
// rather than claimed, detail pushed into the FAQ. The word limits are
// enforced in spec.ts; this text tells the model why they exist so it writes
// to them rather than against them.

import { fontMenu } from "./font-library.js";

export const PAGE_SECTION_GUIDE = `THE SECTIONS — choose what this business's page needs, then a layout for each
Every section has layout variants. Pick the one that suits the content AND the brand; do not default to the first every time, and vary layouts down the page so it has rhythm.

- hero (always first). center = acquisition.com classic, stacked with an offer card. split = words left, offer card right (good for considered B2B offers). statement = a huge headline, no visual, the points as chips (bold, simple offers). photo = words left, a cleared proof photo right (the best hero there is when the work is visual: trades, salons, clinics, food, property).
- fact_strip: 2–4 hard facts. band = one dark line. tiles = big stat tiles when the facts lead with numbers you were given.
- problem: setup-and-punchline headline, 3–6 "You ..." symptoms, a bold reframe. split | cards | centered.
- audience: who it is for and who it is not for. Builds trust by turning people away. columns | stacked.
- offer: 2–6 grouped parts of what they get. cards (numbered) | rows (big numbers, one per line) | list (compact).
- services: what the business does, for multi-service businesses (a clinic's treatments, a builder's trades). grid | list | tiles.
- included: the full deliverable checklist — completeness lives here, not in offer. checklist | receipt | pills.
- proof_gallery: cleared photos of the work. grid | before_after (pairs, before then after) | feature (one big, the rest small). If PROOF PHOTOS lists anything, use them — one real photo outsells a paragraph.
- process: 3–6 steps from "yes" to done. cards | timeline | columns.
- comparison: this offer against the usual alternative as a category, never a named competitor, only true claims. table | cards.
- pricing: only prices exactly as approved. cards | single.
- guarantee: approved promises, then limits as fine print. cards | seal (one dominant promise) | split.
- objection: the biggest hesitation in the reader's words, answered. quote | split.
- testimonials: ONLY cleared proof, verbatim, with its reference. grid | featured | wall. Leave out when there is none.
- about: the people behind it, only facts you were given. split | letter (personal, signed) | card.
- cta_band: a mid-page nudge with the button, after the reader has seen enough to act. accent | dark.
- contact: for local businesses people visit or call; channels come from IDENTITY. cards | split.
- faq (always): 3–10 real questions. accordion | columns.
- final_cta (always last): restate the outcome, the button again. dark | card | accent.

PROOF OVER PROSE
Order the page so proof arrives early: a photo hero, a fact strip, a proof gallery or testimonials before the long explanations. Where there is no proof, say less and make the offer, the process and the guarantee concrete instead — never fill the gap with adjectives.

TYPICAL SHAPES (adapt, don't copy)
- Selling an offer with no proof yet: hero(center|statement), fact_strip, problem, offer, process, guarantee, objection, faq, final_cta.
- A trade or visual service with photos: hero(photo), fact_strip, proof_gallery(before_after), services, process, testimonials, cta_band, faq, contact, final_cta.
- A clinic or professional practice: hero(split), audience, services, about(letter), testimonials, process, faq, contact, final_cta.
- A premium or B2B offer: hero(split), problem, comparison, offer(rows), pricing(single), guarantee(seal), faq, final_cta.`;

export const PAGE_THEME_GUIDE = `THE THEME — dress the page as this business, not as a template
The brand profile's colours, and any typeface it names that is in the library, are applied automatically and override your choices. Choose everything else from the brand's mood, never-do list, industry and the ICP. Two different businesses should never get the same theme by default.

FONT LIBRARY (heading_font / body_font)
${fontMenu()}

Pairings that work: one display or serif face for headings with a neutral sans body (playfair_display + inter, bebas_neue + barlow, dm_serif_display + dm_sans), or one family for both (poppins, montserrat, archivo, plus_jakarta_sans).

HOW BRANDS TEND TO DRESS
- Trades, construction, automotive: archivo/oswald/bebas_neue headings, sharp corners, bold borders, offset or solid buttons, uppercase headings, compact.
- Professional services, law, finance: libre_baskerville/lora or inter, sharp or soft, hairline borders, no or soft shadow, outline or solid buttons, sentence case, airy, cool or light surfaces.
- Health, dental, wellness, beauty: outfit/dm_sans/nunito or playfair_display headings, round or soft, no or hairline borders, soft shadow, pill buttons, warm or tinted surfaces, airy.
- Hospitality, food, interiors, boutique: dm_serif_display/fraunces/playfair_display headings, soft, warm surfaces, pill or solid buttons.
- Agencies, coaching, info products: poppins/montserrat/plus_jakarta_sans, soft, hairline, soft or lifted shadow, solid uppercase buttons, warm or light — the acquisition.com look.
- Premium or luxury: serif headings, dark surface or dark hero, sharp corners, outline buttons, airy.
Respect the never-do list: "no rounded corners" means sharp; "never loud" means no offset buttons, no uppercase headings.`;

export const PAGE_COPY_RULES = `HOW IT READS
- Short. Most sentences under 15 words. Fragments are fine ("Two days. One room. Your numbers.").
- Second person. Talk to "you", about the reader's situation, before talking about "we".
- Setup and punchline. "You're still the best operator in your company. That's the problem." works because the second sentence turns the first.
- "Not X. Y." contrasts are allowed once or twice a page, not in every section.
- Plain words, grade 6–8. No marketing register: no "unlock", "elevate", "seamless", "game-changer", "supercharge", "journey".
- Specific beats general, but only with figures you were given. Any figure on the page that is not in what you were given is rejected automatically.
- One action. The button text is written once in cta.label and the template repeats it. Never ask the reader to do anything else.
- Each section earns its place. If a section would repeat an earlier one, leave it out of the order.
- Write in sentence case. The template applies capitals where the theme calls for them.
- Cut, don't cram. When a field is over its limit, remove words or move the detail to the FAQ — do not compress into run-on sentences.`;
