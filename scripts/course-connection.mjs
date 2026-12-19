import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve, join } from "node:path";

export function readTranslationConnection(appRoot) {
  const project = resolve(process.env.CGV_TRANSLATION_PROJECT ?? resolve(appRoot, "../LaPalabraFiel"));
  const text = execFileSync("python3", [join(appRoot, "scripts/course-openai.py"), "--project", project, "--inspect"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15000 });
  const info = JSON.parse(text);
  if (info.provider !== "openai" || !info.model || !info.reasoning || !info.sourceSha256 || !info.rates
    || !Number.isFinite(info.courseCeilingUsd) || info.courseCeilingUsd < 0) throw new Error("The translation-project connection settings are incomplete.");
  return info;
}

export async function courseStageDocuments(job, stage) {
  let names = [];
  if (stage === "architecture" || stage.startsWith("structure-") || stage.startsWith("writing-")) names.push("compiled-evidence.json");
  if (stage === "boundary-review") names.push("boundary-proposals.json");
  if (stage === "section-summaries" || stage.startsWith("structure-") || stage.startsWith("writing-") || stage === "independent-reading") names.push("architecture-proposal.json");
  if (stage.startsWith("writing-")) names.push(`unit-${Number(/^writing-(\d+)-/.exec(stage)?.[1])}-compiled.json`);
  if (stage === "independent-reading") names.push("draft.json");
  const documents = {};
  for (const name of names) {
    const value = JSON.parse(await readFile(join(job.directory, name), "utf8"));
    documents[join(job.directory, name)] = name === "compiled-evidence.json"
      ? { schema: value.schema, sourceFingerprint: value.sourceFingerprint, observations: value.observations, observationStatus: value.observationStatus } : value;
  }
  return documents;
}

export function completionLimit(stage) {
  if (stage === "reader-observation") return 8000;
  if (stage.startsWith("structure-")) return 12000;
  if (stage.startsWith("writing-")) return 10000;
  if (stage === "independent-reading") return 10000;
  if (stage === "section-summaries") return 2500;
  return 7000;
}

/** Withheld evidence remains in the audit snapshot; agents get its IDs and limits, not unusable syntax. */
export function apiSourceEvidence(view) {
  const withheld = [];
  const lines = view.split("\n").filter(line => {
    if (!line.includes("/ DO NOT CITE")) return true;
    withheld.push(line.split(" | ")[0]); return false;
  });
  return lines.join("\n") + "\n\nWithheld witnesses (do not cite or infer their grammar): " + withheld.join(", ");
}

/** Deliberately conservative byte bound; actual billed tokens/cost are recorded separately. */
export function maximumCallCost(request, rates) {
  return ((Buffer.byteLength(request.system + request.user, "utf8") + 512) * rates.input
    + request.maxCompletionTokens * rates.output) / 1_000_000;
}
