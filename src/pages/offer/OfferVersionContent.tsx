import type { ReactNode } from "react";

import type { Database, Json } from "../../types/database";

type Version = Database["public"]["Tables"]["service_offer_versions"]["Row"];

function asRecord(value: Json | undefined): Record<string, Json | undefined> {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function asText(value: Json | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

function asLines(value: Json | undefined) {
  return Array.isArray(value) ? value.map(asText).filter(Boolean) : [];
}

function List({ items, empty }: { items: string[]; empty: string }) {
  return items.length ? (
    <ul className="list-disc space-y-2 pl-5">
      {items.map((item, index) => <li key={index}>{item}</li>)}
    </ul>
  ) : <p className="text-muted-foreground">{empty}</p>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="space-y-1">
    <h5 className="font-semibold">{label}</h5>
    {children}
  </div>;
}

export function OfferVersionContent({ version }: { version: Version }) {
  const equation = asRecord(version.value_equation);
  const bonuses = Array.isArray(equation.bonuses) ? equation.bonuses.map(asRecord)
    .filter((bonus) => asText(bonus.name) || asText(bonus.value)) : [];
  const claims = Array.isArray(version.claims) ? version.claims
    .map((claim) => asText(claim) || asText(asRecord(claim).text)).filter(Boolean) : [];
  const margin = version.price_amount !== null && version.delivery_cost_estimate !== null
    ? version.price_amount - version.delivery_cost_estimate : null;
  const dimensions = [
    { label: "Dream outcome", description: "dream_outcome", mechanism: "dream_outcome_boost", mechanismLabel: "What makes the outcome more valuable" },
    { label: "Perceived likelihood of achievement", description: "likelihood", mechanism: "likelihood_mechanism", mechanismLabel: "What builds confidence" },
    { label: "Time delay", description: "time_delay", steps: "delay_reduction_steps", mechanismLabel: "How the offer reduces delay" },
    { label: "Effort and sacrifice", description: "effort_sacrifice", steps: "effort_reduction_steps", mechanismLabel: "How the offer reduces effort" },
  ];

  return <div className="mt-4 space-y-6 break-words text-sm leading-relaxed">
    <Field label="Offer promise"><p>{version.promise || "Not recorded."}</p></Field>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Audience"><p>{version.audience || "Not recorded."}</p></Field>
      <Field label="Price">
        <p>{version.price_amount === null ? "Not set" : `${version.price_amount} ${version.currency ?? ""}`}</p>
        {margin !== null && <p className="text-muted-foreground">Estimated gross contribution: {margin} {version.currency}</p>}
      </Field>
    </div>
    <section className="space-y-3">
      <h4 className="text-base font-semibold">Value Equation</h4>
      <div className="grid gap-3 sm:grid-cols-2">
        {dimensions.map(({ label, description, mechanism, steps, mechanismLabel }) => (
          <div key={label} className="space-y-3 rounded-lg border border-border p-4">
            <Field label={label}><p className="whitespace-pre-wrap">{asText(equation[description]) || "Not recorded."}</p></Field>
            <Field label={mechanismLabel}>
              {steps ? <List items={asLines(equation[steps])} empty="No steps recorded." />
                : <p className="whitespace-pre-wrap">{asText(mechanism ? equation[mechanism] : undefined) || "Not recorded."}</p>}
            </Field>
          </div>
        ))}
      </div>
    </section>
    <section className="space-y-4">
      <h4 className="text-base font-semibold">Irresistible Offer Formula</h4>
      <Field label="Core offer and deliverables"><List items={version.inclusions} empty="No deliverables recorded." /></Field>
      <Field label="Bonuses">
        {bonuses.length ? <ul className="space-y-2">
          {bonuses.map((bonus, index) => <li key={index} className="rounded-lg border border-border p-3">
            <p className="font-medium">{asText(bonus.name) || "Unnamed bonus"}</p>
            <p className="whitespace-pre-wrap">{asText(bonus.value)}</p>
            {asText(bonus.delivery_limit) && <p className="text-muted-foreground">Delivery terms: {asText(bonus.delivery_limit)}</p>}
          </li>)}
        </ul> : <p className="text-muted-foreground">No bonuses recorded.</p>}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        {[
          ["Guarantee and risk reversal", "risk_reversal"],
          ["Scarcity", "scarcity"],
          ["Urgency", "urgency"],
          ["Delivery limits", "delivery_limits"],
        ].map(([label, key]) => <Field key={key} label={label}>
          <p className="whitespace-pre-wrap">{asText(equation[key]) || "Not recorded."}</p>
        </Field>)}
      </div>
      <Field label="Exclusions"><List items={version.exclusions} empty="No exclusions recorded." /></Field>
      <Field label="Claims"><List items={claims} empty="No claims recorded." /></Field>
    </section>
  </div>;
}
