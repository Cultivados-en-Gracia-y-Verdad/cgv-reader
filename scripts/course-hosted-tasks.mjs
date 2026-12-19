import { createHash } from "node:crypto";
import { agentSchemaProblems } from "./course-workflow.mjs";

export const requestDigest = request => createHash("sha256").update(JSON.stringify(request)).digest("hex");

/** A local handoff, not an API call or a provider-signed model attestation. */
export function pendingGptTask(job, { stage, run, request, requestPath, schema }) {
  if (job.pendingTask) throw new Error("A GPT task is already pending for this job.");
  let accept, reject;
  const promise = new Promise((yes, no) => { accept = yes; reject = no; });
  const task = { stage, run, request, requestPath, schema, requestSha256: requestDigest(request), accept, reject };
  job.pendingTask = task;
  return { task, promise };
}

export function publicGptTask(job) {
  const task = job.pendingTask;
  return task ? { jobId: job.id, stage: task.stage, run: task.run, requestPath: task.requestPath,
    requestSha256: task.requestSha256, request: task.request, receiptAuthority: "local-orchestrator-reported" } : null;
}

export function gptTaskProblems(job, submission) {
  const task = job.pendingTask;
  if (!task || job.cancelled) return ["No active GPT task accepts a response."];
  const receipt = submission?.receipt;
  const problems = [];
  if (submission.run !== task.run) problems.push("The response belongs to a different task.");
  if (!receipt || typeof receipt.agentId !== "string" || !receipt.agentId.trim()) problems.push("The response needs its actual agent identity.");
  if (receipt?.model !== task.request.model || receipt?.reasoning !== task.request.reasoning) problems.push("The response model or reasoning setting differs from the saved request.");
  if (receipt?.requestSha256 !== task.requestSha256) problems.push("The response is not bound to this exact saved request.");
  if (job.hostedAgentIds?.has(receipt?.agentId)) problems.push("Each stage requires a fresh agent; an author cannot review its own work.");
  problems.push(...agentSchemaProblems(submission?.value, task.schema));
  return problems;
}

export function acceptGptTask(job, submission) {
  const problems = gptTaskProblems(job, submission);
  if (problems.length) throw new Error(problems.slice(0, 12).join("; "));
  const task = job.pendingTask;
  job.hostedAgentIds ??= new Set();
  job.hostedAgentIds.add(submission.receipt.agentId);
  job.pendingTask = null;
  const receipt = { ...submission.receipt, stage: task.stage, run: task.run,
    responseSha256: requestDigest(submission.value), authority: "local-orchestrator-reported", completedAt: new Date().toISOString() };
  task.accept({ value: submission.value, receipt });
}

export function cancelGptTask(job, message = "Generation cancelled.") {
  const task = job.pendingTask;
  if (task) { job.pendingTask = null; task.reject(new Error(message)); }
}
