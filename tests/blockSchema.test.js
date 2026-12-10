import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { BLOCK_TYPES, choices, SCHEMA_VERSION, settingsOf } from "../src/site/blockSchema.js";
import { isAppName, isReserved, pageToSave, slugify, slugProblem, starterPages, upgradePage } from "../src/site/siteUtils.js";
import { startVite } from "./ssr.js";

// The page format (src/site/blockSchema.json) is the one list of what a block may hold.
// These keep the editor's own list (puckConfig.jsx) and the server's copies in step with it.

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = JSON.parse(read("../src/site/blockSchema.json"));
const examples = JSON.parse(read("./slugExamples.json"));

let app;
let config;

before(async () => {
  app = await startVite();
  const { buildConfig } = await app.load("/src/site/puckConfig.jsx");
  config = buildConfig({ pages: [{ slug: "about", title: "About" }], current: "" });
});

after(async () => {
  await app?.close();
});

// The editor's kinds of field that can hold each kind of setting.
const FIELDS = {
  text: ["text", "textarea", "select"],
  richtext: ["richtext"],
  link: ["text"],
  image: ["custom"],
  images: ["custom"],
  number: ["number"],
  boolean: ["radio", "select"],
  // custom: a choice drawn with help under it (sourceField.jsx). It still lists the format's options.
  choice: ["radio", "select", "custom"],
  // custom: a list drawn with its own boxes (listField.jsx), like a team's people.
  list: ["array", "custom"],
  slot: ["slot"],
};
const IN_AN_ITEM = ["text", "richtext", "link", "image", "number", "choice", "boolean"];

test("the page format is well formed", () => {
  assert.equal(schema.version, SCHEMA_VERSION);
  assert.ok(Number.isInteger(SCHEMA_VERSION) && SCHEMA_VERSION >= 1);
  assert.equal(BLOCK_TYPES.length, 21);
  const check = (where, setting, kinds) => {
    assert.ok(kinds.includes(setting.kind), `${where}: ${setting.kind}`);
    if (setting.kind === "choice") {
      assert.ok(Array.isArray(setting.values) && setting.values.length > 0, where);
      assert.equal(new Set(setting.values).size, setting.values.length, where);
      for (const value of setting.values) assert.ok(typeof value === "string" || Number.isInteger(value), where);
    }
    if (setting.kind === "list" || setting.kind === "images") {
      for (const [name, inner] of Object.entries(setting.item)) check(`${where}.${name}`, inner, IN_AN_ITEM);
      // A list's own limit, when it has one, is below every list's (MAX_LIST on the server).
      if (Object.hasOwn(setting, "max")) assert.ok(Number.isInteger(setting.max) && setting.max >= 1 && setting.max <= 40, where);
    } else {
      assert.ok(!Object.hasOwn(setting, "max"), `${where}: only a list has a max`);
    }
    if (setting.kind === "images") assert.ok(Object.values(setting.item).some((inner) => inner.kind === "image"), where);
    if (setting.kind === "slot") for (const type of setting.disallow || []) assert.ok(BLOCK_TYPES.includes(type), where);
  };
  for (const type of BLOCK_TYPES) {
    for (const [name, setting] of Object.entries(settingsOf(type))) {
      assert.match(name, /^[A-Za-z][A-Za-z0-9_]{0,39}$/);
      assert.ok(!Object.hasOwn(schema.common, name), `${type}.${name} is every block's`);
      check(`${type}.${name}`, setting, Object.keys(FIELDS));
    }
  }
  for (const setting of Object.values(schema.common)) assert.ok(IN_AN_ITEM.includes(setting.kind));
});

test("every setting in the editor is in the page format, and every one in the format is in the editor", () => {
  assert.deepEqual(Object.keys(config.components).sort(), [...BLOCK_TYPES].sort());
  assert.deepEqual(Object.keys(config.root.fields || {}).sort(), Object.keys(schema.root).sort());
  // Every block is in the menu the owner picks from, once.
  const offered = Object.values(config.categories).flatMap((category) => category.components);
  assert.deepEqual([...offered].sort(), [...BLOCK_TYPES].sort());

  for (const type of BLOCK_TYPES) {
    const { fields, defaultProps } = config.components[type];
    const settings = settingsOf(type);
    assert.deepEqual(Object.keys(fields).sort(), Object.keys(settings).sort(), type);
    for (const [name, field] of Object.entries(fields)) {
      const setting = settings[name];
      const where = `${type}.${name}`;
      assert.ok(FIELDS[setting.kind].includes(field.type), `${where}: a ${field.type} field cannot hold ${setting.kind}`);
      if (setting.kind === "choice") {
        assert.deepEqual(field.options.map((option) => option.value), setting.values, where);
        for (const option of field.options) assert.ok(option.label, where);
      }
      if (setting.kind === "list" && field.type === "custom") {
        // Drawn by ListField: a box for each of the item's settings, a photo box for a photo.
        assert.deepEqual(field.itemFields.map((inner) => inner.name).sort(), Object.keys(setting.item).sort(), where);
        for (const inner of field.itemFields) assert.equal(inner.kind === "photo", setting.item[inner.name].kind === "image", `${where}.${inner.name}`);
        assert.equal(field.max, setting.max ?? 40, where);
        assert.ok(Object.keys(field.newItem).every((key) => Object.hasOwn(setting.item, key)), where);
      } else if (setting.kind === "list") {
        assert.ok(!setting.max || field.max === setting.max, `${where}: the editor stops at the format's max`);
        assert.deepEqual(Object.keys(field.arrayFields).sort(), Object.keys(setting.item).sort(), where);
        assert.ok(Object.keys(field.defaultItemProps).every((key) => Object.hasOwn(setting.item, key)), where);
        for (const [inner, innerField] of Object.entries(field.arrayFields)) {
          assert.ok(FIELDS[setting.item[inner].kind].includes(innerField.type), `${where}.${inner}`);
        }
      }
      if (setting.kind === "slot") assert.deepEqual(field.disallow, setting.disallow || [], where);
    }
    // What a new block starts with is made of the block's own settings, and of allowed choices.
    for (const [name, value] of Object.entries(defaultProps)) {
      assert.ok(Object.hasOwn(settings, name), `${type} starts with ${name}, which is not a setting`);
      if (settings[name].kind === "choice") assert.ok(settings[name].values.includes(value), `${type}.${name} starts as ${value}`);
      if (settings[name].kind === "list") {
        for (const item of value) assert.ok(Object.keys(item).every((key) => Object.hasOwn(settings[name].item, key)), `${type}.${name}`);
      }
    }
  }
});

test("a choice named on one side only is caught", () => {
  assert.deepEqual(choices("Hero", "tone", { plain: "Plain", brand: "Your color" }), [
    { label: "Your color", value: "brand" },
    { label: "Plain", value: "plain" },
  ]);
  assert.deepEqual(choices("Heading", "level", { 2: "Large", 3: "Small" }).map((option) => option.value), [2, 3]);
  assert.throws(() => choices("Hero", "tone", { brand: "Your color" }), /choices/);
  assert.throws(() => choices("Hero", "tone", { brand: "a", plain: "b", loud: "c" }), /choices/);
  assert.throws(() => choices("Hero", "title", {}), /not a choice/);
  assert.throws(() => choices("Hero", "nope", {}), /no Hero.nope/);
});

test("the pages a new site starts with are in the page format", () => {
  const walk = (blocks) => {
    for (const block of blocks) {
      const settings = settingsOf(block.type);
      for (const [name, value] of Object.entries(block.props)) {
        if (name === "id") continue;
        assert.ok(Object.hasOwn(settings, name), `${block.type}.${name}`);
        if (settings[name].kind === "choice") assert.ok(settings[name].values.includes(value), `${block.type}.${name}`);
        if (settings[name].kind === "slot") walk(value);
      }
    }
  };
  for (const page of starterPages("Ann Co")) {
    assert.equal(page.data.schema_version, SCHEMA_VERSION);
    walk(page.data.content);
  }
});

test("a page carries the format it is in", () => {
  const old = { content: [{ type: "Text", props: { id: "a", text: "one" } }] };
  const upgraded = upgradePage(old);
  assert.equal(upgraded.schema_version, SCHEMA_VERSION);
  assert.deepEqual(upgraded.content[0].props, { id: "a", html: "<p>one</p>" });
  assert.equal(upgradePage(undefined).schema_version, SCHEMA_VERSION);
  // What is saved says so too, and holds nothing but the page.
  assert.deepEqual(pageToSave({ ...upgraded, zones: {} }), { schema_version: SCHEMA_VERSION, content: upgraded.content, root: upgraded.root });
});

test("addresses are made the same way as on the server", () => {
  for (const [text, slug] of examples.slugify) assert.equal(slugify(text), slug, JSON.stringify(text));
  for (const [text, is] of examples.appName) assert.equal(isAppName(text), is, JSON.stringify(text));
});

test("a reserved address is refused before the server has to", () => {
  assert.equal(isReserved("billing", "site"), true);
  assert.equal(isReserved("my-capleki", "site"), true);
  assert.equal(isReserved("acme-windows", "site"), false);
  assert.equal(isReserved("assets", "page"), true);
  // A page may be called something a site may not.
  assert.equal(isReserved("support", "page"), false);
  assert.match(slugProblem("billing", "site"), /taken/);
  assert.match(slugProblem("assets", "page"), /website itself/);
  assert.equal(slugProblem("support", "page"), null);
  assert.equal(slugProblem("billing"), null);
  assert.match(slugProblem("Billing", "site"), /lower-case/);
});

// In the full repository the server keeps its own copies (it is also deployed without this
// folder). They have to be these files exactly. In a copy of the website alone there is
// no server folder, and the server's own test is the one that checks.
test("the server's copies of the shared files are the same", (t) => {
  const pairs = [
    ["../src/site/blockSchema.json", "../../server/site_shared/blockSchema.json"],
    ["../src/site/reservedSlugs.json", "../../server/site_shared/reservedSlugs.json"],
    ["./slugExamples.json", "../../server/tests/slugExamples.json"],
  ];
  if (!existsSync(new URL("../../server/site_shared", import.meta.url))) return t.skip("no server folder here");
  for (const [mine, theirs] of pairs) assert.equal(read(theirs), read(mine), mine);
});
