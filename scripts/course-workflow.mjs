import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

function profileModel(text, name) {
  const model = /^model:\s*(.+)$/m.exec(text)?.[1]?.trim();
  if (!model) throw new Error(`${name}: the existing CGV agent profile has no model assignment.`);
  return model;
}

export async function readCourseWorkflow(methodRoot, appRoot, connection = null) {
  const [architecture, writer, tiers, choice, standard] = await Promise.all([
    readFile(resolve(methodRoot, ".cursor/agents/arquitecto.md"), "utf8"),
    readFile(resolve(methodRoot, ".cursor/agents/escriba.md"), "utf8"),
    readFile(resolve(methodRoot, "config/models.yaml"), "utf8"),
    readFile(resolve(appRoot, "config/course-workflow.json"), "utf8"),
    readFile(resolve(methodRoot, "MANUAL_STANDARD.md"), "utf8")
  ]);
  const config = JSON.parse(choice);
  if (config.runtime !== "existing-cgv-agents") throw new Error("The course service must use the selected existing CGV agent workflow.");
  const architectureModel = profileModel(architecture, "Arquitecto");
  const writerProfileModel = profileModel(writer, "Escriba");
  const tierBlock = /^  strong_writer:\s*\n((?:    .*\n?)*)/m.exec(tiers)?.[1] ?? "";
  const tierModel = /^    model:\s*(.+)$/m.exec(tierBlock)?.[1]?.trim();
  if (!["agent-profile", "model-tier", "translation-project"].includes(config.writerModelAuthority)) {
    throw new Error(`Escriba’s model setting needs a decision: the agent profile specifies ${writerProfileModel}; the general tier specifies ${tierModel ?? "no model"}.`);
  }
  if (config.writerModelAuthority === "model-tier" && !tierModel) throw new Error("The selected CGV writer tier has no model assignment.");
  if (config.mode !== "course-proposals-only") throw new Error("The app may create course proposals only; it cannot advance Manager approvals.");
  if (config.connection === "translation-project" && (!connection?.model || config.writerModelAuthority !== "translation-project")) throw new Error("The selected translation-project connection is not loaded.");
  const paths = ["AGENTS.md", "DOCUMENT_MAP.md", "WORKFLOW.md", "STATE_MODEL.md", "MANUAL_STANDARD.md",
    "cgv_hermeneutical_constitution_draft.md", "ROOTS_PHILOSOPHY (1).md", "CGV INTERNAL – STRUCTURE FOUNDATION.md",
    ".cursor/skills/cgv-manual-writer/SKILL.md", ".cursor/skills/cgv-structure-architect/SKILL.md"];
  const resources = Object.fromEntries(await Promise.all(paths.map(async path => [path, await readFile(resolve(methodRoot, path), "utf8")])));
  return { architectureModel: config.connection === "translation-project" ? connection.model : architectureModel,
    writerModel: config.connection === "translation-project" ? connection.model : config.writerModelAuthority === "agent-profile" ? writerProfileModel : tierModel,
    architecture, writer, verifier: standard, methodRoot, config,
    connection, resources: { ...resources, ".cursor/agents/arquitecto.md": architecture, ".cursor/agents/escriba.md": writer, "config/models.yaml": tiers } };
}

export function workflowRole(stage, workflow) {
  if (stage === "reader-observation") return { name: "Reader / Observer", model: workflow.architectureModel,
    instructions: "Read the permitted evidence and record a provisional observation report for the application proposal. Do not populate or repair legacy progress JSON. Do not author headings or prose in this stage." };
  if (stage.startsWith("writing-")) return { name: "Escriba", model: workflow.writerModel, instructions: workflow.writer };
  if (stage === "independent-reading") return { name: "Verificación independiente", model: workflow.architectureModel, instructions: workflow.verifier };
  return { name: "Arquitecto", model: workflow.architectureModel, instructions: workflow.architecture };
}

/** Runtime validation of the exact, deliberately small JSON-Schema subset used here. */
export function agentSchemaProblems(value, schema, path = "$readout") {
  const problems = [];
  if (schema.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [`${path}: expected object`];
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) problems.push(`${path}.${key}: required`);
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(schema.properties, key)) { if (schema.additionalProperties === false) problems.push(`${path}.${key}: unexpected field`); }
      else problems.push(...agentSchemaProblems(value[key], schema.properties[key], `${path}.${key}`));
    }
  } else if (schema.type === "array") {
    if (!Array.isArray(value)) return [`${path}: expected array`];
    for (const [i, item] of value.entries()) problems.push(...agentSchemaProblems(item, schema.items, `${path}[${i}]`));
  } else if (schema.type === "integer" ? !Number.isSafeInteger(value) : typeof value !== schema.type) problems.push(`${path}: expected ${schema.type}`);
  if (schema.enum && !schema.enum.includes(value)) problems.push(`${path}: unsupported value`);
  return problems;
}
