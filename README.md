# ChronoSearch — Temporal-Aware RAG System

[![CI](https://github.com/PranavNagaraji/ChronoSearch/actions/workflows/ci.yml/badge.svg)](https://github.com/PranavNagaraji/ChronoSearch/actions/workflows/ci.yml)

ChronoSearch is a temporal-aware Retrieval-Augmented Generation (RAG) system for asking questions about versioned documents as of a user-selected date. It retrieves semantically relevant evidence, then checks each candidate against its validity period before generating an answer.

Semantic similarity alone measures topical relevance. It does not determine whether a document version was valid on the requested date, so a standard vector search can surface stale or future policy text. ChronoSearch combines vector search with an authoritative date filter over PostgreSQL records.

![An answer as of 1 June 2025 with its citation preview open and the cited passage highlighted in the evidence panel](docs/screenshots/answer-with-citations.png)

## Results at a glance

| Check | Result |
| --- | --- |
| Lighthouse, mobile (median of 5 runs, production build) | Performance 96 · Accessibility 100 · Best Practices 100 · SEO 100 |
| Lighthouse, desktop (median of 5 runs, production build) | Performance 100 · Accessibility 100 · Best Practices 100 · SEO 100 |
| Core Web Vitals, desktop (lab) | LCP 0.6 s · TBT 0 ms · CLS 0.00 |
| Automated accessibility (axe-core, WCAG 2.2 AA) | 0 violations in 7 scanned states, light and dark themes, desktop and mobile |
| Browser tests (Playwright, desktop and Pixel 7) | 25 / 25 passing |
| Web unit tests (Vitest) | 21 / 21 passing |
| API unit test suites | 8 / 8 passing |
| Live end-to-end suite (API + PostgreSQL + Qdrant + Gemini) | 32 / 32 checks passing |
| Retrieval evaluation | 7 / 7 cases (100%) |
| Answer evaluation | 7 / 7 cases (100%) |
| `npm audit` (production dependencies) | 0 vulnerabilities |

Lighthouse 13.8 ran against `next start` with the API connected; see [Testing and quality](#testing-and-quality) for how each number is produced.

## Key features

- Ingests versioned JSON documents with Zod schema validation and checks for overlapping validity periods within a document.
- Splits document content into 40-word chunks with a 5-word overlap and creates 768-dimensional embeddings.
- Searches the Qdrant `chronosearch_chunks` collection for semantically similar chunks (10 candidates by default).
- Applies temporal filtering using `validFrom` and `validUntil` as half-open intervals: `[validFrom, validUntil)`. A null `validUntil` has no scheduled end.
- Generates evidence-grounded answers with requested evidence and source attribution; abstains when no evidence remains valid for the requested date.
- Numbers every claim in an answer back to the passage it came from (`[1]`, `[2]`). The API checks each marker against the retrieved passages and reports any number that matches none, so the interface can show it as unverified instead of hiding it.
- Retries selected transient Gemini HTTP errors up to three times after the initial attempt during answer generation.
- Includes separate retrieval and answer evaluation scripts.
- Provides a reading-room style interface: a timeline to choose the "as of" date (with jumps to the previous and next version change), a library of documents and their versions, answers with hoverable citation markers, and an evidence panel with the cited passages and each document's version history.
- Accepts uploads (`.txt`, `.md`, `.pdf`, `.docx`, or ChronoSearch `.json`) with a validity period, and checks for overlapping periods before sending.
- Stores uploaded originals on disk with their metadata in PostgreSQL, and lists, downloads, and deletes document versions.

## Architecture and data flow

```mermaid
flowchart LR
  docs["Versioned JSON files"] --> validation["Zod schema and overlap validation"] --> chunker["40-word chunks; 5-word overlap"]
  chunker -->|versions and chunk text| postgres[("PostgreSQL")]
  chunker -->|document text| embDoc["Gemini document embeddings<br/>EMBEDDING_MODEL"]
  embDoc -->|768-dimensional vectors| qdrant[("Qdrant<br/>chronosearch_chunks")]

  browser["Next.js chat UI"] -->|POST /api/ask| api["Express API :3000"]
  browser -->|POST /api/documents upload| api
  api -->|original file| files[("UPLOAD_DIR")]
  api -->|extract, validate, chunk| chunker
  api --> rag["RAG pipeline"]
  rag -->|query text| embQuery["Gemini query embedding<br/>EMBEDDING_MODEL"]
  embQuery --> qdrant
  qdrant -->|top-10 candidate chunk IDs| rag
  rag -->|candidate IDs and target date| postgres
  postgres -->|date-valid chunks and metadata| rag
  rag -->|validated evidence| generation["Gemini answer generation<br/>GEMINI_MODEL"]
  generation --> rag --> api -->|JSON response| browser
```

Documents are ingested either through the chat UI (`POST /api/documents`) or with the sample ingestion scripts. Uploads extract text from the file, validate the metadata and the validity period against the document's existing versions, chunk the text into 200-word chunks with a 30-word overlap, store the original file under `UPLOAD_DIR`, write PostgreSQL in one transaction, and then batch-embed the chunks into Qdrant. If the Qdrant step fails, the upload's PostgreSQL rows and stored file are removed. PostgreSQL stores documents, versions, validity dates, and chunk text. Qdrant stores vectors and chunk metadata. At question time, the API embeds the query, retrieves vector candidates from Qdrant, and asks PostgreSQL which candidates were valid on the target date. The validated evidence is sent to Gemini for answer generation. Because temporal filtering follows the top-10 vector search, fewer than 10 chunks (or none) may be returned.

## Screenshots

| Empty state | Dark theme |
| --- | --- |
| ![Empty state with the timeline, library and a three-step introduction](docs/screenshots/empty-state.png) | ![An answer in the dark theme](docs/screenshots/dark-theme.png) |

| Phone: answer | Phone: evidence drawer |
| --- | --- |
| ![An answer on a phone-sized screen](docs/screenshots/mobile-answer.png) | ![The evidence drawer on a phone-sized screen](docs/screenshots/mobile-evidence.png) |

## Design

The interface is meant to read like an annotated archive rather than a chat app. Choices that follow from that:

- **Type:** Fraunces (serif) for questions and headings, IBM Plex Sans for reading text, IBM Plex Mono for dates, version labels and scores, so every date in the interface lines up and reads as data.
- **Colour:** a warm paper and ink palette with a single rust accent, defined as design tokens in `app/globals.css`. Tailwind's default palette is switched off, so no default colour can slip in. Text colours meet WCAG AA contrast in both themes.
- **Shape:** hairline rules and one 3 px radius instead of shadows and rounded cards.
- **Citations:** inline numbered markers, as in footnoted documents. Hover or focus previews the passage; clicking highlights its card in the evidence panel; on phones the panel opens as a drawer.
- **Time:** the "as of" date is the primary control, so it sits at the top as a timeline with a tick for every version change in the library.

## Technology stack

- **Language and runtime:** TypeScript, Node.js
- **API:** Express 5, `cors`, `dotenv`
- **Web:** Next.js 16 App Router, React 19, Tailwind CSS 4
- **Relational database:** PostgreSQL via `pg`; the SQL migrations are compatible with a Supabase PostgreSQL database
- **Vector store:** Qdrant via `@qdrant/js-client-rest`
- **AI provider:** Google Gemini via `@google/genai`
  - **Embeddings:** `gemini-embedding-001` by default, configurable with `EMBEDDING_MODEL`; document and query embeddings use their respective retrieval task types and 768 dimensions.
  - **Answer generation:** The model is selected by `GEMINI_MODEL`. There is no generation-model default in the code, so configure it separately from the embedding model.
- **Validation:** Zod
- **Testing:** Vitest, Playwright, axe-core, Lighthouse; GitHub Actions for CI

## Repository structure

```text
.
├── README.md
├── .github/workflows/ci.yml    # Typecheck, lint, unit, build, browser and accessibility tests
├── docs/
│   ├── STUDY_GUIDE.md          # How the whole system works, end to end
│   ├── GIT_STEPS.md            # Staging, committing and pushing
│   ├── evaluation-results.md
│   └── screenshots/
└── apps/
    ├── api/
    │   ├── migrations/             # PostgreSQL schema and RLS migrations
    │   ├── sample-docs/            # Policy versions and seven-case evaluation data
    │   └── src/
    │       ├── config/             # PostgreSQL and Qdrant clients
    │       ├── e2e/                # Live end-to-end suite against a running API
    │       ├── evaluation/         # Retrieval and answer evaluation scripts
    │       ├── generation/         # Gemini answer generation and citation checking
    │       ├── ingestion/          # Validation, text extraction, version checks, chunking, uploads
    │       ├── repositories/       # PostgreSQL and Qdrant access
    │       ├── retrieval/          # Semantic retrieval and temporal validation
    │       ├── routes/             # /api/documents upload, list, download, delete
    │       ├── scripts/            # Collection and sample-data utilities
    │       ├── storage/            # Uploaded file storage on disk
    │       ├── embeddings.ts       # Gemini embedding requests
    │       ├── gemini.ts           # Gemini client
    │       ├── rag.ts              # Retrieval and generation orchestration
    │       └── server.ts           # Express app and routes
    │   ├── package.json
    │   ├── package-lock.json
    │   └── tsconfig.json
    └── web/
        ├── app/                    # Next.js page, layout, design tokens
        ├── components/             # Timeline, library, answers, evidence panel, upload dialog
        ├── lib/                    # API client, timeline maths, citation parsing, history
        ├── tests/
        │   ├── unit/               # Vitest
        │   └── e2e/                # Playwright specs and the mock API they run against
        ├── playwright.config.ts
        ├── vitest.config.mts
        ├── package.json
        ├── package-lock.json
        ├── next.config.ts
        ├── eslint.config.mjs
        └── tsconfig.json
```

The API and web app are separate npm projects, each with its own lockfile and install commands. The root directory has no npm package manifest.

## Prerequisites and local setup

- Node.js 20.9 or later, required by the installed Next.js 16 version ([Next.js 16 requirements](https://nextjs.org/docs/app/guides/upgrading/version-16)). The repository does not pin an npm version.
- npm
- A PostgreSQL database, a Qdrant instance, and a Google Gemini API key

Install dependencies in each app directory:

```powershell
cd apps/api
npm ci
```

```powershell
cd apps/web
npm ci
```

Create `apps/api/.env` with the API settings below. Replace placeholders with your own values; do not commit credentials.

```env
DATABASE_URL=your-postgresql-connection-string
QDRANT_URL=your-qdrant-url
QDRANT_API_KEY=your-qdrant-api-key
GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=your-gemini-generation-model
# Optional; defaults to gemini-embedding-001
EMBEDDING_MODEL=gemini-embedding-001
# Optional; where uploaded files are stored (default: ./uploads in apps/api)
UPLOAD_DIR=uploads
# Optional; the web app's origin allowed by CORS, or several separated by commas
# (default: http://localhost:3001)
WEB_ORIGIN=http://localhost:3001
# Optional; the API port (default: 3000)
PORT=3000
```

`DATABASE_URL`, `QDRANT_URL`, `QDRANT_API_KEY`, and `GEMINI_API_KEY` are read by the API configuration. Answer generation requires `GEMINI_MODEL` when evidence is available. `EMBEDDING_MODEL` is optional. The Qdrant collection must use 768-dimensional cosine vectors.

Apply these SQL files manually to the configured PostgreSQL database, in order:

1. `apps/api/migrations/001_initial_schema.sql`
2. `apps/api/migrations/002_enable_rls.sql`
3. `apps/api/migrations/003_uploaded_files.sql`
4. `apps/api/migrations/004_ended_version.sql`

There is no migration runner. The second migration enables row-level security but does not define policies. The third and fourth add the uploaded-file columns and the ended-version link that `/api/documents` needs; the sample ingestion scripts work without them.

From `apps/api`, create the Qdrant collection and ingest the sample policy versions:

```powershell
npx tsx src/scripts/createCollection.ts
npx tsx src/scripts/reingest.ts
```

The collection script creates `chronosearch_chunks` with 768 dimensions and cosine distance if it does not already exist. Sample ingestion is not a clean upsert: repeating it can encounter existing unique records, and PostgreSQL and Qdrant writes do not share a transaction.

For the web app, create `apps/web/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:3000
```

`NEXT_PUBLIC_API_URL` is embedded for browser use, so it must contain only the API's browser-reachable URL, never credentials or other secrets.

Run the API from `apps/api`:

```powershell
npm run dev
```

The Express API listens on `http://localhost:3000`. In a second terminal, run the web app from `apps/web`:

```powershell
npm run dev -- --port 3001
```

Open `http://localhost:3001`. Add a document with **Add a document** in the library, **Attach** in the composer, or by dropping a file on the conversation. Set the date on the **As of** timeline (drag it, use the arrow keys, type a date, or jump to the previous or next version change), then ask. API CORS allows `http://localhost:3001` unless `WEB_ORIGIN` is set. No deployment configuration is included.

To add a new version of a document whose latest version is still open-ended, choose **A new version of a filed document** and keep **End vN … on the day this version starts** checked; the previous version's `validUntil` is set to the new version's `validFrom` in the same transaction. Deleting that new version later gives the previous version its period back.

Chat history is kept in the browser's `localStorage`. Each question is answered on its own; earlier turns are not sent to the model.

## API reference

### `GET /health`

Returns HTTP 200 when the Express process is running. This handler does not check PostgreSQL, Qdrant, or Gemini availability.

```json
{
  "status": "OK",
  "project": "ChronoSearch"
}
```

### `POST /api/ask`

Accepts a JSON body with a non-empty `question` string and a valid calendar `targetDate` in `YYYY-MM-DD` format.

```json
{
  "question": "What was the annual equipment allowance?",
  "targetDate": "2025-06-01"
}
```

A successful HTTP 200 response has the `RagResponse` shape:

```json
{
  "question": "What was the annual equipment allowance?",
  "targetDate": "2025-06-01",
  "answer": "<generated answer with evidence and source attribution>",
  "retrievedChunks": 1,
  "sources": [
    {
      "documentId": "remote-work-policy",
      "versionId": "v1",
      "title": "Remote Work Policy",
      "source": "Company HR Policy",
      "validFrom": "2024-01-01",
      "validUntil": "2026-01-01",
      "score": 0.82,
      "chunkCount": 1
    }
  ],
  "citations": [
    {
      "ref": 1,
      "chunkId": "remote-work-policy-v1-0",
      "documentId": "remote-work-policy",
      "versionId": "v1",
      "title": "Remote Work Policy",
      "source": "Company HR Policy",
      "validFrom": "2024-01-01",
      "validUntil": "2026-01-01",
      "text": "Employees may work remotely two days per week. The annual equipment allowance is $300.",
      "score": 0.82,
      "cited": true
    }
  ],
  "unknownRefs": []
}
```

`sources` lists each document version that supplied evidence, best similarity score first. `citations` lists every retrieved passage in the order it was given to the model, numbered from 1; the answer refers to them with `[n]` markers, and `cited` says whether the answer used that number. `unknownRefs` lists any marker number the answer used that matches no passage (normally empty).

The answer generator is prompted to return an answer, evidence, source, and limitations. If no temporally valid chunks are found, it returns an abstention message and `retrievedChunks` is `0`.

Validation and processing errors use a JSON `error` field:

- HTTP 400 when `question` is missing, not a string, or blank: `{"error":"Question must be a non empty string."}`
- HTTP 400 when `targetDate` is missing or not a real `YYYY-MM-DD` date: `{"error":"Target date must be a valid calendar date in YYYY-MM-DD format."}`
- HTTP 500 when question processing fails: `{"error":"Failed to process the question. Please try again."}`

### `POST /api/documents`

Multipart form upload (20 MB limit) that stores the file and ingests it as a new document version.

| Field | Required | Notes |
| --- | --- | --- |
| `file` | yes | `.txt`, `.md`, `.pdf` (text-based, not scanned), `.docx`, or a ChronoSearch version `.json` |
| `validFrom` | yes* | `YYYY-MM-DD`, inclusive. *May come from a `.json` file instead |
| `validUntil` | no | `YYYY-MM-DD`, exclusive. Empty means still in effect |
| `documentId` | no | An existing document to add a version to. Omit to create a document; its ID is derived from the title |
| `versionId` | no | Letters, digits, `_`, `.`. Defaults to the next free `vN` |
| `title`, `source`, `publishedAt` | no | Default to the file name, `Uploaded file`, and none |
| `closePrevious` | no | `true` to end the document's open-ended version on this version's `validFrom` |

Form fields override values inside an uploaded `.json` file. Returns HTTP 201 with `{ documentId, versionId, title, source, validFrom, validUntil, chunks, characters, originalFilename, endedVersion? }`. Errors: 400 (invalid metadata), 409 (overlapping validity period, duplicate version, or a file that was already uploaded), 413 (too large), 415 (unsupported type), 422 (no extractable text), 502 (embedding or Qdrant failure, after rollback).

### `GET /api/documents`

Returns `{ "documents": [...] }`: each document with its versions (validity, chunk count, and original file metadata).

### `GET /api/documents/:documentId/versions/:versionId/file`

Downloads the original uploaded file. Returns 404 for versions ingested by the sample scripts.

### `DELETE /api/documents/:documentId/versions/:versionId`

Removes the version's vectors from Qdrant, then its PostgreSQL rows (and the document row when no versions remain), then its stored file. Returns 404 if the version does not exist, otherwise HTTP 200:

```json
{
  "documentId": "remote-work-policy",
  "versionId": "v3",
  "reopenedVersion": { "versionId": "v2", "validUntil": null }
}
```

If the deleted version was uploaded with `closePrevious=true`, the version it ended is reopened: it gets the deleted version's end date (open-ended if the deleted version was), provided it still ends exactly where the deleted version started. Deleting a middle version therefore lets the earlier version cover the gap up to the next one. `reopenedVersion` is `null` when nothing was reopened.

## Temporal behavior example

The sample `Remote Work Policy` has two adjacent versions:

| Version | Validity interval | Annual equipment allowance |
| --- | --- | --- |
| `v1` | `[2024-01-01, 2026-01-01)` | $300 |
| `v2` | `[2026-01-01, ∞)` | $600 |

- On **2025-06-01**, `v1` is valid and the allowance is **$300**.
- On **2026-01-01**, `v1` has expired and `v2` is valid; the allowance is **$600**.

The boundary date belongs to `v2`: `validUntil` is exclusive, while `validFrom` is inclusive.

## Testing and quality

| Command (run in) | What it covers | Needs services |
| --- | --- | --- |
| `npm run test:unit` (`apps/api`) | Citation checking, chunking, interval maths, version overlap rules, JSON loading, text extraction, upload metadata, file storage | No |
| `npm test` (`apps/web`) | Timeline maths and boundary navigation, citation marker parsing, answer section parsing | No |
| `npm run test:e2e` (`apps/web`) | Builds the app and drives it in Chrome with Playwright against a stateful mock API: asking, citations, the timeline, uploads with overlap validation, deletes with reopen, persistence, errors, phone drawers, keyboard-only use, and axe-core WCAG 2.2 AA scans in light and dark themes | No |
| `npm run test:e2e` (`apps/api`) | Files a throwaway document through the real API, asks on both sides of each version change and on the boundary day, checks citations, every upload error code, downloads, and that deleting versions reopens the right periods in PostgreSQL and Qdrant; removes everything it created, also on failure | API, PostgreSQL, Qdrant, Gemini |
| `npm run evaluate` (`apps/api`) | Seven retrieval cases and seven answer cases on the sample policy | API services |
| `npm run lint`, `npm run typecheck` (both) | ESLint and TypeScript | No |

The browser tests run on a fixed clock and in UTC, so dates never depend on the machine running them. Locally they use the installed Chrome; CI installs Playwright's Chromium.

[GitHub Actions](.github/workflows/ci.yml) runs everything that needs no external services on every push and pull request: the API typecheck and unit tests, and the web lint, unit tests, production build, typecheck, browser tests and accessibility scans.

Lighthouse was measured on the production build (`next build`, `next start`) with the API running, five runs per preset, reporting the median:

```powershell
npx lighthouse http://localhost:3001 --only-categories=performance,accessibility,best-practices,seo
npx lighthouse http://localhost:3001 --preset=desktop --only-categories=performance,accessibility,best-practices,seo
```

| Mobile | Desktop |
| --- | --- |
| ![Lighthouse mobile: 96, 100, 100, 100](docs/screenshots/lighthouse-mobile.png) | ![Lighthouse desktop: 100, 100, 100, 100](docs/screenshots/lighthouse-desktop.png) |

Mobile median: FCP 0.8 s, LCP 2.6 s, TBT 134 ms, CLS 0.00. Desktop median: FCP 0.2 s, LCP 0.6 s, TBT 0 ms, CLS 0.00. Mobile LCP varies between runs (0.8 s to 2.6 s) because Lighthouse simulates a slow phone from each run's trace.

## Evaluation

Run the build and both evaluation suites from `apps/api` after the sample data is ingested and the database, Qdrant, and Gemini settings are available:

```arduino
npm run build
npm run evaluate
```

The latest successful run compiled TypeScript successfully, passed all 7 retrieval cases (100.00%), and passed all 7 answer cases (100.00%). These results apply to the current seven-case dataset only. See the [detailed evaluation report](docs/evaluation-results.md) for per-case results, representative generated answers, retry observations, and limitations.

## Limitations and future improvements

Current limitations include the top-10 candidate search before temporal filtering, a seven-case evaluation dataset, manual database migrations, and separate PostgreSQL/Qdrant writes that are not atomic. The sample ingestion script is not designed as a repeatable upsert.

Uploads and deletes are not protected by authentication: anyone who can reach the API can add or remove documents. Scanned PDFs are rejected because there is no OCR. Uploaded files are stored on the API server's local disk.

Lighthouse and accessibility results come from automated tools on one page; automated scans find many but not all accessibility problems, so they do not replace testing with assistive technology.

Authentication, deployment configuration, production monitoring, and evaluation over a broader document set are possible future improvements; they are not implemented in this repository.

## License

There is no repository-level `LICENSE` file. `apps/api/package.json` declares `ISC` package metadata; this README does not assert a repository-wide license.
