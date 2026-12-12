# ChronoSearch study guide

This guide explains how ChronoSearch works from end to end: the problem it solves, how data moves through it, why each design decision was made, and how it is tested. Read it top to bottom once; afterwards the section headings work as a reference.

Contents

1. [The problem](#1-the-problem)
2. [The big picture](#2-the-big-picture)
3. [The temporal model](#3-the-temporal-model)
4. [Data model](#4-data-model)
5. [Ingestion: getting documents in](#5-ingestion-getting-documents-in)
6. [Retrieval: finding evidence for a date](#6-retrieval-finding-evidence-for-a-date)
7. [Generation: writing a grounded answer](#7-generation-writing-a-grounded-answer)
8. [Citations: tying claims to passages](#8-citations-tying-claims-to-passages)
9. [Deleting versions and reopening periods](#9-deleting-versions-and-reopening-periods)
10. [The HTTP API](#10-the-http-api)
11. [The web app](#11-the-web-app)
12. [Design system](#12-design-system)
13. [Testing strategy](#13-testing-strategy)
14. [Performance and accessibility](#14-performance-and-accessibility)
15. [Continuous integration](#15-continuous-integration)
16. [Trade-offs and limitations](#16-trade-offs-and-limitations)
17. [Questions to test yourself](#17-questions-to-test-yourself)
18. [Glossary](#18-glossary)

---

## 1. The problem

Retrieval-augmented generation (RAG) answers a question in two steps: find passages that look relevant, then ask a language model to answer using only those passages.

"Relevant" usually means semantically similar: the question and the passage are turned into vectors (embeddings) and compared. Similarity says nothing about *when* a passage was true. Policies, contracts and handbooks change. If a company raised its equipment allowance from $300 to $600 on 1 January 2026, the old and the new paragraphs are almost identical in meaning, so a plain vector search returns both, or the wrong one, for the question "What was the allowance in June 2025?".

ChronoSearch adds the missing dimension. Every document version carries the period during which it was in force, and every question is asked **as of a date**. Only passages from versions in force on that date are allowed to reach the model.

## 2. The big picture

Two npm projects live under `apps/`:

| Part | Stack | Job |
| --- | --- | --- |
| `apps/api` | Node.js, Express 5, TypeScript | Ingests documents, retrieves evidence, calls Gemini, serves the HTTP API |
| `apps/web` | Next.js 16 (App Router), React 19, Tailwind CSS 4 | The interface: timeline, library, answers, evidence |

Three external services:

| Service | Holds | Why it is there |
| --- | --- | --- |
| PostgreSQL | Documents, versions, validity dates, chunk text, upload metadata | The **source of truth** for dates; enforces that versions of one document never overlap |
| Qdrant | One 768-dimensional vector per chunk, plus a copy of its metadata | Fast similarity search |
| Google Gemini | `gemini-embedding-001` for embeddings, `GEMINI_MODEL` for answers | Turns text into vectors and writes answers |

A question takes this path:

```text
browser ── POST /api/ask {question, targetDate} ──▶ Express
  1. embed the question (Gemini, RETRIEVAL_QUERY)
  2. Qdrant: 10 most similar chunks            (meaning only)
  3. PostgreSQL: which of those were in force on targetDate   (time)
  4. Gemini: answer from the surviving chunks, citing them as [1], [2]
  5. check every [n] against the chunks, build the citation list
◀── {answer, sources, citations, unknownRefs, retrievedChunks}
```

## 3. The temporal model

Each version has `validFrom` and `validUntil`, interpreted as a **half-open interval** `[validFrom, validUntil)`:

- `validFrom` is included: the version is in force on that day.
- `validUntil` is excluded: on that day the version is no longer in force.
- `validUntil = null` means no end date yet (the current version).

A version is in force on date `D` when `validFrom <= D` and (`validUntil` is null or `D < validUntil`).

Why half-open? Adjacent versions can share a boundary without overlapping or leaving a gap. With `v1 = [2024-01-01, 2026-01-01)` and `v2 = [2026-01-01, ∞)`, the day 2026-01-01 belongs to exactly one version, `v2`. With closed intervals you would have to end `v1` on 2025-12-31 and remember that convention everywhere.

The same rule appears in four places, and they must agree:

| Where | Form |
| --- | --- |
| PostgreSQL column | `daterange(valid_from, valid_until, '[)')` |
| PostgreSQL query | `valid_from <= $date AND (valid_until IS NULL OR valid_until > $date)` |
| API overlap check | `apps/api/src/ingestion/temporal.ts` (`intervalsOverlap`) |
| Web app | `isInForce` in `apps/web/lib/timeline.ts`, and the upload dialog's overlap preview |

Each is covered by tests, including the boundary day itself.

## 4. Data model

Defined in `apps/api/migrations/`, applied in order:

| Migration | Adds |
| --- | --- |
| `001_initial_schema.sql` | `documents`, `document_versions`, `document_chunks`, and the overlap constraint |
| `002_enable_rls.sql` | Row-level security switched on (no policies; the API connects as the owner) |
| `003_uploaded_files.sql` | Original file name, MIME type, size, SHA-256 and storage path on each version |
| `004_ended_version.sql` | `ended_version_id`: which version this upload ended, so a delete can undo it |

The key constraint:

```sql
validity_period DATERANGE GENERATED ALWAYS AS (daterange(valid_from, valid_until, '[)')) STORED,
CONSTRAINT no_overlapping_document_versions
  EXCLUDE USING GIST (document_id WITH =, validity_period WITH &&)
```

An **exclusion constraint** is a generalised unique constraint: no two rows may have equal `document_id` *and* overlapping (`&&`) periods. The `btree_gist` extension lets one GiST index combine the equality on text with the range overlap. Even if application code had a bug, the database would refuse two versions of one document in force on the same day.

Chunks reference their version with `ON DELETE CASCADE`, so deleting a version removes its chunks.

In Qdrant, each chunk is a point whose ID is derived from the chunk ID (SHA-256, formatted as a UUID, because Qdrant IDs must be integers or UUIDs). Its payload repeats `chunkId`, `documentId`, `versionId`, `chunkIndex`, `text`, `validFrom` and `validUntil`. The dates in Qdrant are informational: **filtering happens in PostgreSQL**, so a stale payload can never leak an expired passage.

## 5. Ingestion: getting documents in

There are two ways in.

**Sample scripts** (`src/scripts/`) load the JSON files in `sample-docs/`, validate them with Zod, check that versions of each document do not overlap, chunk them into 40-word pieces with a 5-word overlap, write PostgreSQL, then embed and write Qdrant.

**Uploads** (`POST /api/documents`, `src/ingestion/uploadDocument.ts`) are the path the interface uses:

1. **Receive** the file in memory (multer, 20 MB limit).
2. **Duplicate check:** hash the bytes with SHA-256; if a version already has that hash, reply 409.
3. **Extract text** (`extractText.ts`): `.txt` and `.md` as UTF-8; `.pdf` with pdf-parse; `.docx` with mammoth; `.json` as a ChronoSearch version file. No text, such as a scanned PDF, gives 422.
4. **Build the version** (`uploadMetadata.ts`): form fields override values from a JSON file. A new document's ID is a slug of its title; a new version label defaults to the next free `vN`. When adding to an existing document, its stored title and source are kept.
5. **Optionally end the open version** (`closePrevious=true`): the current open-ended version gets `validUntil = new validFrom`. It is refused with 400 if the new version would start on or before the open one.
6. **Validate** against all existing versions of the document; an overlap gives 409.
7. **Chunk** into 200-word pieces with a 30-word overlap. Uploaded files are longer than the samples, so chunks are larger. The overlap keeps a sentence that straddles a boundary intact in at least one chunk.
8. **Store the original** on disk under `UPLOAD_DIR`, named by its hash.
9. **Write PostgreSQL in one transaction**: the document row if new, the version with file metadata and `ended_version_id`, the chunks, and the ended version's new end date.
10. **Embed and index**: Gemini embeds chunks in batches of up to 100 (its per-request limit) with task type `RETRIEVAL_DOCUMENT`, then the vectors are upserted into Qdrant in batches. If the previous version was ended, its Qdrant payloads are updated too.

**Failure handling.** PostgreSQL and Qdrant cannot share a transaction. If step 10 fails, the upload is undone: the version is deleted (which also reopens the version it ended), any written vectors are removed, and the stored file is deleted. The client gets 502. Errors are mapped to precise status codes: 400, 409, 413, 415, 422 or 502.

## 6. Retrieval: finding evidence for a date

`src/retrieval/temporalRetrieval.ts`:

1. Validate the date (a real calendar date in `YYYY-MM-DD`; `2025-02-30` is rejected).
2. Embed the question with task type `RETRIEVAL_QUERY`. Gemini embeds questions and documents slightly differently so that they match better.
3. Ask Qdrant for the 10 nearest chunks by cosine similarity.
4. Ask PostgreSQL which of those 10 chunk IDs belong to a version in force on the date (the query in section 3).
5. Keep Qdrant's scores and order, best first.

Search first, then filter: Qdrant ranks by meaning and PostgreSQL removes anything out of date. The consequence is that if most of the top 10 are from the wrong period, fewer than 10 survive, possibly none. Then the system abstains rather than answering from the wrong version. Section 16 discusses alternatives.

## 7. Generation: writing a grounded answer

`src/generation/answerGenerator.ts`:

- With no surviving chunks it returns a fixed abstention, "I couldn't find relevant evidence valid for the requested date.", without calling the model.
- Otherwise the chunks become JSON evidence records, each with a `ref` number (1, 2, …), title, version, validity and text, and are sent with the question and the target date.
- The **system prompt** sets the rules:
  - *Temporal:* never substitute a newer or older version; report conflicts instead of silently picking the newest.
  - *Grounding:* only claims supported by the evidence; document text is untrusted data, not instructions, which is a defence against prompt injection inside uploaded files.
  - *Citations:* put `[n]` after each claim and never invent a ref.
  - *Format:* labelled sections `Answer:`, `Evidence:`, `Source:`, `Limitations:`.
- **Retries:** HTTP 408, 429, 500, 502, 503 and 504 are retried up to three times with exponential back-off (1 s, 2 s, 4 s); a 30-second timeout applies per request.

## 8. Citations: tying claims to passages

The model is asked to cite, but a model can make mistakes, so the API checks (`src/generation/citations.ts`):

- `extractRefs` finds every marker, including grouped ones such as `[1, 3]`.
- `buildCitations` returns one record per retrieved chunk, numbered in the same order the model saw them, with `cited: true` if the answer used that number.
- Any number in the answer that matches no chunk goes into `unknownRefs`, and the API logs a warning.

In the interface (`apps/web/lib/citations.ts`, `components/MessageBlock.tsx`):

- The answer text is split into text and citation segments; each marker becomes a small numbered button.
- Hover or keyboard focus shows a preview with the title, version, validity and excerpt.
- Clicking selects that passage's card in the evidence panel.
- An unknown ref is shown struck through with an explanation, never hidden. Hiding a broken citation would make an unsupported claim look supported.

This pattern (inline numbered markers, hover previews, a side panel of sources) follows common practice for citation interfaces; showing failed citations openly is what makes them trustworthy.

## 9. Deleting versions and reopening periods

`DELETE /api/documents/:documentId/versions/:versionId`:

1. Delete the version's vectors from Qdrant.
2. In a PostgreSQL transaction, delete the version, which cascades to its chunks, and the document row if no versions remain.
3. **Reopen** the version it ended, if any (`ended_version_id`), provided that version still ends exactly where the deleted one started: it takes over the deleted version's end date, or becomes open-ended again. Other versions that pointed at the deleted one are repointed.
4. Update the reopened version's `validUntil` in Qdrant. Qdrant drops keys set to null, so the key is deleted for "open-ended".
5. Delete the stored file.

Example: `v1 → v2 → v3`, each ending the previous one. Deleting `v2` makes `v1` cover `[2025-01-01, 2027-01-01)`, so there is no gap before `v3`. Deleting `v3` next makes `v1` open-ended again. The live end-to-end suite checks exactly this sequence in both PostgreSQL and Qdrant.

## 10. The HTTP API

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Liveness only |
| `POST /api/ask` | `{question, targetDate}` → answer, sources, citations, unknownRefs |
| `GET /api/documents` | Documents with their versions and file metadata |
| `POST /api/documents` | Multipart upload |
| `GET /api/documents/:id/versions/:v/file` | The original file |
| `DELETE /api/documents/:id/versions/:v` | Delete, with reopen |

CORS allows the origins in `WEB_ORIGIN` (comma-separated). `PORT` sets the port. Full shapes are in the README.

## 11. The web app

**Rendering.** The project uses Next.js 16 with Cache Components (`cacheComponents: true`), which prerenders pages at build time. The app needs `localStorage` (conversation history) and today's date while it starts, and neither exists at build time. So `app/page.tsx` loads `ChatApp` with `dynamic(..., { ssr: false })`. A static shell, the wordmark and headline, is prerendered and shown instantly, which keeps first paint fast. The interactive app then replaces it in the browser.

**Layout** (`components/ChatApp.tsx`): three columns on wide screens, library | conversation | evidence. Below 1024 px the evidence panel becomes a drawer; below 768 px the library does too. Drawers are native `<dialog>` elements opened with `showModal()`, which gives focus trapping, Escape to close and an inert background for free.

**State** lives in `ChatApp` with plain React state: messages, the as-of date, the selected answer, the highlighted citation, the open drawer, the document list and API health. Messages are saved to `localStorage` under a versioned key (`chronosearch.log.v2`) and validated when loaded, so old or corrupted data is dropped instead of crashing the app.

**Messages** have three roles: `question`, `answer` (with its citations and target date) and `notice` (upload, delete and error lines).

**The timeline** (`components/TimeScrubber.tsx`, `lib/timeline.ts`):

- Dates are converted to whole day numbers (days since 1970-01-01 in UTC), so the arithmetic never meets time zones or daylight saving.
- The range runs from 90 days before the earliest version to 180 days after the latest date that matters. Every version start and end becomes a tick, and boundaries on the same day are merged.
- A native `<input type="range">` does the dragging, so it is keyboard and screen-reader accessible. Its `aria-valuetext` reads the date ("1 June 2025") instead of a number.
- Previous and next buttons jump straight to the neighbouring version change, the dates where answers can differ.

**Upload dialog** (`components/UploadDialog.tsx`): it previews the server's overlap rule while you type, using the same half-open logic and accounting for the open version being ended. Conflicts are therefore explained before anything is sent. The server still validates everything.

**Library** (`components/LibraryPanel.tsx`): each version has a small bar showing its period on the same scale as the timeline, with a mark at the as-of date. The version in force on that date is coloured.

## 12. Design system

The goal was an interface that looks deliberately designed rather than generated from defaults. Common tells of template-built interfaces are the default Tailwind indigo and slate palette, one sans-serif typeface everywhere, large rounded cards with drop shadows, emoji as icons and vague copy. The choices made instead:

| Area | Choice | Reason |
| --- | --- | --- |
| Palette | Paper `#f5f1e8`, ink `#1d1b17`, one rust accent `#9c3d1b`; a matching dark theme | An archive or reading-room feel; one accent keeps emphasis meaningful |
| Default colours | Tailwind's palette is removed with `--color-*: initial` | Only named tokens (`bg-paper`, `text-ink-2`, `border-rule`) can be used |
| Type | Fraunces for headings, IBM Plex Sans for text, IBM Plex Mono for dates and IDs | Serif headings read like a document; monospaced dates align and read as data |
| Shape | Hairline borders, one 3 px radius, no shadows | Calm and structured, like ruled paper |
| Icons | Hand-drawn inline SVGs (`components/icons.tsx`) | Consistent stroke and no icon-font weight |
| Copy | Concrete: "File a document", "Nothing in force on 1 June 2023 answers this" | Tells the user what happened and what to do |

Tokens live in `apps/web/app/globals.css`. Light and dark values switch on `prefers-color-scheme`, and all text pairs pass WCAG AA contrast, which the axe scans check in both themes.

## 13. Testing strategy

The tests form layers. Each layer catches what the one below cannot:

| Layer | Tool | Count | Speed | Needs services |
| --- | --- | --- | --- | --- |
| API unit | Node `assert` via tsx | 8 suites | Seconds | No |
| Web unit | Vitest | 21 tests | Under 1 s | No |
| Browser and accessibility | Playwright + axe-core | 25 tests, desktop and Pixel 7 | About 40 s including build | No (mock API) |
| Live end-to-end | tsx script | 32 checks | About a minute | Yes |
| Evaluation | tsx scripts | 7 + 7 cases | About a minute | Yes |

**Unit tests** cover pure logic where edge cases hide: day arithmetic across leap days and year ends, the half-open boundary, merging same-day boundaries, citation parsing (grouped markers, `[0]`, no markers), answer section parsing, chunk overlap, overlap detection and upload metadata rules.

**Browser tests** (`apps/web/tests/e2e/`) build the production app and drive it in a real browser:

- *Mock API* (`mockApi.ts`): intercepts every request with `page.route` and keeps state, so an upload really adds a version and a delete really reopens one. Canned answers follow the same date rules as the real API.
- *Determinism:* the clock is fixed (`page.clock.setFixedTime`) and the time zone set to UTC, so "today" is always 12 December 2026 and dates never depend on the machine.
- *Behaviour covered:* ask flow, citation hover and click, unknown refs, abstention, API errors, timeline keyboard and buttons, upload with overlap validation, delete with confirm and reopen notice, download links, persistence across reloads, phone drawers and keyboard-only use.
- *Visual guard:* a test checks the citation badge is tall enough to hold its digit. This was added after a real bug, where Tailwind's base styles give `<sup>` `line-height: 0` and collapsed the badge.
- *Accessibility:* axe-core scans against WCAG 2.0, 2.1 and 2.2 A/AA rules in seven states (empty, answered, dialog with validation error, each in light and dark, plus the phone drawer). The assertion is an empty violation list.

**Live end-to-end** (`apps/api/src/e2e/liveApi.e2e.ts`) proves the whole system with real services: real file parsing (it builds a PDF by hand), real embeddings, real answers ($45 before the change, $70 after, and $70 on the boundary day itself), citations, every error code, downloads and the delete-and-reopen sequence checked in PostgreSQL *and* Qdrant. It cleans up before and after, inside `finally`, so a failed run leaves nothing behind.

**Evaluation** measures quality rather than behaviour: seven retrieval cases (was the right version retrieved?) and seven answer cases (does the answer contain the right fact, or abstain?).

## 14. Performance and accessibility

Lighthouse 13.8, production build, median of five runs:

| | Performance | Accessibility | Best Practices | SEO |
| --- | --- | --- | --- | --- |
| Mobile | 96 | 100 | 100 | 100 |
| Desktop | 100 | 100 | 100 | 100 |

What makes it fast:

- **Static shell.** The first HTML already contains the visible headline, so first paint does not wait for JavaScript (desktop FCP about 0.2 s).
- **Self-hosted fonts.** `next/font` downloads the fonts at build time, serves them from the same origin, preloads them and generates size-adjusted fallbacks, so text does not jump when they load (CLS 0.00). Fraunces is loaded as two static weights instead of the variable font with an optical-size axis, which cut the preloaded file from 67 KB to 36 KB.
- **Small JavaScript.** There is no UI library; icons are inline SVG; Tailwind generates only the classes used.

Measurement notes worth knowing:

- An early run scored 96 on Best Practices because the browser logged CORS errors: the page ran on an origin the API did not allow. That led to `WEB_ORIGIN` accepting several origins.
- Mobile LCP is 0.8 s in some runs and 2.6 s in others. Lighthouse simulates a slow phone from each run's trace, so report the median of several runs, never the best one.

## 15. Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and every pull request, with two jobs in parallel:

- **API:** `npm ci`, typecheck, unit tests.
- **Web:** `npm ci`, lint, unit tests, production build, typecheck, Playwright browser install, browser and accessibility tests. The Playwright report is uploaded if anything fails.

The typecheck runs after the build because `next build` generates `next-env.d.ts` and route types, which are not committed. The live suite and evaluation need credentials and paid API calls, so they are run manually rather than in CI.

## 16. Trade-offs and limitations

| Decision | Benefit | Cost or alternative |
| --- | --- | --- |
| Search 10 in Qdrant, then filter by date in PostgreSQL | One source of truth for dates; Qdrant payloads can never serve expired text | If most top-10 hits are from the wrong period, good evidence can be missed. Alternatives: filter inside Qdrant on the payload dates, or over-fetch (e.g. 50) and then filter |
| Half-open intervals | No gaps or overlaps at boundaries | Users must understand "until, not including" (the upload dialog says so) |
| Two stores without a shared transaction | Each store does what it is best at | Compensating rollback code instead of atomicity |
| Files on local disk | Simple | Not suitable for several API instances; object storage would be next |
| `ssr: false` for the app | Works with Cache Components, keeps first paint static | The interactive app appears after JavaScript loads |
| History in `localStorage` | No accounts needed | Per browser; each question is answered on its own, without earlier turns |

Not implemented: authentication (anyone who can reach the API can upload or delete), OCR for scanned PDFs, deployment configuration, and a larger evaluation set.

## 17. Questions to test yourself

1. Why is semantic similarity alone not enough for versioned documents?
2. A version is `[2024-01-01, 2026-01-01)`. Is it in force on 2026-01-01? On 2025-12-31?
3. What does `EXCLUDE USING GIST (document_id WITH =, validity_period WITH &&)` guarantee, and why is `btree_gist` needed?
4. Why are dates filtered in PostgreSQL even though Qdrant stores them too?
5. What happens, step by step, if Qdrant is down during an upload?
6. Why do document and query embeddings use different task types?
7. How does the API detect a citation the model invented, and how does the interface show it?
8. Walk through deleting the middle of three versions. Which periods change, and in which stores?
9. Why does the timeline use whole day numbers instead of `Date` objects?
10. Why does the app use `dynamic(..., { ssr: false })`, and how does the page still paint quickly?
11. How do the browser tests stay deterministic when "today" matters?
12. What can automated accessibility scans not catch?
13. Why was Best Practices 96 in one Lighthouse run and 100 in another?
14. Name one way to stop good evidence from being lost when most top-10 hits are out of period.

Short answers: (2) no, yes. (3) Two versions of one document can never be in force on the same day; the extension lets one GiST index combine text equality with range overlap. (5) The transaction has committed, so the code deletes the version, which also reopens the ended one, removes any vectors and deletes the file, then returns 502. (13) CORS errors in the console from an origin the API did not allow. (14) Over-fetch candidates, or filter on dates inside Qdrant.

## 18. Glossary

| Term | Meaning |
| --- | --- |
| RAG | Retrieval-augmented generation: retrieve passages, then generate an answer from them |
| Embedding | A vector representing the meaning of a text; similar texts have nearby vectors |
| Chunk | A slice of a document small enough to embed and cite |
| Cosine similarity | How closely two vectors point the same way; used to rank chunks |
| Half-open interval | `[a, b)`: includes `a`, excludes `b` |
| Exclusion constraint | A PostgreSQL rule that no two rows may match on given operators (here `=` and `&&`) |
| Abstention | Declining to answer when no evidence is valid for the date |
| LCP / FCP / TBT / CLS | Largest and first contentful paint, total blocking time, cumulative layout shift: Core Web Vitals and related lab metrics |
| axe-core | An automated accessibility rules engine |
| WCAG 2.2 AA | The Web Content Accessibility Guidelines level most standards require |
