import { useEffect, useMemo, useState } from "react";
import { buildProgressBundle, getReaderBookInfo, type ReaderBookId } from "@cgv/core";
import { courseDraftProblems, courseReviewProblems, renderCourseHtml, renderCourseMarkdown, type CoursePackage } from "../../../../packages/compiler/src/course-document";
import { useUiLanguage } from "../core/UiLanguageContext";
import CourseReadinessNotice, { useCourseReadiness } from "./CourseReadinessNotice";
import { loadCourseInputs } from "./course-sources";

const api = (import.meta.env.VITE_CGV_COURSE_API as string | undefined) ?? "/api/cgv-course";
interface Job {
  id: string; bookId: string; datasetVersion: string; stage: string; error?: string;
  findings?: CoursePackage["review"]; result?: CoursePackage;
}
function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a"); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function responseJson(response: Response) {
  if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("The CGV agent workflow service is not connected.");
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "The course service could not complete this request.");
  return body;
}

export default function CourseStudio({ bookId }: { bookId: ReaderBookId }) {
  const { language } = useUiLanguage();
  const es = language === "es";
  const book = getReaderBookInfo(bookId).displayName;
  const readiness = useCourseReadiness(bookId);
  const [service, setService] = useState<{ available: boolean; issue?: string; execution?: string } | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [pkg, setPackage] = useState<CoursePackage | null>(null);
  const [problem, setProblem] = useState("");
  const [starting, setStarting] = useState(false);
  const [pollRevision, setPollRevision] = useState(0);
  const [preview, setPreview] = useState<"manual" | "slides" | "report">("manual");
  const storageKey = readiness ? `cgv-course-job:${bookId}:${readiness.datasetVersion}` : null;

  useEffect(() => {
    let active = true;
    void fetch(`${api}/service`).then(responseJson).then(value => { if (active) setService(value); },
      () => { if (active) setService({ available: false }); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!storageKey) return;
    try { setJobId(window.localStorage.getItem(storageKey)); } catch { /* generation still works without storage */ }
  }, [storageKey]);

  useEffect(() => {
    if (!jobId || !readiness) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const value: Job = await responseJson(await fetch(`${api}/jobs/${encodeURIComponent(jobId)}`));
        if (!active) return;
        if (value.bookId !== bookId || value.datasetVersion !== readiness.datasetVersion) throw new Error("The course job belongs to another book or dataset version.");
        setJob(value);
        if (value.result) {
          const trusted = await loadCourseInputs(bookId);
          if (!active) return;
          if (JSON.stringify(value.result.source) !== JSON.stringify(trusted.source)) throw new Error("The returned course does not match the currently published LPF sources.");
          const problems = courseDraftProblems(value.result.draft, value.result.architecture, trusted.source);
          problems.push(...courseReviewProblems(value.result.review, trusted.source, value.result.draft));
          if (problems.length) throw new Error(problems.join("\n"));
          if (value.result.verification.releaseStatus !== "NOT_RELEASED") throw new Error("A draft cannot assert publication approval.");
          const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value.result.draft)));
          const actualHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
          if (actualHash !== value.result.verification.reviewedDraftSha256 || !value.result.verification.authorRun
            || value.result.verification.authorRun.split(",").includes(value.result.verification.reviewerRun)) throw new Error("The reading report is not bound to this exact draft and a separate reviewer.");
          setPackage(value.result);
        }
        if (!["failed", "cancelled", "needs-review", "draft-created"].includes(value.stage)) timer = setTimeout(poll, 3000);
      } catch (error) { if (active) {
        const message = error instanceof Error ? error.message : String(error);
        setProblem(message); setJob({ id: jobId, bookId, datasetVersion: readiness.datasetVersion, stage: "failed", error: message });
      } }
    };
    void poll();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [jobId, bookId, readiness, pollRevision]);

  const busy = starting || Boolean(jobId && (!job || !["failed", "cancelled", "needs-review", "draft-created"].includes(job.stage)));
  const html = useMemo(() => pkg ? renderCourseHtml(pkg, preview === "slides", true) : "", [pkg, preview]);

  async function generate() {
    if (!readiness?.canDraftBook || !service?.available || busy) return;
    setStarting(true); setProblem("");
    try {
      const value = await responseJson(await fetch(`${api}/jobs`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookId, datasetVersion: readiness.datasetVersion, observer: buildProgressBundle(bookId) }) }));
      setJob(null); setPackage(null); setJobId(value.id);
      setPollRevision(value => value + 1);
      if (storageKey) try { window.localStorage.setItem(storageKey, value.id); } catch { /* optional resume */ }
    } catch (error) { setProblem(error instanceof Error ? error.message : String(error)); }
    finally { setStarting(false); }
  }

  const blocked = Boolean(pkg && (!pkg.review.suitableDraft || pkg.review.findings.some(f => f.blocksDraft)));

  async function cancel() {
    if (!jobId) return;
    try {
      await responseJson(await fetch(`${api}/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
      setJob(current => current ? { ...current, stage: "cancelled" }
        : readiness ? { id: jobId, bookId, datasetVersion: readiness.datasetVersion, stage: "cancelled" } : null);
    } catch (error) { setProblem(error instanceof Error ? error.message : String(error)); }
  }

  return <section className="course-studio" aria-label={es ? "Creación de cursos CGV" : "CGV course production"}>
    <CourseReadinessNotice bookId={bookId} readiness={readiness} />
    <p className="course-studio-lede">{es
      ? "El flujo de agentes CGV propone la estructura, desarrolla las explicaciones y realiza una lectura independiente. El texto LPF dirige el bosquejo; el curso permanece como borrador hasta las revisiones y aprobaciones requeridas."
      : "The CGV agents propose the structure, develop the explanations, and perform an independent reading. LPF drives the outline; the course remains a draft until the required reviews and approvals."}</p>
    {service && !service.available ? <div className="course-service-notice" role="status">
      <p>{es ? "La conexión del proyecto de traducción todavía no está disponible." : "The translation-project connection is not available yet."}</p>
      {service.issue ? <p>{service.issue}</p> : null}
      <button type="button" onClick={() => void fetch(`${api}/service`).then(responseJson).then(setService, () => setService({ available: false }))}>{es ? "Comprobar conexión" : "Check connection"}</button>
      <details><summary>{es ? "Conectar en este equipo" : "Connect on this computer"}</summary>
        <p>{es ? "Inicia el servicio de cursos junto con la aplicación:" : "Start the course service alongside the app:"} <code>npm run courses:serve</code></p>
        <p>{es ? "Comparte la conexión OpenAI y los ajustes revisados del proyecto de traducción. Las funciones de Arquitecto, Escriba y verificación se ejecutan en solicitudes separadas." : "It shares the translation project’s OpenAI connection and reviewed settings. Arquitecto, Escriba and verification run as separate requests."}</p>
      </details>
    </div> : null}
    {service?.available && service.execution === "authorized-gpt-task" ? <p className="course-service-notice" role="status">{es
      ? "Este piloto ejecuta las tareas guardadas de GPT en el chat y valida sus resultados al importarlos. Mantén este chat activo mientras se prepara el curso."
      : "This pilot runs saved GPT tasks in this chat and validates their results on import. Keep this chat active while the course is prepared."}</p> : null}
    <div className="course-actions">
      <button type="button" disabled={!readiness?.canDraftBook || !service?.available || busy} onClick={() => void generate()}>
        {busy ? (es ? "Creando borrador…" : "Creating draft…") : (es ? `Crear curso de ${book}` : `Create ${book} course`)}</button>
      {busy ? <button type="button" onClick={() => void cancel()}>{es ? "Detener" : "Stop"}</button> : null}
      <button type="button" disabled={!readiness} onClick={() => download(`${bookId}-source-readiness.json`, JSON.stringify(readiness, null, 2), "application/json")}>
        {es ? "Descargar informe de fuentes" : "Download source report"}</button>
    </div>
    {job ? <p className="course-job-status" role="status">{es ? "Etapa" : "Stage"}: {job.stage}{job.error ? ` — ${job.error}` : ""}</p> : null}
    {problem ? <p role="alert" className="compiler-error">{problem}</p> : null}
    {job?.findings ? <ul className="course-findings">{job.findings.findings.map((finding, i) => <li key={i}>{finding.reference} — {finding.quote}: {finding.issue}</li>)}</ul> : null}
    {pkg ? <>
      <p className="course-draft-status" role={blocked ? "alert" : "status"}>{blocked
        ? (es ? "REQUIERE CORRECCIONES. La lectura independiente encontró problemas pendientes; el manual y las diapositivas no se pueden exportar todavía." : "CORRECTIONS REQUIRED. Independent reading has unresolved findings; manual and slide exports are blocked.")
        : (es ? "PROPUESTA · NO PUBLICADA. La lectura independiente y los controles de fuentes están documentados. El ajuste visual y las aprobaciones del Manager siguen pendientes." : "PROPOSAL · NOT RELEASED. Independent reading and source checks are documented. Actual slide fit and Manager approvals remain pending.")}</p>
      {blocked ? <ul>{pkg.review.findings.filter(f => f.blocksDraft).map((f, i) => <li key={i}>{f.reference} — {f.quote}: {f.issue}</li>)}</ul> : null}
      <div className="course-actions">
        <button type="button" disabled={blocked} onClick={() => download(`${bookId}-manual-draft.md`, renderCourseMarkdown(pkg), "text/markdown")}>Manual .md</button>
        <button type="button" disabled={blocked} onClick={() => download(`${bookId}-slides-draft.html`, renderCourseHtml(pkg, true), "text/html")}>{es ? "Diapositivas" : "Slides"} .html</button>
        <button type="button" onClick={() => download(`${bookId}-verification.json`, JSON.stringify({ bookId: pkg.source.bookId,
          datasetVersion: pkg.source.datasetVersion, sourceFingerprint: pkg.source.fingerprint, dataLimitations: pkg.source.dataLimitations ?? [],
          review: pkg.review, verification: pkg.verification, billing: pkg.billing }, null, 2), "application/json")}>{es ? "Informe de verificación" : "Verification report"}</button>
        <button type="button" onClick={() => download(`${bookId}-course-draft.json`, JSON.stringify(pkg, null, 2), "application/json")}>{es ? "Curso y evidencias" : "Course and evidence"} .json</button>
      </div>
      <div className="course-preview-tabs" role="group" aria-label={es ? "Vista previa" : "Preview"}>
        {(["manual", "slides", "report"] as const).map(value => <button key={value} type="button" aria-pressed={preview === value} onClick={() => setPreview(value)}>
          {value === "manual" ? "Manual" : value === "slides" ? (es ? "Diapositivas" : "Slides") : (es ? "Verificación" : "Verification")}</button>)}
      </div>
      {preview === "report" ? <div className="course-report"><p>{pkg.review.suitableDraft ? (es ? "Lectura independiente completada" : "Independent reading completed") : (es ? "La lectura independiente requiere correcciones" : "Independent reading requires corrections")}</p>
        <ul>{pkg.review.findings.map((finding, i) => <li key={i}><strong>{finding.reference}</strong> — {finding.quote}: {finding.issue}</li>)}</ul>
        <ul>{pkg.review.uncertainties.map((text, i) => <li key={i}>{text}</li>)}</ul>
      </div> : <iframe className="course-preview" title={es ? "Borrador del curso CGV" : "CGV course draft"} sandbox="" srcDoc={html} />}
    </> : null}
  </section>;
}
