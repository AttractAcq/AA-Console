// What a strict tool schema may contain.
//
// The submit tool is sent with `strict: true`, which buys a guarantee worth
// having — the arguments validate against the schema, so the persistence layer
// never defends against a malformed payload. The price is that the API accepts
// only a subset of JSON Schema and rejects the rest outright:
//
//   Anthropic 400: tools.0.custom: For 'array' type, property 'maxItems' is
//   not supported
//
// That rejection is total. Every run of the agent fails, the message names a
// keyword rather than an agent, and nothing catches it until somebody presses
// the button in production — which is exactly how it reached production.
//
// So the schema is checked before it is sent. The list is empirical: keywords
// observed or expected to be refused for strict tools, not a general opinion
// about JSON Schema. Non-strict tools (Master AI's, for instance) are not
// subject to this and are deliberately not checked.
//
// The remedy is never to soften the constraint. It is to enforce it in code
// after the model answers, which is what this codebase does everywhere else:
// a limit the model is merely asked to respect is not a limit.

/** Keywords the API refuses on a strict tool schema. */
export const UNSUPPORTED_STRICT_KEYWORDS = [
  "maxItems",
  "minItems",
  "uniqueItems",
  "maxLength",
  "minLength",
  "pattern",
  "format",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minProperties",
  "maxProperties",
  "default",
] as const;

const UNSUPPORTED = new Set<string>(UNSUPPORTED_STRICT_KEYWORDS);

/** Every object in an Anthropic strict tool must explicitly close extra keys. */
export function missingStrictObjectClosures(schema: unknown, path = ""): string[] {
  if (Array.isArray(schema)) {
    return schema.flatMap((item, i) => missingStrictObjectClosures(item, `${path}[${i}]`));
  }
  if (!schema || typeof schema !== "object") return [];
  const object = schema as Record<string, unknown>;
  const found = object.type === "object" && object.additionalProperties !== false
    ? [path || "(root)"] : [];
  for (const [key, value] of Object.entries(object)) {
    found.push(...missingStrictObjectClosures(value, path ? `${path}.${key}` : key));
  }
  return found;
}

/**
 * Every place an unsupported keyword appears, as a dotted path.
 *
 * Paths rather than a boolean, because "this schema is invalid" sends whoever
 * is debugging back to reading the whole thing. `properties.ideas.maxItems` is
 * the fix, stated.
 */
export function unsupportedStrictKeywords(schema: unknown, path = ""): string[] {
  if (Array.isArray(schema)) {
    return schema.flatMap((item, i) => unsupportedStrictKeywords(item, `${path}[${i}]`));
  }
  if (!schema || typeof schema !== "object") return [];

  const found: string[] = [];
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    const here = path ? `${path}.${key}` : key;
    // A property legitimately NAMED "pattern" or "default" is a property, not a
    // keyword — so anything directly under `properties` is skipped as a name
    // and only descended into.
    const isPropertyName = path.endsWith("properties");
    if (!isPropertyName && UNSUPPORTED.has(key)) {
      found.push(here);
      continue;
    }
    found.push(...unsupportedStrictKeywords(value, here));
  }
  return found;
}

/**
 * Properties declared on an object but omitted from `required`.
 *
 * OpenAI `strict: true` json_schema refuses that shape outright:
 *
 *   Invalid schema for response_format 'submit_concept' ... Missing 'background'.
 *
 * PR #51 added `background` and `visual_treatment` to properties and left
 * `required` as it was. Every image concept then 400'd before a token was
 * spent. Anthropic is looser about optional keys; OpenAI is not — every key
 * in `properties` must also appear in `required`.
 */
export function missingStrictRequired(schema: unknown, path = ""): string[] {
  if (Array.isArray(schema)) {
    return schema.flatMap((item, i) => missingStrictRequired(item, `${path}[${i}]`));
  }
  if (!schema || typeof schema !== "object") return [];

  const obj = schema as Record<string, unknown>;
  const found: string[] = [];
  const properties = obj.properties;
  if (properties && typeof properties === "object" && !Array.isArray(properties)) {
    const required = Array.isArray(obj.required)
      ? new Set(obj.required.filter((key): key is string => typeof key === "string"))
      : new Set<string>();
    for (const key of Object.keys(properties as Record<string, unknown>)) {
      if (!required.has(key)) {
        found.push(path ? `${path}.${key}` : key);
      }
    }
  }

  for (const [key, value] of Object.entries(obj)) {
    const here = path ? `${path}.${key}` : key;
    found.push(...missingStrictRequired(value, here));
  }
  return found;
}

// ---------------------------------------------------------------------------
// Conforming a non-strict submission
// ---------------------------------------------------------------------------
//
// Some schemas are too large for strict mode: the API compiles a strict
// schema into a grammar and refuses one that would be too big ("The compiled
// grammar is too large"). Those tools go out non-strict, so the shape is no
// longer guaranteed. conformToSchema restores the guarantee in code: it fills
// what was left out with the schema's "unused" value (empty string, empty
// array, false), drops properties the schema does not know, and reports every
// wrong type or out-of-enum value so the model can fix it.

interface SchemaNode {
  type?: string;
  enum?: unknown[];
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
}

/** The value a missing field takes: what the strict schema would call "not used". */
function emptyFor(node: SchemaNode): unknown {
  if (node.enum) return node.enum.includes("") ? "" : node.enum[0];
  switch (node.type) {
    case "string": return "";
    case "array": return [];
    case "boolean": return false;
    case "object": return conformToSchema(node, {}).value;
    default: return null;
  }
}

export function conformToSchema(schema: unknown, input: unknown, path = ""): { value: unknown; problems: string[] } {
  const node = (schema ?? {}) as SchemaNode;
  const at = path || "the submission";
  const problems: string[] = [];
  if (node.type === "object" && node.properties) {
    if (input === undefined || input === null) return { value: emptyFor(node), problems };
    if (typeof input !== "object" || Array.isArray(input)) return { value: emptyFor(node), problems: [`${at} must be an object.`] };
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(node.properties)) {
      const raw = (input as Record<string, unknown>)[key];
      if (raw === undefined || raw === null) { out[key] = emptyFor(child); continue; }
      const r = conformToSchema(child, raw, path ? `${path}.${key}` : key);
      out[key] = r.value;
      problems.push(...r.problems);
    }
    return { value: out, problems };
  }
  if (node.type === "array") {
    if (input === undefined || input === null) return { value: [], problems };
    if (!Array.isArray(input)) return { value: [], problems: [`${at} must be a list.`] };
    const out = input.map((item, i) => {
      const r = conformToSchema(node.items, item, `${at}[${i}]`);
      problems.push(...r.problems);
      return r.value;
    });
    return { value: out, problems };
  }
  if (node.enum) {
    if (!node.enum.includes(input)) return { value: emptyFor(node), problems: [`${at} is ${JSON.stringify(input)}; use one of ${node.enum.map((v) => JSON.stringify(v)).join(", ")}.`] };
    return { value: input, problems };
  }
  if (node.type === "string") return typeof input === "string" ? { value: input, problems } : { value: "", problems: [`${at} must be text.`] };
  if (node.type === "boolean") return typeof input === "boolean" ? { value: input, problems } : { value: false, problems: [`${at} must be true or false.`] };
  if (node.type === "number" || node.type === "integer") {
    return typeof input === "number" && Number.isFinite(input) && (node.type === "number" || Number.isInteger(input))
      ? { value: input, problems }
      : { value: 0, problems: [`${at} must be a ${node.type === "integer" ? "whole number" : "number"}.`] };
  }
  return { value: input, problems };
}
