import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { agentSchemaProblems, readCourseWorkflow, workflowRole } from "./course-workflow.mjs";
import { courseStageDocuments, maximumCallCost, completionLimit } from "./course-connection.mjs";
import { writerSchema, reviewSchema } from "../packages/compiler/src/course-document.ts";

test("the user's Escriba profile choice retains Grok despite a different general writer tier", async t => {
  const directory = await mkdtemp(join(tmpdir(), "cgv-workflow-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const method = join(directory, "method"), app = join(directory, "app");
  const files = {
    "AGENTS.md": "Synthetic test instructions.", "DOCUMENT_MAP.md": "Synthetic document map.", "WORKFLOW.md": "Synthetic workflow.",
    "STATE_MODEL.md": "Synthetic states.", "MANUAL_STANDARD.md": "Synthetic standard.",
    "cgv_hermeneutical_constitution_draft.md": "Synthetic constitution.", "ROOTS_PHILOSOPHY (1).md": "Synthetic roots.",
    "CGV INTERNAL – STRUCTURE FOUNDATION.md": "Synthetic foundation.",
    ".cursor/skills/cgv-manual-writer/SKILL.md": "Synthetic writer resources.",
    ".cursor/skills/cgv-structure-architect/SKILL.md": "Synthetic architecture resources.",
    ".cursor/agents/arquitecto.md": "---\nmodel: architecture-test\n---\nSynthetic architecture profile.",
    ".cursor/agents/escriba.md": "---\nmodel: grok-test\n---\nSynthetic writer profile.",
    "config/models.yaml": "tiers:\n  strong_writer:\n    runtime: alternate\n    model: wrong-writer\n"
  };
  for (const [relative, text] of Object.entries(files)) { const path = join(method, relative); await mkdir(dirname(path), { recursive: true }); await writeFile(path, text); }
  await mkdir(join(app, "config"), { recursive: true });
  const config = { runtime: "existing-cgv-agents", mode: "course-proposals-only", writerModelAuthority: "agent-profile" };
  await writeFile(join(app, "config/course-workflow.json"), JSON.stringify(config));
  const workflow = await readCourseWorkflow(method, app);
  assert.equal(workflowRole("writing-1-of-2", workflow).model, "grok-test");
  assert.equal(workflowRole("independent-reading", workflow).model, "architecture-test");
  assert.ok(workflow.resources[".cursor/skills/cgv-manual-writer/SKILL.md"]);
  config.connection = "translation-project"; config.writerModelAuthority = "translation-project";
  await writeFile(join(app, "config/course-workflow.json"), JSON.stringify(config));
  await assert.rejects(readCourseWorkflow(method, app), /connection is not loaded/);
  const selected = await readCourseWorkflow(method, app, { provider: "openai", model: "gpt-fixture", reasoning: "low" });
  assert.equal(workflowRole("writing-1-of-2", selected).model, "gpt-fixture");
  assert.equal(workflowRole("independent-reading", selected).model, "gpt-fixture");
  delete config.connection;
  config.writerModelAuthority = "undecided";
  await writeFile(join(app, "config/course-workflow.json"), JSON.stringify(config));
  await assert.rejects(readCourseWorkflow(method, app), /needs a decision/);
});

test("blind API requests receive no earlier proposal, and output/cost bounds remain explicit", async t => {
  const directory = await mkdtemp(join(tmpdir(), "cgv-stage-context-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, "boundary-proposals.json"), JSON.stringify({ first: "AUTHORED PROPOSAL", independent: "BLIND PROPOSAL" }));
  assert.deepEqual(await courseStageDocuments({ directory }, "independent-boundaries"), {});
  const documents = await courseStageDocuments({ directory }, "boundary-review");
  assert.ok(JSON.stringify(documents).includes("AUTHORED PROPOSAL"));
  assert.equal(completionLimit("reader-observation"), 8000);
  assert.equal(completionLimit("writing-2-of-3"), 10000);
  assert.ok(maximumCallCost({ system: "Synthetic", user: "input", maxCompletionTokens: 1000 }, { input: 2, output: 10 }) > .01);
});

test("every stage schema is enforced at runtime, including protected writer fields", () => {
  const value = { unitId: "u1", explanations: [] };
  assert.deepEqual(agentSchemaProblems(value, writerSchema), []);
  assert.ok(agentSchemaProblems({ ...value, summary: "writer-created heading" }, writerSchema).some(s => /unexpected field/.test(s)));
  assert.ok(agentSchemaProblems({ unitId: "u1" }, writerSchema).some(s => /required/.test(s)));
  assert.ok(agentSchemaProblems({ ...value, explanations: [null] }, writerSchema).some(s => /expected object/.test(s)));
  assert.ok(agentSchemaProblems({ suitableDraft: "yes", findings: [] }, reviewSchema).some(s => /expected boolean/.test(s)));
});
