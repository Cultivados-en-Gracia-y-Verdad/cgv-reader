import { createHash } from "node:crypto";
import { architectureProblems, courseDraftProblems, courseReviewProblems } from "../packages/compiler/src/course-document.ts";
import { resumptionProblems } from "./course-resumption.mjs";

export const courseJsonHash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Import a local proposal, never an approval or a production manuscript. */
export function courseImportProblems(pkg, source, expected = {}) {
  const problems = [];
  if (!pkg || pkg.schema !== "cgv.course-package" || pkg.schemaVersion !== 1) return ["Unsupported course proposal package."];
  if (JSON.stringify(pkg.source) !== JSON.stringify(source)) problems.push("The imported proposal does not match the selected published source.");
  try {
    problems.push(...architectureProblems(pkg.architecture, source));
    problems.push(...courseDraftProblems(pkg.draft, pkg.architecture, source));
    problems.push(...courseReviewProblems(pkg.review, source, pkg.draft));
  } catch { problems.push("The imported course has malformed structure, evidence or review fields."); }
  const verification = pkg.verification;
  if (!verification || verification.releaseStatus !== "NOT_RELEASED" || verification.layoutReviewed !== false) problems.push("An imported proposal cannot assert release or visual-layout approval.");
  if (!Array.isArray(verification?.mechanicalProblems) || verification.mechanicalProblems.length) problems.push("The imported proposal reports unfinished mechanical checks.");
  if (verification?.reviewedDraftSha256 !== courseJsonHash(pkg.draft)) problems.push("The independent report is not bound to this exact draft.");
  const authors = verification?.authorRun?.split(",") ?? [];
  if (!authors.length || authors.some(id => !id.trim()) || !verification?.reviewerRun || authors.includes(verification.reviewerRun)) problems.push("Authorship and independent review must identify separate runs.");
  if (expected.methodSha256 && verification?.methodSha256 !== expected.methodSha256) problems.push("The imported proposal uses another presentation method.");
  if (expected.workflowSha256 && verification?.workflowSha256 !== expected.workflowSha256) problems.push("The imported proposal uses another agent configuration.");
  try { problems.push(...resumptionProblems(pkg, expected)); }
  catch { problems.push("The resumed task evidence is malformed."); }
  return problems;
}
