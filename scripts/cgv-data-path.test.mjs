import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveCgvDataPath } from "./cgv-data-path.mjs";

test("catalog, app and service can share one external published-data selection without data copies", async t => {
  const root = await mkdtemp(join(tmpdir(), "cgv-data-selection-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.equal(resolveCgvDataPath(root, ""), join(root, "../cgv-data"));
  await writeFile(join(root, ".cgv-data.local.json"), JSON.stringify({ path: "/tmp/fixture-external-cgv-data" }));
  assert.equal(resolveCgvDataPath(root, ""), "/tmp/fixture-external-cgv-data");
  assert.equal(resolveCgvDataPath(root, "/tmp/fixture-ci-pinned-data"), "/tmp/fixture-ci-pinned-data");
  await writeFile(join(root, ".cgv-data.local.json"), JSON.stringify({ path: "" }));
  assert.throws(() => resolveCgvDataPath(root, ""), /existing cgv-data checkout/);
});
