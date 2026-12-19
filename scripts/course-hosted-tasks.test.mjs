import test from "node:test";
import assert from "node:assert/strict";
import { pendingGptTask, publicGptTask, gptTaskProblems, acceptGptTask, cancelGptTask } from "./course-hosted-tasks.mjs";

const schema = { type: "object", additionalProperties: false, properties: { note: { type: "string" } }, required: ["note"] };
const request = { model: "gpt-6.2-sol", reasoning: "low", system: "Frozen method", user: "Frozen source" };
function queue(job, run = "run-1") { return pendingGptTask(job, { stage: "reading", run, request, requestPath: "/temporary/request.json", schema }); }
function response(job, agentId = "reader-agent") { const task = publicGptTask(job); return { run: task.run, value: { note: "Read" },
  receipt: { agentId, model: request.model, reasoning: request.reasoning, requestSha256: task.requestSha256 } }; }

test("saved-task ingestion binds run, exact request, model, schema and a fresh agent", async () => {
  const job = { id: "job-1" }; const first = queue(job); const valid = response(job);
  for (const bad of [ { ...valid, run: "another" }, { ...valid, value: { note: 1 } },
    { ...valid, receipt: { ...valid.receipt, requestSha256: "changed" } },
    { ...valid, receipt: { ...valid.receipt, model: "another" } },
    { ...valid, receipt: { ...valid.receipt, agentId: "" } } ]) assert.ok(gptTaskProblems(job, bad).length);
  assert.deepEqual(gptTaskProblems(job, valid), []);
  acceptGptTask(job, valid); assert.equal((await first.promise).receipt.authority, "local-orchestrator-reported");
  assert.equal(publicGptTask(job), null); assert.throws(() => acceptGptTask(job, valid), /No active/);
  const second = queue(job, "run-2"); assert.match(gptTaskProblems(job, response(job)).join(), /fresh agent/);
  acceptGptTask(job, response(job, "independent-agent")); await second.promise;
});

test("cancellation immediately closes a waiting task without a provider request", async () => {
  const job = { id: "job-2" }; const pending = queue(job);
  const stopped = assert.rejects(pending.promise, /cancelled/); cancelGptTask(job); await stopped;
  assert.equal(publicGptTask(job), null);
});
