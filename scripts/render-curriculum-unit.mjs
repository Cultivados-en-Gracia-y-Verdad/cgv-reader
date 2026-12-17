#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { renderCurriculumUnit, renderCurriculumUnitHtml, validateCurriculumDraft } from "../packages/compiler/src/curriculum-unit.ts";
import { assertCurriculumOutput } from "./curriculum-output.mjs";

const { values } = parseArgs({ options: { evidence: { type: "string" }, draft: { type: "string" }, out: { type: "string" }, html: { type: "string" } } });
if (!values.evidence || !values.draft || !values.out) throw new Error("Required: --evidence --draft --out");
assertCurriculumOutput(values.out);
if (values.html) assertCurriculumOutput(values.html);
const evidence = JSON.parse(await readFile(values.evidence, "utf8"));
const draft = JSON.parse(await readFile(values.draft, "utf8"));
const problems = validateCurriculumDraft(draft, evidence);
if (problems.length) throw new Error(problems.join("\n"));
await writeFile(values.out, renderCurriculumUnit(draft, evidence));
if (values.html) await writeFile(values.html, renderCurriculumUnitHtml(draft, evidence));
console.log(JSON.stringify({ output: values.out, html: values.html, claims: draft.movements.length, quotationAndEvidenceChecks: "PASS",
  independentReading: "required separately", releaseStatus: "NOT_RELEASED" }));
