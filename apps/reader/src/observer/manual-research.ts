/** Human research accompanies observations; it never changes clause answers. */
export interface ResearchContext {
  bookId: string;
  datasetId: string;
  datasetVersion: string;
}

export interface PassageEvidence {
  bookId: string;
  bibleVersion: string;
  verses: Array<{ chapter: number; verse: number; text: string }>;
}

export interface ComparisonProposal {
  id: string;
  source: PassageEvidence;
  target: PassageEvidence;
  question: string;
  similarities: string;
  differences: string;
  limits: string;
  proposedBy: string;
  updatedAt: string;
  accepted?: { by: string; at: string; contentSha256: string };
  withdrawn?: { by: string; at: string; reason: string };
}

export interface ExplanationDraft {
  id: string;
  source: PassageEvidence;
  observation: string;
  explanation: string;
  comparisonIds: string[];
  limits: string;
  author: string;
  updatedAt: string;
}

export interface ResearchStore {
  schema: "cgv.manual-research";
  schemaVersion: 1;
  context: ResearchContext;
  comparisons: ComparisonProposal[];
  explanations: ExplanationDraft[];
  previousDatasets?: Array<{ context: ResearchContext; comparisons: ComparisonProposal[]; explanations: ExplanationDraft[] }>;
}

function required(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function passageEvidenceProblem(value: PassageEvidence): string | null {
  if (!value || !required(value.bookId) || !required(value.bibleVersion) || !Array.isArray(value.verses) || !value.verses.length) {
    return "Choose a published passage and Bible version.";
  }
  let previous = "";
  for (const row of value.verses) {
    if (!Number.isInteger(row.chapter) || row.chapter < 1 || !Number.isInteger(row.verse) || row.verse < 1 || !required(row.text)) {
      return "The passage contains an invalid verse or missing published text.";
    }
    const key = `${String(row.chapter).padStart(4, "0")}:${String(row.verse).padStart(4, "0")}`;
    if (key <= previous) return "Passage verses must be unique and in order.";
    previous = key;
  }
  return null;
}

export function comparisonProblem(item: ComparisonProposal, context: ResearchContext): string | null {
  const source = passageEvidenceProblem(item.source);
  const target = passageEvidenceProblem(item.target);
  if (source || target) return source || target;
  if (item.source.bookId !== context.bookId) return "This comparison belongs to another study book.";
  if (![item.id, item.question, item.similarities, item.differences, item.limits, item.proposedBy, item.updatedAt].every(required)) {
    return "Record the question, similarities, differences, limits, and your name before accepting a comparison.";
  }
  return null;
}

function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => [key, ordered(item)]));
  }
  return value;
}

export async function researchHash(value: unknown): Promise<string> {
  return rawResearchHash(JSON.stringify(ordered(value)));
}

export async function rawResearchHash(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function comparisonHash(item: ComparisonProposal, context: ResearchContext): Promise<string> {
  const { accepted: _accepted, ...proposal } = item;
  return researchHash({ context, proposal });
}

export async function acceptComparison(item: ComparisonProposal, context: ResearchContext, by: string, personallyReviewed: boolean): Promise<ComparisonProposal> {
  if (item.withdrawn) throw new Error("A withdrawn comparison cannot be accepted. Propose a new comparison.");
  const problem = comparisonProblem(item, context);
  if (problem) throw new Error(problem);
  if (!personallyReviewed || !required(by)) throw new Error("Explicit named human review of both passages is required.");
  return { ...item, accepted: { by: by.trim(), at: new Date().toISOString(), contentSha256: await comparisonHash(item, context) } };
}

export async function comparisonIsAccepted(item: ComparisonProposal, context: ResearchContext): Promise<boolean> {
  return !item.withdrawn && !comparisonProblem(item, context) && Boolean(item.accepted && required(item.accepted.by)
    && required(item.accepted.at) && item.accepted.contentSha256 === await comparisonHash(item, context));
}

export function emptyResearchStore(context: ResearchContext): ResearchStore {
  return { schema: "cgv.manual-research", schemaVersion: 1, context: { ...context }, comparisons: [], explanations: [] };
}

export function parseResearchStore(raw: string | null, context: ResearchContext): ResearchStore {
  if (!raw) return emptyResearchStore(context);
  const value = JSON.parse(raw) as ResearchStore;
  if (value.schema !== "cgv.manual-research" || value.schemaVersion !== 1) throw new Error("Unsupported manual research schema.");
  if (value.context?.bookId !== context.bookId) throw new Error("Manual research belongs to another book.");
  if (!required(value.context.datasetId) || !required(value.context.datasetVersion)) throw new Error("Manual research has no dataset identity.");
  if (!Array.isArray(value.comparisons) || !Array.isArray(value.explanations)) throw new Error("Invalid manual research records.");
  for (const item of value.comparisons) {
    if (!item || typeof item !== "object") throw new Error("Invalid comparison record.");
    const problem = comparisonProblem(item, value.context);
    if (problem) throw new Error(problem);
  }
  for (const item of value.explanations) {
    if (!item || typeof item !== "object") throw new Error("Invalid explanation record.");
    const problem = explanationProblem(item, value);
    if (problem) throw new Error(problem);
  }
  // Retain old evidence and decisions under their original dataset context.
  // A changed dataset cannot silently refresh a former acceptance.
  return value;
}

export function researchContextMatches(a: ResearchContext, b: ResearchContext): boolean {
  return a.bookId === b.bookId && a.datasetId === b.datasetId && a.datasetVersion === b.datasetVersion;
}

export function explanationProblem(item: ExplanationDraft, store: ResearchStore): string | null {
  const source = passageEvidenceProblem(item.source);
  if (source) return source;
  if (item.source.bookId !== store.context.bookId) return "Explanation belongs to another study book.";
  if (![item.id, item.observation, item.explanation, item.limits, item.author, item.updatedAt].every(required)) {
    return "Record the observation, fuller explanation, limits, and author.";
  }
  if (!Array.isArray(item.comparisonIds) || new Set(item.comparisonIds).size !== item.comparisonIds.length) return "Invalid comparison links.";
  return null;
}

export async function researchReviewProblems(store: ResearchStore, context: ResearchContext): Promise<string[]> {
  const problems: string[] = [];
  if (!researchContextMatches(store.context, context)) problems.push("Research uses an older dataset. Review it against the current published text before reuse.");
  const ids = [...store.comparisons, ...store.explanations].map(item => item.id);
  if (new Set(ids).size !== ids.length) problems.push("Research records contain duplicate identities.");
  const accepted = new Set<string>();
  for (const item of store.comparisons) {
    if (item.withdrawn) continue;
    if (await comparisonIsAccepted(item, context)) accepted.add(item.id);
    else problems.push(`Comparison ${item.id} needs a current human decision: ${comparisonProblem(item, context) || "both passages and the relevance must be reviewed"}.`);
  }
  for (const item of store.explanations) {
    const problem = explanationProblem(item, store);
    if (problem) problems.push(`Explanation ${item.id}: ${problem}`);
    for (const id of item.comparisonIds) if (!accepted.has(id)) problems.push(`Explanation ${item.id} relies on an unaccepted or stale comparison: ${id}.`);
  }
  return problems;
}

export function passageLabel(value: PassageEvidence): string {
  const first = value.verses[0], last = value.verses[value.verses.length - 1];
  if (!first || !last) return value.bookId;
  const start = `${first.chapter}:${first.verse}`;
  const end = `${last.chapter}:${last.verse}`;
  return `${value.bookId} ${start}${start === end ? "" : `–${end}`} (${value.bibleVersion})`;
}

/** Call inside the browser's cross-tab Web Lock. A conflict preserves the newer work. */
export function writeResearchIfUnchanged(storage: Pick<Storage, "getItem" | "setItem">, key: string, expected: string | null, next: ResearchStore): string {
  if (storage.getItem(key) !== expected) throw new Error("Research changed in another window. Your form is preserved; review the latest records and save again.");
  const raw = JSON.stringify(next);
  storage.setItem(key, raw);
  return raw;
}

export interface ResearchFormDraft {
  context: ResearchContext;
  updatedAt: string;
  fields: Record<string, unknown>;
}
export interface ResearchForms {
  schema: "cgv.manual-research-forms";
  schemaVersion: 1;
  bookId: string;
  drafts: Record<string, ResearchFormDraft>;
}
export function readResearchForms(raw: string | null, bookId: string): ResearchForms {
  if (!raw) return { schema: "cgv.manual-research-forms", schemaVersion: 1, bookId, drafts: {} };
  const forms = JSON.parse(raw) as ResearchForms;
  if (forms?.schema !== "cgv.manual-research-forms" || forms.schemaVersion !== 1 || forms.bookId !== bookId || !forms.drafts || typeof forms.drafts !== "object") throw new Error("Unsupported saved research forms. Original data has been preserved.");
  for (const draft of Object.values(forms.drafts)) if (draft?.context?.bookId !== bookId || !required(draft.updatedAt) || !draft.fields || typeof draft.fields !== "object") throw new Error("Invalid saved research form. Original data has been preserved.");
  return forms;
}
/** Each mounted form owns a fresh identity. Merge under a Web Lock; never replace another window's draft. */
export function mergeResearchForm(raw: string | null, id: string, draft: ResearchFormDraft): ResearchForms {
  const forms = readResearchForms(raw, draft.context.bookId);
  return { ...forms, drafts: { ...forms.drafts, [id]: draft } };
}

export async function buildResearchHandoff(store: ResearchStore, context: ResearchContext, markdown: string): Promise<object> {
  if (!researchContextMatches(store.context, context)) throw new Error("Research belongs to an older dataset. Review it against the current text before exporting.");
  return { schema: "cgv.compiler-research-handoff", schemaVersion: 1, context: store.context,
    id: crypto.randomUUID(), exportedAt: new Date().toISOString(), markdown,
    markdownSha256: await rawResearchHash(markdown), researchSha256: await researchHash(store),
    comparisons: store.comparisons, explanations: store.explanations,
    reviewRequired: true, problems: await researchReviewProblems(store, context) };
}
