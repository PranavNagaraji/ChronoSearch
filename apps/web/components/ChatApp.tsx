"use client";

// Rendered only in the browser (see app/page.tsx), so it can read
// localStorage and today's date while initializing state.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent } from "react";
import {
  ACCEPTED_FILE_TYPES,
  askQuestion,
  checkHealth,
  deleteVersion,
  listDocuments,
  todayIso,
} from "@/lib/api";
import type { DocumentSummary, UploadResult, VersionSummary } from "@/lib/api";
import { clearStoredMessages, loadMessages, newId, saveMessages } from "@/lib/chat";
import type { AnswerMessage, ChatMessage } from "@/lib/chat";
import { buildDomain, formatLong, formatShort } from "@/lib/timeline";
import { Composer } from "./Composer";
import { Drawer } from "./Drawer";
import { EvidencePanel } from "./EvidencePanel";
import { LibraryIcon, QuoteIcon } from "./icons";
import { LibraryPanel } from "./LibraryPanel";
import { MessageBlock } from "./MessageBlock";
import { TimeScrubber } from "./TimeScrubber";
import { UploadDialog } from "./UploadDialog";

type Health = "checking" | "ok" | "down";
type DrawerName = "library" | "evidence" | null;

const SAMPLE_QUESTIONS = [
  "What was the annual equipment allowance?",
  "How many days a week could employees work remotely?",
];

function Wordmark() {
  return (
    <div>
      <p className="font-serif text-xl leading-none tracking-tight text-ink">ChronoSearch</p>
      <p className="mt-1 font-mono text-[10px] text-ink-3">answers as of any date</p>
    </div>
  );
}

function isNarrow(): boolean {
  return window.matchMedia("(max-width: 1023px)").matches;
}

export default function ChatApp() {
  const [messages, setMessages] = useState<ChatMessage[]>(loadMessages);
  const [today] = useState(todayIso);
  const [targetDate, setTargetDate] = useState(todayIso);
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState<Health>("checking");

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState(true);
  const [documentsError, setDocumentsError] = useState("");

  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [drawer, setDrawer] = useState<DrawerName>(null);
  const [activeAnswerId, setActiveAnswerId] = useState<string | null>(null);
  const [activeRef, setActiveRef] = useState<number | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);

  const appendMessage = useCallback((message: ChatMessage) => {
    setMessages((current) => [...current, message]);
  }, []);

  const refreshDocuments = useCallback(async () => {
    setDocumentsLoading(true);
    try {
      setDocuments(await listDocuments());
      setDocumentsError("");
    } catch (error) {
      setDocumentsError(error instanceof Error ? error.message : "Failed to load documents.");
    } finally {
      setDocumentsLoading(false);
    }
  }, []);

  useEffect(() => {
    checkHealth()
      .then(() => setHealth("ok"))
      .catch(() => setHealth("down"));
    // Async load: state is set after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshDocuments();
  }, [refreshDocuments]);

  useEffect(() => {
    saveMessages(messages);
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  const domain = useMemo(() => buildDomain(documents, targetDate, today), [documents, targetDate, today]);

  const answers = messages.filter((m): m is AnswerMessage => m.role === "answer");
  const activeAnswer = answers.find((m) => m.id === activeAnswerId) ?? answers.at(-1);
  const hasSampleDocument = documents.some((doc) => doc.documentId === "remote-work-policy");

  async function handleSend(question: string) {
    const date = targetDate;
    appendMessage({ id: newId(), role: "question", text: question, targetDate: date });
    setBusy(true);
    try {
      const result = await askQuestion(question, date);
      const id = newId();
      appendMessage({
        id,
        role: "answer",
        question,
        text: result.answer,
        targetDate: result.targetDate,
        retrievedChunks: result.retrievedChunks,
        sources: result.sources ?? [],
        citations: result.citations ?? [],
      });
      setActiveAnswerId(id);
      setActiveRef(null);
    } catch (error) {
      appendMessage({
        id: newId(),
        role: "notice",
        tone: "error",
        text: error instanceof Error ? error.message : "Failed to get an answer. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  function handleCite(answerId: string, ref: number) {
    setActiveAnswerId(answerId);
    setActiveRef(ref);
    if (isNarrow()) setDrawer("evidence");
  }

  function handleShowEvidence(answerId: string) {
    setActiveAnswerId(answerId);
    setActiveRef(null);
    if (isNarrow()) setDrawer("evidence");
  }

  function handleUploaded(result: UploadResult) {
    const ended = result.endedVersion
      ? ` ${result.endedVersion.versionId} now ends ${formatShort(result.endedVersion.validUntil)}.`
      : "";
    appendMessage({
      id: newId(),
      role: "notice",
      tone: "info",
      text:
        `Filed “${result.title}” ${result.versionId} from ${result.originalFilename}: ` +
        `${result.chunks} passage${result.chunks === 1 ? "" : "s"} indexed, in force ` +
        `${formatShort(result.validFrom)} – ${result.validUntil ? formatShort(result.validUntil) : "open"}.${ended}`,
    });
    void refreshDocuments();
  }

  async function handleDelete(doc: DocumentSummary, version: VersionSummary) {
    const confirmed = window.confirm(
      `Permanently delete “${doc.title}” ${version.versionId}` +
        `${version.originalFilename ? ` and its stored file ${version.originalFilename}` : ""}? ` +
        "This cannot be undone.",
    );
    if (!confirmed) return;
    try {
      const result = await deleteVersion(doc.documentId, version.versionId);
      const reopened = result?.reopenedVersion;
      const reopenedText = reopened
        ? ` ${reopened.versionId} is in force again ${
            reopened.validUntil ? `until ${formatShort(reopened.validUntil)}` : "with no end date"
          }.`
        : "";
      appendMessage({
        id: newId(),
        role: "notice",
        tone: "info",
        text: `Deleted “${doc.title}” ${version.versionId}.${reopenedText}`,
      });
    } catch (error) {
      appendMessage({
        id: newId(),
        role: "notice",
        tone: "error",
        text: error instanceof Error ? error.message : "Failed to delete the version.",
      });
    } finally {
      void refreshDocuments();
    }
  }

  function handleClear() {
    setMessages([]);
    setActiveAnswerId(null);
    setActiveRef(null);
    clearStoredMessages();
  }

  function openUpload() {
    setDrawer(null);
    uploadInput.current?.click();
  }

  function handleDragOver(event: DragEvent) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setDragging(true);
  }

  function handleDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) setPendingFile(file);
  }

  const library = (
    <LibraryPanel
      documents={documents}
      loading={documentsLoading}
      error={documentsError}
      asOf={targetDate}
      domain={domain}
      health={health}
      onUpload={openUpload}
      onRefresh={() => void refreshDocuments()}
      onDelete={handleDelete}
    />
  );

  const evidence = (
    <EvidencePanel
      answer={activeAnswer}
      activeRef={activeAnswer?.id === activeAnswerId || !activeAnswerId ? activeRef : null}
      documents={documents}
      onSelectRef={(ref) => setActiveRef(ref)}
    />
  );

  return (
    <div className="grid h-dvh grid-cols-1 md:grid-cols-[17rem_minmax(0,1fr)] lg:grid-cols-[17rem_minmax(0,1fr)_23rem]">
      <aside aria-label="Library" className="hidden min-h-0 flex-col border-r border-rule bg-sunk md:flex">
        <div className="border-b border-rule px-5 py-5">
          <Wordmark />
        </div>
        <div className="min-h-0 flex-1">{library}</div>
      </aside>

      <main
        className="relative flex min-h-0 flex-col"
        onDragOver={handleDragOver}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={handleDrop}
      >
        <h1 className="sr-only">ChronoSearch</h1>
        <header className="border-b border-rule px-5 pt-4 pb-1 md:px-8">
          <div className="mb-3 flex items-center gap-2 md:hidden">
            <Wordmark />
          </div>
          <div className="mb-3 flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setDrawer("library")}
              className="inline-flex items-center gap-1.5 rounded-sm border border-rule px-2.5 py-1 text-xs text-ink-2 hover:border-ink hover:text-ink md:hidden"
            >
              <LibraryIcon width={14} height={14} />
              Library
            </button>
            <button
              type="button"
              onClick={() => setDrawer("evidence")}
              className="inline-flex items-center gap-1.5 rounded-sm border border-rule px-2.5 py-1 text-xs text-ink-2 hover:border-ink hover:text-ink"
            >
              <QuoteIcon width={14} height={14} />
              Evidence
            </button>
          </div>
          <TimeScrubber domain={domain} value={targetDate} today={today} onChange={setTargetDate} />
        </header>

        <section aria-labelledby="conversation-heading" className="min-h-0 flex-1 overflow-y-auto">
          <h2 id="conversation-heading" className="sr-only">
            Conversation
          </h2>
          <div className="mx-auto flex max-w-[46rem] flex-col gap-6 px-5 py-8 md:px-8">
            {messages.length === 0 && (
              <div className="pt-4">
                <p className="label">Temporal question answering</p>
                <p className="mt-3 font-serif text-[2.1rem] leading-[1.15] text-ink">
                  Ask what your documents said on a given day.
                </p>
                <p className="mt-4 max-w-[58ch] text-[15px] leading-7 text-ink-2">
                  Set the date on the timeline, then ask. Only the versions in force on that day are read, and each
                  claim in the answer is numbered back to the passage it came from.
                </p>
                <ol className="mt-8 max-w-[58ch] divide-y divide-rule border-y border-rule">
                  {[
                    ["01", "File each version of a document with the dates it was in force."],
                    ["02", "Drag the timeline, or type a date, to choose the day you are asking about."],
                    ["03", "Ask. Hover a numbered marker to read the passage behind the claim."],
                  ].map(([step, text]) => (
                    <li key={step} className="flex gap-4 py-3">
                      <span className="pt-0.5 font-mono text-xs text-accent">{step}</span>
                      <p className="text-sm leading-6 text-ink-2">{text}</p>
                    </li>
                  ))}
                </ol>
                {hasSampleDocument && (
                  <div className="mt-8">
                    <p className="label">Try the sample policy</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {SAMPLE_QUESTIONS.map((question) => (
                        <button
                          key={question}
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSend(question)}
                          className="rounded-sm border border-rule-strong px-3 py-1.5 text-left text-sm text-ink-2 hover:border-ink hover:text-ink disabled:opacity-40"
                        >
                          {question}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {messages.map((message) => (
              <MessageBlock
                key={message.id}
                message={message}
                isActive={message.role === "answer" && message.id === activeAnswer?.id}
                activeRef={activeRef}
                onCite={handleCite}
                onShowEvidence={handleShowEvidence}
              />
            ))}

            {busy && (
              <div role="status" className="pl-4">
                <p className="font-mono text-xs text-ink-3">Reading versions in force on {formatLong(targetDate)}…</p>
                <div className="reading-rule mt-2 h-px w-48 bg-rule" />
              </div>
            )}

            {messages.length > 0 && !busy && (
              <div className="flex justify-end">
                <button type="button" onClick={handleClear} className="font-mono text-[11px] text-ink-3 hover:text-ink">
                  Clear conversation
                </button>
              </div>
            )}
            <div ref={endRef} />
          </div>
        </section>

        <div className="mx-auto w-full max-w-[46rem] px-5 pb-5 md:px-8">
          <Composer targetDate={targetDate} onSend={handleSend} onAttach={setPendingFile} busy={busy} />
        </div>

        {dragging && (
          <div className="pointer-events-none absolute inset-3 flex items-center justify-center rounded-sm border border-dashed border-ink bg-paper/90">
            <p className="font-serif text-xl text-ink">Drop to file this document</p>
          </div>
        )}
      </main>

      <aside aria-label="Evidence" className="hidden min-h-0 overflow-y-auto border-l border-rule bg-sunk lg:block">
        {evidence}
      </aside>

      {drawer === "library" && (
        <Drawer title="Library" side="left" onClose={() => setDrawer(null)}>
          {library}
        </Drawer>
      )}
      {drawer === "evidence" && (
        <Drawer title="Evidence" side="right" onClose={() => setDrawer(null)}>
          {evidence}
        </Drawer>
      )}

      <input
        ref={uploadInput}
        type="file"
        accept={ACCEPTED_FILE_TYPES}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) setPendingFile(file);
          event.target.value = "";
        }}
      />

      {pendingFile && (
        <UploadDialog
          key={`${pendingFile.name}-${pendingFile.size}-${pendingFile.lastModified}`}
          file={pendingFile}
          documents={documents}
          onClose={() => setPendingFile(null)}
          onUploaded={handleUploaded}
        />
      )}
    </div>
  );
}
