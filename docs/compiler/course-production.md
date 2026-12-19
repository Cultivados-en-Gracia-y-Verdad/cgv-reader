# Course proposals in Compiler

This page describes the application connection, not a replacement for the production method.
The rule owners remain in
[`CGV-curriculo/DOCUMENT_MAP.md`](../../../../herramientas/CGV-curriculo/DOCUMENT_MAP.md).
The new studio creates **proposals marked `NOT_RELEASED`**. It cannot approve literary blocks,
replace a production manuscript, advance Manager gates or release a course.

## Use it locally

The Reader still needs Node 20+. The optional local course service needs Node **22.18+**
with native TypeScript stripping, Python 3, the existing CGV method checkout and the
translation project's configured OpenAI connection.

For the user-authorized saved-task pilot, `execution: "authorized-gpt-task"` uses the same
reviewed model/effort settings but sends **no project API calls**. The active chat orchestrates
fresh GPT tasks and imports their responses through the local `jobs/:id/gpt-task` endpoint.
Each import validates its exact request hash, run, declared model/effort, schema and fresh
agent identity. Execution receipts are local orchestrator reports, not provider attestations.
Cancellation closes a pending task immediately. Chat usage/cost is not measured by this
service. This mode requires an active chat orchestrator; it is not an unattended hosted service.
Paid execution is disabled by the selected mode. Switching explicitly to `project-api` also
requires a positive `apiBudgetUsd` in the application configuration; the translation project's
daily allowance cannot silently become the course's spending limit.

1. Start the app with `npm run dev`.
2. Keep the translation project's existing private OpenAI connection configured.
3. In a second terminal, start `npm run courses:serve`.
4. Open **Compiler**, select the book and check its source and connection notices.

The service reads the translation project's reviewed model and reasoning constants plus its
existing private environment loader. No key is copied into Reader. The user's selected
connection is now the translation project's **OpenAI / GPT-6.2 Sol / low** path, replacing
the earlier Cursor/Grok choice. Agent profiles still define editorial responsibilities;
`config/course-workflow.json` makes the model authority explicit.

Each role is a separate, stateless request with no filesystem or web tools. The compact
evidence, frozen method and exact permitted stage documents are embedded in the request.
The blind boundary request receives no earlier outline. Responses are checked against the
stage schema and source invariants before the next step. No automatic paid retry or model
substitution occurs. A failed or truncated billed response retains its usage record.

Recorded cost uses the translation project's price assumptions. The service keeps a
conservative per-run ceiling, completion limits and per-call usage in its own temporary
job; it never writes translation usage, drafts or approvals. This is not an account-wide
budget controller and does not replace the existing provider project limit.

This connection binds to `127.0.0.1:1430` and accepts the local app on port 1423.
GitHub Pages remains a static Reader: it can show source alerts, but it cannot run these
local course service. A hosted writing service is outside this connection.

## Per-book source checks

Observer and Compiler show an alert whenever the selected published dataset lacks usable
course evidence. Course generation requires published LPF, its canonical alignment and a
matching MACULA advisory with the complete canonical token inventory and verse coverage.
The shared loader verifies the advisory's source, text and alignment bindings. Exact LPF
alignment offsets are checked again before use; no same-looking word or alternate Bible
is substituted.

A clause-hint file, a legacy advisory or a two-verse pilot is insufficient for a book course.
Reader and saved observations remain usable when course generation is held.
The application does not create, repair or publish the missing advisory. That work belongs
to the source publisher and `cgv-data`.

**Current compatibility has two distinct paths.** The older `cgv.macula-advisory` contract
can carry complete exact TR1894/Robinson structure. The published `macula-advisory` v2
contract carries native SBLGNT structure, a checked manifest and the published Reader-token
join. A whole-book native advisory permits a `ready-for-review` draft with its unreviewed
status and bridge gaps explicitly retained; it is not relabeled as complete TR grammar.
Unlinked source tokens and groups crossing unlinked material cannot establish LPF
grammatical claims. Source wording and quotations stay LPF. The final reading must check
every claim actually made against its exact usable witnesses.

An OT structure or another structural schema needs its own published contract and consumer
support. Unsupported formats produce an explicit alert. This app does not generate or
publish advisory data.

## What a job does

The source-bound Reader report covers the proposed method's observation domains.
Arquitecto proposes boundaries before titles. A separate initial boundary reading receives
only its own source/method workspace. The proposals are compared with the text and viable
alternatives remain recorded; the app does not claim a uniquely objective outline or an
exhaustive audit of every possible cut.

Arquitecto then freezes each unit's observations, connections, H2 summary and phrase spans.
Escriba writes only the explanations. Scripture is rendered from LPF, with references first,
the full verse before its phrases, Spanish quotation marks, italics and indented comments.
Native parsing is expandable in HTML and preserved in print notes. Fuller explanations are
separated into short presentation units; that separation adds no outline level.

Legacy Observer notes have unverified source binding. They stay intact in the browser, but
their arbitrary prose is excluded from agent evidence; an audit hash/count records that
decision. The new report is checked directly against the current source. Cross-book
comparisons and lexical/history claims are not supplied from model memory.

The final reading is a different run from authorship. Source-span checks, original-token
witnesses, observation coverage, review coverage and exact draft hashes remain in the
evidence package. A blocking finding holds manual and slide exports; the clearly marked
preview, source package and report remain inspectable. A clean proposal still needs actual
layout review and the method's normal approval/release process.

## Outputs and storage

Compiler offers the Markdown manual draft, HTML presentation draft, verification report
and complete JSON evidence package. All retain proposal status. No book artifact is written
into this repository or any canonical data repository. Jobs use their own temporary
directories; completed jobs expire after 24 hours while the service is running. A service
restart does not restore its old jobs. Browser observations are not deleted or migrated.

The local `POST /api/cgv-course/import` route can restore a completed saved proposal after
separate corrections and review. It rechecks the current source, method/configuration,
architecture, phrase/claim witnesses and exact reviewed-draft hash. Resumed task receipts
must identify separate authors and reviewer with input/output hashes. These receipts remain
local reported provenance. Imports retain `NOT_RELEASED` and semantic findings still hold exports.

If the dataset, method, role settings or a frozen input changes during a job, generation
stops. Refresh the app/catalog and regenerate against the selected revision. Startup checks
the catalog rather than silently updating it; `npm run dev` and `npm run build` retain the
normal application catalog update step.

Catalog generation, Vite and the course service share `scripts/cgv-data-path.mjs`. Set
`CGV_DATA_PATH` for CI or an explicit local selection. Otherwise the ignored
`.cgv-data.local.json` may hold `{ "path": "/path/to/a/published/cgv-data/checkout" }`.
It contains a path only; all MACULA data stays in the external distribution checkout.
Without either override, development uses the sibling `../cgv-data` checkout. Production
continues to select the immutable commit in `config/cgv-data-version.json`.

Other configuration: `CGV_METHOD_ROOT`, `CGV_METHOD_PATH`, `CGV_TRANSLATION_PROJECT` and
`CGV_COURSE_PORT` may select the existing local installation. The app and service must use
the same dataset revision. `VITE_CGV_COURSE_API` can override the local API path.

Run focused checks with:

```sh
node --experimental-strip-types --test packages/compiler/src/course-readiness.test.ts packages/compiler/src/course-document.test.ts packages/compiler/src/curriculum-unit.test.ts scripts/course-workflow.test.mjs
npm run build
```
