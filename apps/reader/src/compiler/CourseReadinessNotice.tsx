import { useEffect, useState } from "react";
import { getReaderBookInfo, type ReaderBookId } from "@cgv/core";
import type { CourseReadiness } from "../../../../packages/compiler/src/course-readiness";
import { useUiLanguage } from "../core/UiLanguageContext";
import { loadCourseReadiness } from "./course-sources";

export function useCourseReadiness(bookId: ReaderBookId, enabled = true) {
  const [result, setResult] = useState<CourseReadiness | null>(null);
  useEffect(() => {
    let current = true;
    setResult(null);
    if (!enabled) return;
    void loadCourseReadiness(bookId).then(value => { if (current) setResult(value); });
    return () => { current = false; };
  }, [bookId, enabled]);
  return result?.bookId === bookId ? result : null;
}

export default function CourseReadinessNotice({ bookId, readiness: supplied }: {
  bookId: ReaderBookId;
  readiness?: CourseReadiness | null;
}) {
  const loaded = useCourseReadiness(bookId, supplied === undefined);
  const readiness = supplied === undefined ? loaded : supplied;
  const { language } = useUiLanguage();
  const es = language === "es";
  const book = getReaderBookInfo(bookId).displayName;
  const review = supplied?.lexicalReview;
  const ready = readiness?.canDraftBook === true;
  return <section className={`course-readiness ${ready ? "course-readiness--ready" : "course-readiness--blocked"}`}
    role={readiness && !ready ? "alert" : "status"} aria-live="polite">
    <h2>{!readiness ? (es ? `Comprobando fuentes de ${book}…` : `Checking ${book} sources…`)
      : ready ? readiness.status === "ready-for-review"
        ? (es ? `${book}: fuentes disponibles para un borrador con límites declarados` : `${book}: sources available for a draft with declared limits`)
        : (es ? `${book}: fuentes preparadas para crear un borrador` : `${book}: sources ready for drafting`)
      : (es ? `${book}: el curso todavía no puede generarse` : `${book}: course generation is not ready`)}</h2>
    {readiness && !ready ? <>
      <p>{es ? "MACULA debe estar publicado y corresponder al texto y la alineación LPF de este libro. La lectura y las observaciones siguen disponibles."
        : "MACULA must be published and match this book’s LPF text and alignment. Reading and observation remain available."}</p>
      <ul>{readiness.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
      {readiness.status === "unsupported-macula" ? <p>{es
        ? "Este formato de evidencia todavía no tiene un lector compatible. No se convertirá ni se supondrá su significado."
        : "This evidence format does not yet have a compatible reader. Its meaning will not be guessed or silently converted."}</p> : null}
      <p>{es ? "La corrección corresponde al proceso de aprobación y publicación del libro en Biblia-LPF → cgv-data."
        : "Resolve this through the book’s approval and publication process in Biblia-LPF → cgv-data."}</p>
    </> : readiness ? <p>{es ? "Esto verifica las fuentes, no la aprobación del curso. El borrador necesita una lectura independiente y las revisiones requeridas."
      : "This checks source readiness, not course approval. The draft still needs independent reading and the required reviews."}</p> : null}
    {review && <details className="lexical-review">
      <summary>{es ? "MACULA · Conexiones LPF pendientes" : "MACULA · LPF connections awaiting review"} ({review.gaps.length})</summary>
      <p>{es
        ? `${review.full} unidades con igual número de tokens de ambas fuentes, ${review.partial} parciales y ${review.absent} sin conexión. Ni el conteo ni las ${review.candidates} comparaciones propuestas verifican cada correspondencia con el TR o la gramática de la LPF.`
        : `${review.full} units with matching token counts, ${review.partial} partial and ${review.absent} unlinked. Neither the counts nor the ${review.candidates} proposed comparisons verify individual TR correspondences or LPF grammar.`}</p>
      <ul>{review.gaps.map(gap => <li key={gap.unitId}>
        <strong>{gap.reference} · <i>«{gap.surface}»</i></strong> — {gap.coverage === "partial"
          ? (es ? "Conexión parcial" : "Partial connection") : (es ? "Sin conexión" : "Unlinked")}
        {gap.candidate && <div>{es ? "Posible comparación" : "Possible comparison"} · SBLGNT {gap.sourceVerse} <span lang="grc">{gap.candidate}</span></div>}
        <div lang="en">{gap.reason}</div>
      </li>)}</ul>
    </details>}
    {readiness?.warnings?.length ? <details open><summary>{es ? "Límites de la evidencia publicada" : "Published evidence limits"}</summary>
      <ul>{readiness.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
    </details> : null}
    {readiness ? <details><summary>{es ? "Cobertura y versión" : "Coverage and version"}</summary>
      <p>{readiness.coveredVerses}/{readiness.totalVerses} {es ? "versículos con estructura" : "verses with structure"}.</p>
      {readiness.nativeInventory && readiness.canonicalInventory ? <>
        <p>SBLGNT: {readiness.nativeInventory.tokens} {es ? "tokens nativos publicados" : "published native tokens"}; {readiness.nativeInventory.linkedToLpf} {es ? "conectados a LPF" : "linked to LPF"}; {readiness.nativeInventory.unlinked} {es ? "sin conexión" : "unlinked"}.</p>
        <p>TR1894: {readiness.canonicalInventory.tokens} {es ? "tokens canónicos" : "canonical tokens"}; {readiness.canonicalInventory.bridged} {es ? "con puente publicado" : "with published bridge"}; {readiness.canonicalInventory.unbridged} {es ? "sin puente MACULA" : "without a MACULA bridge"}.</p>
      </> : <p>{readiness.coveredTokens}/{readiness.expectedTokens ?? "?"} {es ? "tokens originales" : "original tokens"}.</p>}
      <p>cgv-data: <code>{readiness.datasetVersion}</code></p>
    </details> : null}
  </section>;
}
