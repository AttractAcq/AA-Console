// The illustration palette. Neutrals and fixed semantic colours (money is
// green, gold is gold, water is blue) are the same for every client; the
// accent and its tints follow the client's brand (--accent from the page
// builder theme), so every drawing carries the brand without losing meaning.

export const PALETTE_CSS = `
:root{
  --ink:#1d1f27;--paper:#ffffff;
  --n1:#f1f3f6;--n2:#dfe3ea;--n3:#c3cad6;--n4:#9aa3b5;--n5:#6b748a;--n6:#454d61;
  --acc:var(--accent,#6f00ff);
  --acc2:color-mix(in srgb,var(--acc) 72%,#000);
  --acc3:color-mix(in srgb,var(--acc) 26%,#fff);
  --money:#6cc47a;--money2:#3f9c50;--money3:#b4e6bb;
  --gold:#f6c242;--gold2:#e09b1a;--gold3:#ffe29a;
  --sky:#8dbcf6;--sky2:#6aa3ee;--sky3:#d3e6fd;--water:#3f7fe0;--water2:#2a5fbf;--blue:#3b82f6;
  --red:#ec5b55;--red2:#c63f3a;--orange:#f59b3a;
  --wood:#c98b55;--wood2:#a86d3d;--leaf:#5fb86b;--leaf2:#3f9150;
  --pink:#f7aebd;--pink2:#ec8aa0;
}`;
