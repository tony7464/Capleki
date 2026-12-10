import schema from "./blockSchema.json" with { type: "json" };

// The page format, read from blockSchema.json: for each block, the settings it may have and
// the kind of each (text, richtext, link, image, images, number, choice, boolean, list,
// slot). The server checks every page against a copy of the same file
// (server/site_shared, where the rule for changing it is written down), so what the
// editor offers and what the server keeps cannot drift apart.

// The format's number. A page's data carries it as schema_version.
export const SCHEMA_VERSION = schema.version;
export const BLOCK_TYPES = Object.keys(schema.blocks);

// One setting of a block as the format describes it: { kind, values, item, disallow }.
export function settingOf(type, name) {
  const found = schema.blocks[type]?.[name];
  if (!found) throw new Error(`The page format has no ${type}.${name}.`);
  return found;
}

// The settings of a block, by name.
export function settingsOf(type) {
  return schema.blocks[type] || {};
}

// The options of a choice, for the editor: the format's values, in its order, each with the
// words the owner sees. labels: { value: words }. Throws when the two do not match, so a
// choice added on one side only is caught by the tests and not by an owner.
export function choices(type, name, labels) {
  const { kind, values } = settingOf(type, name);
  if (kind !== "choice") throw new Error(`${type}.${name} is not a choice.`);
  const named = Object.keys(labels);
  if (named.length !== values.length || values.some((value) => !Object.hasOwn(labels, String(value)))) {
    throw new Error(`${type}.${name} has the choices ${values.join(", ")}, but the editor names ${named.join(", ")}.`);
  }
  return values.map((value) => ({ label: labels[String(value)], value }));
}
