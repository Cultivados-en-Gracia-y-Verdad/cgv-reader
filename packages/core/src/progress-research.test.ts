import assert from "node:assert/strict";
import { test } from "node:test";
import { applyProgressBundle, buildProgressBundle, progressKeysForBook } from "./progress-io.ts";
import { workshopProgressKeys } from "./reader-book.ts";

test("manual research and unfinished forms round-trip with only their study book", () => {
  const values = new Map<string, string>();
  const localStorage = { getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); } };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage } });
  const keys = workshopProgressKeys("romanos"), foreign = workshopProgressKeys("1juan");
  const research = { schema: "cgv.manual-research", schemaVersion: 1,
    context: { bookId: "romanos", datasetId: "synthetic", datasetVersion: "fixture-1" }, comparisons: [], explanations: [] };
  const forms = { schema: "cgv.manual-research-forms", schemaVersion: 1, bookId: "romanos", drafts: {} };
  localStorage.setItem(keys.manualResearch, JSON.stringify(research));
  localStorage.setItem(keys.manualComparisonDraft, JSON.stringify(forms));
  localStorage.setItem(keys.manualExplanationDraft, JSON.stringify(forms));
  localStorage.setItem(foreign.manualResearch, "DO NOT CHANGE FOREIGN WORK");
  const bundle = buildProgressBundle("romanos");
  assert.deepEqual(bundle.data[keys.manualResearch], research);
  assert.equal(bundle.data[foreign.manualResearch], undefined);
  for (const key of [keys.manualResearch, keys.manualComparisonDraft, keys.manualExplanationDraft]) {
    assert.ok(progressKeysForBook("romanos").some(entry => entry.key === key));
    values.delete(key);
  }
  const imported = applyProgressBundle({ ...bundle, data: { ...bundle.data, [foreign.manualResearch]: { corrupt: true } } });
  assert.equal(imported.restoredCount, 3);
  assert.deepEqual(JSON.parse(localStorage.getItem(keys.manualResearch)!), research);
  assert.equal(localStorage.getItem(foreign.manualResearch), "DO NOT CHANGE FOREIGN WORK");
  assert.equal(workshopProgressKeys("tito").manualResearch, "cgv-reader:titus:manual-research:v1");
});
