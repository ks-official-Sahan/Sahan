import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { NO_ADDRESS, PLACES } from "./places";

// Reads prisma/schema.prisma, so a new text or JSON field fails here until
// someone decides whether it can hold a media file's address.

function textFields(): { fields: Map<string, string>; tables: Map<string, string> } {
  // Line comments first: some contain "/*" as part of a path.
  const schema = readFileSync(new URL("../../../prisma/schema.prisma", import.meta.url), "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const fields = new Map<string, string>();
  const tables = new Map<string, string>();
  for (const [, model, body] of schema.matchAll(/^model (\w+) \{\n([\s\S]*?)^\}/gm)) {
    for (const line of body.split("\n")) {
      const field = /^\s+(\w+)\s+(String|Json)(\[\])?\??(?:\s|$)/.exec(line);
      if (field) fields.set(`${model}.${field[1]}`, field[2] + (field[3] ?? ""));
      const map = /^\s+@@map\("(\w+)"\)/.exec(line);
      if (map) tables.set(model, map[1]);
    }
  }
  return { fields, tables };
}

const registered = PLACES.flatMap((place) => [
  ...Object.keys(place.columns).map((column) => `${place.model}.${column}`),
  ...(place.file ? [place.file.accountId, place.file.publicId].map((column) => `${place.model}.${column}`) : []),
]);
const exempt = NO_ADDRESS.flatMap(({ fields }) => Object.entries(fields).flatMap(([model, names]) => names.split(" ").map((name) => `${model}.${name}`)));

test("every text and JSON field either is a registered place or is marked as holding no address", () => {
  const { fields } = textFields();
  assert.ok(fields.size > 200, "the schema was read");
  const known = new Set([...registered, ...exempt]);
  const undecided = [...fields.keys()].filter((field) => !known.has(field));
  assert.deepEqual(undecided, [], `Decide in lib/media/addresses/places.ts whether these can hold a media file's address: ${undecided.join(", ")}`);
});

test("no field is decided twice, and none that the schema no longer has", () => {
  const { fields } = textFields();
  const all = [...registered, ...exempt];
  assert.deepEqual(all.filter((field, i) => all.indexOf(field) !== i), []);
  assert.deepEqual(all.filter((field) => !fields.has(field)), []);
});

test("each place names its real table and reads its columns as what they are", () => {
  const { fields, tables } = textFields();
  for (const place of PLACES) {
    assert.equal(place.table, tables.get(place.model));
    for (const [column, kind] of Object.entries(place.columns)) assert.equal(fields.get(`${place.model}.${column}`), kind === "json" ? "Json" : "String", `${place.model}.${column}`);
  }
});
