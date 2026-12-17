/** Read-only comparative syntax. No lexical glosses or semantic referents. */
export interface StructuralToken {
  tokenId: string;
  sequence: number;
  readerTokenId: string;
  canonicalSourceTokenId: string;
  surface: string;
  morphology: string;
}

export interface StructuralWord {
  kind: "word";
  status: "mapped-anchor";
  trTokenId: string;
  maculaTerminalId: string;
}

export interface StructuralGroup {
  kind: "group";
  status: "exact-candidate";
  candidateNodeId: string;
  category?: string;
  rule?: string;
  function?: string;
  clauseType?: string;
  children: StructuralNode[];
}

export type StructuralNode = StructuralWord | StructuralGroup;

export interface MaculaStructuralEvidence {
  schema: "cgv.tr1894-structural-evidence";
  schemaVersion: 1;
  textAuthority: "Scrivener TR1894";
  morphologyProvider: "Robinson";
  canonicalOrder: string[];
  tokens: StructuralToken[];
  sentences: { candidateSentenceId: string; roots: StructuralNode[] }[];
  tokenCount: number;
  treeChildOrderIsNotTextOrder: true;
}

function fail(reason: string): never {
  throw new Error(`Invalid MACULA structural evidence: ${reason}.`);
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("expected object");
  return value as Record<string, unknown>;
}

function exactKeys(row: Record<string, unknown>, allowed: string[]): void {
  if (Object.keys(row).some(key => !allowed.includes(key))) fail("unsupported structural field");
}

function nonempty(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) fail("missing text field");
  return value;
}

export function parseMaculaStructuralEvidence(value: unknown): MaculaStructuralEvidence {
  const row = object(value);
  exactKeys(row, ["schema", "schemaVersion", "textAuthority", "morphologyProvider", "canonicalOrder", "tokens", "sentences", "tokenCount", "treeChildOrderIsNotTextOrder"]);
  if (row.schema !== "cgv.tr1894-structural-evidence" || row.schemaVersion !== 1) fail("unsupported schema");
  if (row.textAuthority !== "Scrivener TR1894" || row.morphologyProvider !== "Robinson") fail("unsupported source authority");
  if (row.treeChildOrderIsNotTextOrder !== true) fail("missing distinction between tree order and Scripture order");
  if (!Array.isArray(row.tokens) || !row.tokens.length || !Array.isArray(row.canonicalOrder) || !Array.isArray(row.sentences)) fail("missing terminal inventory");
  const tokens: StructuralToken[] = row.tokens.map((value, index) => {
    const token = object(value);
    exactKeys(token, ["tokenId", "sequence", "readerTokenId", "canonicalSourceTokenId", "surface", "morphology"]);
    if (token.sequence !== index || !/^\d+:\d+:\d+$/.test(nonempty(token.readerTokenId)) || !/^n\d{11}$/.test(nonempty(token.canonicalSourceTokenId))) fail("invalid terminal identity or order");
    return { tokenId: nonempty(token.tokenId), sequence: index, readerTokenId: nonempty(token.readerTokenId),
      canonicalSourceTokenId: nonempty(token.canonicalSourceTokenId), surface: nonempty(token.surface), morphology: nonempty(token.morphology) };
  });
  const canonicalOrder = row.canonicalOrder;
  if (row.tokenCount !== tokens.length || canonicalOrder.length !== tokens.length || tokens.some((t, i) => t.tokenId !== canonicalOrder[i])) fail("canonical order does not match inventory");
  for (const key of ["tokenId", "readerTokenId", "canonicalSourceTokenId"] as const) {
    if (new Set(tokens.map(t => t[key])).size !== tokens.length) fail("duplicate terminal identity");
  }
  const terminalIds = new Set(tokens.map(t => t.tokenId));
  const covered: string[] = [];
  const sourceIds = new Set<string>();
  const nodeIds = new Set<string>();
  function node(value: unknown): StructuralNode {
    const raw = object(value);
    if (raw.kind === "word") {
      exactKeys(raw, ["kind", "status", "trTokenId", "maculaTerminalId"]);
      const trTokenId = nonempty(raw.trTokenId);
      const maculaTerminalId = nonempty(raw.maculaTerminalId);
      if (raw.status !== "mapped-anchor" || !terminalIds.has(trTokenId) || sourceIds.has(maculaTerminalId)) fail("unresolved or duplicate terminal");
      sourceIds.add(maculaTerminalId);
      covered.push(trTokenId);
      return { kind: "word", status: "mapped-anchor", trTokenId, maculaTerminalId };
    }
    exactKeys(raw, ["kind", "status", "candidateNodeId", "children", "category", "rule", "function", "clauseType"]);
    if (raw.kind !== "group" || raw.status !== "exact-candidate" || !Array.isArray(raw.children) || !raw.children.length) fail("unresolved group");
    const candidateNodeId = nonempty(raw.candidateNodeId);
    if (nodeIds.has(candidateNodeId)) fail("duplicate group identity");
    nodeIds.add(candidateNodeId);
    const group: StructuralGroup = { kind: "group", status: "exact-candidate", candidateNodeId, children: raw.children.map(node) };
    for (const field of ["category", "rule", "function", "clauseType"] as const) {
      if (raw[field] !== undefined) group[field] = nonempty(raw[field]);
    }
    return group;
  }
  const sentences = row.sentences.map(value => {
    const sentence = object(value);
    exactKeys(sentence, ["candidateSentenceId", "roots"]);
    if (!Array.isArray(sentence.roots) || !sentence.roots.length) fail("empty sentence");
    return { candidateSentenceId: nonempty(sentence.candidateSentenceId), roots: sentence.roots.map(node) };
  });
  if (covered.length !== tokens.length || new Set(covered).size !== tokens.length) fail("incomplete or duplicated terminal coverage");
  return { schema: "cgv.tr1894-structural-evidence", schemaVersion: 1, textAuthority: "Scrivener TR1894", morphologyProvider: "Robinson",
    canonicalOrder: tokens.map(t => t.tokenId), tokens, sentences, tokenCount: tokens.length, treeChildOrderIsNotTextOrder: true };
}
