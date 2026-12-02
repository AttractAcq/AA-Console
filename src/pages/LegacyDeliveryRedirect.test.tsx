import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { expect, it } from "vitest";

import { legacyDeliveryRedirects } from "../config/navigation";
import { LegacyCampaignRedirect, LegacyDeliveryRedirect } from "./LegacyDeliveryRedirect";

function Landed() {
  const { pathname, search } = useLocation();
  return <span data-testid="landed">{pathname + search}</span>;
}

function go(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        {Object.keys(legacyDeliveryRedirects).map((from) => (
          <Route key={from} path={`/clients/:clientId/delivery/${from}`}
            element={<LegacyDeliveryRedirect from={from} />} />
        ))}
        <Route path="/clients/:clientId/delivery/campaign-execution/:campaignId"
          element={<LegacyCampaignRedirect />} />
        <Route path="*" element={<Landed />} />
      </Routes>
    </MemoryRouter>,
  );
}

it.each([
  ["intelligence", "/clients/c1/delivery/intelligence-os"],
  ["strategy", "/clients/c1/delivery/intelligence-os?view=strategy"],
  ["proof-bank", "/clients/c1/delivery/proof-production-factory"],
  ["ideation", "/clients/c1/delivery/content-production-factory"],
  ["create", "/clients/c1/delivery/content-production-factory?tab=create"],
  ["edit-repurpose", "/clients/c1/delivery/content-production-factory?tab=edit"],
  ["approvals", "/clients/c1/delivery/approval-inbox"],
  ["media", "/clients/c1/delivery/content-production-factory?tab=assets"],
  ["distribution", "/clients/c1/delivery/content-distribution"],
  ["reporting", "/clients/c1/delivery/attribution-os"],
  ["campaign-execution", "/clients/c1/delivery/campaign-factory"],
  ["conversion", "/clients/c1/delivery/website-studio"],
  ["sales", "/clients/c1/delivery/sales-os?tab=agents"],
  // Pipeline moved to Attribution OS in phase 3 item 11, so the redirect
  // follows it. Left pointing at sales-os?tab=leads it would land on a tab
  // that no longer exists, which is worse than no redirect at all.
  ["prospects-leads", "/clients/c1/delivery/attribution-os?tab=leads"],
  ["economics", "/clients/c1/delivery/attribution-os?tab=economics"],
])("sends the archived %s page to its v6 replacement", (from, expected) => {
  go(`/clients/c1/delivery/${from}`);
  expect(screen.getByTestId("landed").textContent).toBe(expected);
});

it("keeps the query the old link carried, in preference to the default", () => {
  // `media` defaults to the top of Assets, but this link named a library, and
  // Assets kept v1's tab ids so the name still resolves.
  go("/clients/c1/delivery/media?tab=video-library");
  expect(screen.getByTestId("landed").textContent)
    .toBe("/clients/c1/delivery/content-production-factory?tab=video-library");
});

it("carries a brief through to the tab that can show it", () => {
  go("/clients/c1/delivery/ideation?tab=briefs&brief=b-7");
  expect(screen.getByTestId("landed").textContent)
    .toBe("/clients/c1/delivery/content-production-factory?tab=briefs&brief=b-7");
});

it.each(["v1", "v2"])("keeps a historical Strategy %s bookmark in Strategy", (version) => {
  go(`/clients/c1/delivery/strategy?view=${version}&tab=offer-strategy`);
  expect(screen.getByTestId("landed").textContent)
    .toBe("/clients/c1/delivery/intelligence-os?view=strategy&tab=offer-strategy");
});

it.each([
  ["edit-repurpose?tab=overview", "content-production-factory?tab=edit"],
  ["reporting?tab=attribution", "attribution-os?tab=overview"],
  ["campaign-execution?tab=overview", "campaign-factory"],
  ["conversion?tab=primary-landing-pages", "website-studio?tab=landing-pages"],
  ["conversion?tab=secondary-offer-pages", "website-studio?tab=offer-pages"],
  ["sales?tab=overview", "sales-os?tab=agents"],
  ["economics?tab=overview", "attribution-os?tab=economics"],
  ["distribution?tab=paid", "meta-ads-studio?tab=paid"],
])("sends a retired %s tab to %s", (from, target) => {
  go(`/clients/c1/delivery/${from}`);
  expect(screen.getByTestId("landed").textContent)
    .toBe(`/clients/c1/delivery/${target}`);
});

it("keeps Organic Distribution tabs on their current module", () => {
  go("/clients/c1/delivery/distribution?tab=engine&source=old-link");
  expect(screen.getByTestId("landed").textContent)
    .toBe("/clients/c1/delivery/content-distribution?tab=engine&source=old-link");
});

it("sends one campaign's own legacy page to that campaign, not the list", () => {
  go("/clients/c1/delivery/campaign-execution/camp-9");
  expect(screen.getByTestId("landed").textContent)
    .toBe("/clients/c1/delivery/campaign-factory/camp-9");
});
