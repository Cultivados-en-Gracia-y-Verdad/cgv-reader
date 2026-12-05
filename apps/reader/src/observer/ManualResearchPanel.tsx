import { useEffect, useMemo, useRef, useState } from "react";
import { BIBLE_VERSIONS, CGV_DATASET_PROVENANCE, READER_BOOKS, getReaderBookInfo, readerBookHasBibleVersion,
  scheduleAutosave, workshopProgressKeys, type BibleVersionId, type ReaderBookId } from "@cgv/core";
import { loadReaderBook } from "../reader/reader-data";
import { acceptComparison, comparisonIsAccepted, comparisonProblem, emptyResearchStore, explanationProblem,
  parseResearchStore, passageLabel, researchContextMatches, writeResearchIfUnchanged, readResearchForms, mergeResearchForm,
  type PassageEvidence, type ResearchContext, type ResearchStore, type ResearchFormDraft } from "./manual-research";

export const RESEARCH_CHANGED = "cgv-manual-research-changed";

export function currentResearchContext(bookId: ReaderBookId): ResearchContext {
  return { bookId, datasetId: CGV_DATASET_PROVENANCE.id, datasetVersion: CGV_DATASET_PROVENANCE.gitCommit };
}

export function readManualResearch(bookId: ReaderBookId): ResearchStore {
  return parseResearchStore(window.localStorage.getItem(workshopProgressKeys(bookId).manualResearch), currentResearchContext(bookId));
}

async function publishedPassage(bookId: ReaderBookId, bibleVersion: BibleVersionId, reference: string): Promise<PassageEvidence> {
  const match = reference.trim().match(/^(\d+):(\d+)(?:\s*[-–]\s*(?:(\d+):)?(\d+))?$/);
  if (!match) throw new Error("Use a reference such as 1:7 or 1:7–1:9.");
  const start = [Number(match[1]), Number(match[2])];
  const end = [Number(match[3] || match[1]), Number(match[4] || match[2])];
  const order = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1];
  if (order(start, end) > 0) throw new Error("The passage range runs backwards.");
  if (!readerBookHasBibleVersion(bookId, bibleVersion)) throw new Error("That Bible version is not published for the selected book.");
  const book = await loadReaderBook(bookId, bibleVersion);
  const verses = book.verses.filter(v => order([v.chapter, v.verse], start) >= 0 && order([v.chapter, v.verse], end) <= 0)
    .map(({ chapter, verse, text }) => ({ chapter, verse, text }));
  if (!verses.length || order([verses[0].chapter, verses[0].verse], start) !== 0
    || order([verses[verses.length - 1].chapter, verses[verses.length - 1].verse], end) !== 0) {
    throw new Error("Both passage endpoints must exist in the published text.");
  }
  return { bookId, bibleVersion, verses };
}

export default function ManualResearchPanel({ bookId, mode }: { bookId: ReaderBookId; mode: "comparisons" | "explanations" }) {
  const context = useMemo(() => currentResearchContext(bookId), [bookId]);
  const [store, setStore] = useState<ResearchStore>(() => emptyResearchStore(context));
  const [problem, setProblem] = useState("");
  const [message, setMessage] = useState("");
  const [readError, setReadError] = useState(false);
  const [sourceRef, setSourceRef] = useState("");
  const [targetBook, setTargetBook] = useState<ReaderBookId>(bookId);
  const [targetVersion, setTargetVersion] = useState<BibleVersionId>("LBF");
  const [targetRef, setTargetRef] = useState("");
  const [name, setName] = useState("");
  const [question, setQuestion] = useState("");
  const [similarities, setSimilarities] = useState("");
  const [differences, setDifferences] = useState("");
  const [limits, setLimits] = useState("");
  const [observation, setObservation] = useState("");
  const [explanation, setExplanation] = useState("");
  const [selectedComparisons, setSelectedComparisons] = useState<string[]>([]);
  const [acceptedIds, setAcceptedIds] = useState<Set<string>>(new Set());
  const [personallyRead, setPersonallyRead] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState("");
  const [busy, setBusy] = useState(false);
  const persistedRaw = useRef<string | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const draftIdentity = useRef(crypto.randomUUID());
  const [savedForms, setSavedForms] = useState<Record<string, ResearchFormDraft>>({});
  const draftKey = mode === "comparisons" ? workshopProgressKeys(bookId).manualComparisonDraft : workshopProgressKeys(bookId).manualExplanationDraft;

  function restoreForm(draft: ResearchFormDraft) {
    const f = draft.fields;
    for (const [key, setter] of Object.entries({ sourceRef: setSourceRef, targetRef: setTargetRef, name: setName,
      question: setQuestion, similarities: setSimilarities, differences: setDifferences, limits: setLimits,
      observation: setObservation, explanation: setExplanation })) setter(typeof f[key] === "string" ? f[key] as string : "");
    if (READER_BOOKS.some(book => book.id === f.targetBook)) setTargetBook(f.targetBook as ReaderBookId);
    if (BIBLE_VERSIONS.some(version => version.id === f.targetVersion)) setTargetVersion(f.targetVersion as BibleVersionId);
    setSelectedComparisons(Array.isArray(f.selectedComparisons) ? f.selectedComparisons.filter((id): id is string => typeof id === "string") : []);
    if (!researchContextMatches(draft.context, context)) setMessage("This unfinished form came from an older dataset. Saving a record will load and display the current published passages for fresh review.");
  }

  useEffect(() => {
    setDraftReady(false);
    try {
      const archive = readResearchForms(window.localStorage.getItem(draftKey), bookId);
      setSavedForms(archive.drafts);
      const latest = Object.values(archive.drafts).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      if (latest) restoreForm(latest);
      setDraftReady(true);
    } catch (error) { setProblem(error instanceof Error ? error.message : String(error)); }
  }, [draftKey, bookId, context]);

  useEffect(() => {
    if (!draftReady) return;
    const draft = { context, updatedAt: new Date().toISOString(),
      fields: { sourceRef, targetBook, targetVersion, targetRef, name, question, similarities, differences, limits, observation, explanation, selectedComparisons } };
    const persist = async () => {
      if (!navigator.locks) throw new Error("A secure browser connection with storage locks is required.");
      await navigator.locks.request(draftKey, () => {
        const archive = mergeResearchForm(window.localStorage.getItem(draftKey), draftIdentity.current, draft);
        window.localStorage.setItem(draftKey, JSON.stringify(archive));
        setSavedForms(archive.drafts);
      });
    };
    void persist().catch(error => setProblem(`Unfinished form could not be saved: ${String(error)}`));
  }, [draftReady, draftKey, context, sourceRef, targetBook, targetVersion, targetRef, name, question, similarities, differences, limits, observation, explanation, selectedComparisons]);

  useEffect(() => {
    if (!readerBookHasBibleVersion(targetBook, targetVersion)) {
      const available = BIBLE_VERSIONS.find(version => readerBookHasBibleVersion(targetBook, version.id));
      if (available) setTargetVersion(available.id);
    }
  }, [targetBook, targetVersion]);

  useEffect(() => {
    const load = () => {
      try {
        const raw = window.localStorage.getItem(workshopProgressKeys(bookId).manualResearch);
        setStore(parseResearchStore(raw, context)); persistedRaw.current = raw; setReadError(false);
      }
      catch (error) { setReadError(true); setProblem(error instanceof Error ? error.message : String(error)); }
    };
    load();
    window.addEventListener(RESEARCH_CHANGED, load);
    window.addEventListener("storage", load);
    return () => { window.removeEventListener(RESEARCH_CHANGED, load); window.removeEventListener("storage", load); };
  }, [bookId]);

  useEffect(() => {
    let live = true;
    void Promise.all(store.comparisons.map(async item => await comparisonIsAccepted(item, context) ? item.id : null))
      .then(ids => { if (live) setAcceptedIds(new Set(ids.filter((id): id is string => Boolean(id)))); });
    return () => { live = false; };
  }, [store, context]);

  async function save(next: ResearchStore, expected: string | null) {
    if (JSON.stringify(parseResearchStore(expected, context)) !== JSON.stringify(store)) throw new Error("Research was refreshed while you were working. Review the latest records and save again; your form is preserved.");
    if (!researchContextMatches(next.context, context)) throw new Error("Older dataset research must be re-established against the current text; it cannot be silently reused.");
    if (!navigator.locks) throw new Error("Saving research requires a secure browser connection with cross-window storage locks.");
    const key = workshopProgressKeys(bookId).manualResearch;
    await navigator.locks.request(key, () => {
      persistedRaw.current = writeResearchIfUnchanged(window.localStorage, key, expected, next);
    });
    setStore(next);
    window.dispatchEvent(new Event(RESEARCH_CHANGED));
    scheduleAutosave();
  }

  async function addRecord() {
    const expected = persistedRaw.current;
    setBusy(true); setProblem(""); setMessage("");
    try {
      if (readError) throw new Error("Existing research could not be read. Resolve that error before saving new work.");
      const source = await publishedPassage(bookId, "LBF", sourceRef);
      const common = { id: crypto.randomUUID(), source, updatedAt: new Date().toISOString() };
      if (mode === "comparisons") {
        const target = await publishedPassage(targetBook, targetVersion, targetRef);
        const item = { ...common, target, question, similarities, differences, limits, proposedBy: name.trim() };
        const invalid = comparisonProblem(item, context);
        if (invalid) throw new Error(invalid);
        await save({ ...store, comparisons: [...store.comparisons, item] }, expected);
        setMessage("Comparison proposed. Read both passages and make an explicit acceptance decision below.");
      } else {
        const item = { ...common, observation, explanation, limits, author: name.trim(), comparisonIds: selectedComparisons };
        const invalid = explanationProblem(item, store);
        if (invalid) throw new Error(invalid);
        if (selectedComparisons.some(id => !acceptedIds.has(id))) throw new Error("Use only currently accepted comparisons.");
        await save({ ...store, explanations: [...store.explanations, item] }, expected);
        setMessage("Explanation draft saved for Writer and independent claim review. It is not an approved manual.");
      }
    } catch (error) { setProblem(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }

  async function accept(id: string) {
    const expected = persistedRaw.current;
    setBusy(true); setProblem("");
    try {
      const item = store.comparisons.find(proposal => proposal.id === id);
      if (!item) throw new Error("Comparison no longer exists.");
      if (item.withdrawn) throw new Error("This comparison was withdrawn; propose a new comparison if it needs reconsideration.");
      const sourceLast = item.source.verses[item.source.verses.length - 1];
      const targetLast = item.target.verses[item.target.verses.length - 1];
      const [source, target] = await Promise.all([
        publishedPassage(item.source.bookId as ReaderBookId, item.source.bibleVersion as BibleVersionId,
          `${item.source.verses[0].chapter}:${item.source.verses[0].verse}–${sourceLast.chapter}:${sourceLast.verse}`),
        publishedPassage(item.target.bookId as ReaderBookId, item.target.bibleVersion as BibleVersionId,
          `${item.target.verses[0].chapter}:${item.target.verses[0].verse}–${targetLast.chapter}:${targetLast.verse}`)
      ]);
      if (JSON.stringify(source) !== JSON.stringify(item.source) || JSON.stringify(target) !== JSON.stringify(item.target)) {
        throw new Error("Published passage text changed. Rebuild the proposal against the current text.");
      }
      const approved = await acceptComparison(item, context, name, personallyRead);
      await save({ ...store, comparisons: store.comparisons.map(proposal => proposal.id === id ? approved : proposal) }, expected);
      setPersonallyRead(false);
      setMessage("Human comparison selection recorded. Its explanatory use still requires independent audit.");
    } catch (error) { setProblem(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }

  async function withdraw(id: string) {
    setProblem("");
    try {
      if (!name.trim() || !withdrawReason.trim()) throw new Error("Enter your name and a reason for withdrawal.");
      await save({ ...store, comparisons: store.comparisons.map(item => item.id === id
        ? { ...item, withdrawn: { by: name.trim(), at: new Date().toISOString(), reason: withdrawReason.trim() } } : item) }, persistedRaw.current);
      setMessage("Comparison withdrawn. Its record remains, and any explanation relying on it needs review.");
    } catch (error) { setProblem(error instanceof Error ? error.message : String(error)); }
  }

  async function startCurrentDataset() {
    const next = emptyResearchStore(context);
    next.previousDatasets = [...(store.previousDatasets || []), { context: store.context, comparisons: store.comparisons, explanations: store.explanations }];
    try {
      await save(next, persistedRaw.current);
      setMessage("Previous research was preserved in this book's progress archive. New records use the current dataset.");
    } catch (error) { setProblem(error instanceof Error ? error.message : String(error)); }
  }

  return <section className="manual-research-panel" aria-label={mode === "comparisons" ? "Human cross-reference proposals" : "Observations and fuller explanation drafts"}>
    <h2>{mode === "comparisons" ? "Compare passages" : "Observations and fuller explanations"}</h2>
    <p>{mode === "comparisons" ? "Propose a Scripture comparison and explain its relevance. A search match does not establish the meaning of either passage." : "Keep what you observed and the explanation you develop visible together. These are drafts for Writer; they do not become mechanical grammar facts."}</p>
    {Object.keys(savedForms).some(id => id !== draftIdentity.current) ? <label>Restore a preserved form<select value="" onChange={event => { const draft = savedForms[event.target.value]; if (draft) restoreForm(draft); }}><option value="">Choose a saved form…</option>{Object.entries(savedForms).filter(([id]) => id !== draftIdentity.current).map(([id, draft]) => <option key={id} value={id}>{draft.updatedAt} — {String(draft.fields.sourceRef || "unfinished")}</option>)}</select></label> : null}
    {!researchContextMatches(store.context, context) ? <div role="alert"><p>These records belong to an older dataset. Acceptance is stale. Preserve them in progress and begin records for the current text.</p><button type="button" disabled={readError} onClick={startCurrentDataset}>Archive old research and begin current research</button></div> : null}
    <div className="manual-research-fields">
      <label>Your name<input value={name} onChange={e => setName(e.target.value)} autoComplete="name" /></label>
      <label>{getReaderBookInfo(bookId).displayName} passage (LPF)<input value={sourceRef} onChange={e => setSourceRef(e.target.value)} placeholder="1:7–1:9" /></label>
      {mode === "comparisons" ? <>
        <label>Compare with<select value={targetBook} onChange={e => setTargetBook(e.target.value as ReaderBookId)}>{READER_BOOKS.map(book => <option key={book.id} value={book.id}>{book.displayName}</option>)}</select></label>
        <label>Bible version<select value={targetVersion} onChange={e => setTargetVersion(e.target.value as BibleVersionId)}>{BIBLE_VERSIONS.filter(version => readerBookHasBibleVersion(targetBook, version.id)).map(version => <option key={version.id} value={version.id}>{version.label}</option>)}</select></label>
        <label>Comparison passage<input value={targetRef} onChange={e => setTargetRef(e.target.value)} placeholder="32:5" /></label>
        <label>What question does this comparison help investigate?<textarea value={question} onChange={e => setQuestion(e.target.value)} /></label>
        <label>What do the passages share?<textarea value={similarities} onChange={e => setSimilarities(e.target.value)} /></label>
        <label>What differs between them?<textarea value={differences} onChange={e => setDifferences(e.target.value)} /></label>
      </> : <>
        <label>What did you observe in the passage?<textarea value={observation} onChange={e => setObservation(e.target.value)} /></label>
        <label>Develop the explanation and show how it follows<textarea value={explanation} onChange={e => setExplanation(e.target.value)} rows={6} /></label>
        <fieldset><legend>Accepted comparisons supporting this explanation</legend>{store.comparisons.filter(item => acceptedIds.has(item.id)).map(item => <label key={item.id}><input type="checkbox" checked={selectedComparisons.includes(item.id)} onChange={e => setSelectedComparisons(previous => e.target.checked ? [...previous, item.id] : previous.filter(id => id !== item.id))} />{passageLabel(item.target)} — {item.question}</label>)}</fieldset>
      </>}
      <label>What does this evidence leave unresolved or fail to establish?<textarea value={limits} onChange={e => setLimits(e.target.value)} /></label>
    </div>
    <button type="button" disabled={busy || readError || !researchContextMatches(store.context, context)} onClick={() => void addRecord()}>{busy ? "Saving…" : mode === "comparisons" ? "Propose comparison" : "Save explanation draft"}</button>
    {problem ? <p role="alert">{problem}</p> : null}{message ? <p role="status">{message}</p> : null}
    {mode === "comparisons" ? <label className="manual-research-confirmation"><input type="checkbox" checked={personallyRead} onChange={e => setPersonallyRead(e.target.checked)} />I read both passages in context and reviewed the stated similarities, differences and limits.</label> : null}
    {store.comparisons.map(item => <details key={item.id}>
      <summary>{passageLabel(item.source)} ↔ {passageLabel(item.target)} — {item.withdrawn ? "withdrawn" : acceptedIds.has(item.id) ? "human-selected comparison" : "proposal / review needed"}</summary>
      <p>{item.question}</p><blockquote>{item.source.verses.map(verse => `${verse.chapter}:${verse.verse} ${verse.text}`).join(" ")}</blockquote><blockquote>{item.target.verses.map(verse => `${verse.chapter}:${verse.verse} ${verse.text}`).join(" ")}</blockquote>
      <p>Shared: {item.similarities}</p><p>Different: {item.differences}</p><p>Limits: {item.limits}</p>
      <p>Proposed by {item.proposedBy}{acceptedIds.has(item.id) ? `; selected by ${item.accepted!.by}` : ""}.</p>
      {mode === "comparisons" ? <><button type="button" disabled={busy || Boolean(item.withdrawn) || acceptedIds.has(item.id) || !researchContextMatches(store.context, context)} onClick={() => void accept(item.id)}>Accept this comparison for study</button>
      {!item.withdrawn ? <><label>Reason to withdraw this comparison<input value={withdrawReason} onChange={event => setWithdrawReason(event.target.value)} /></label><button type="button" disabled={busy || !researchContextMatches(store.context, context)} onClick={() => void withdraw(item.id)}>Withdraw from use</button></> : <p>Withdrawn by {item.withdrawn.by}: {item.withdrawn.reason}</p>}</> : <p>Comparison decisions are recorded in Observer.</p>}
    </details>)}
    {mode === "explanations" ? store.explanations.map(item => <details key={item.id}><summary>{passageLabel(item.source)} — draft by {item.author}</summary><p><strong>Observed:</strong> {item.observation}</p><p><strong>Explanation:</strong> {item.explanation}</p><p><strong>Limits:</strong> {item.limits}</p></details>) : null}
  </section>;
}
