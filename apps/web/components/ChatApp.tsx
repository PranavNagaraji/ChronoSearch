"use client";

// Rendered only in the browser (see app/page.tsx), so it can read
// localStorage and today's date while initializing state.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent } from "react";
import {
  ACCEPTED_FILE_TYPES,
  askQuestion,
  checkHealth,
 deleteVersion, formatValidity, listDocuments, todayIso } from "@/lib/api";
import type { DocumentSummary, UploadResult, VersionSummary } from "@/lib/api";
import { clearStoredMessages, loadMessages, newId, saveMessages } from "@/lib/chat";
import type { ChatMessage } from "@/lib/chat";
import { Composer } from "./Composer";
import { DocumentSidebar } from "./DocumentSidebar";
import { MessageBubble } from "./MessageBubble";
import { UploadDialog } from "./UploadDialog";

type Health = "checking" | "ok" | "down";

export default function ChatApp() {
  const [messages, setMessages] = useState<ChatMessage[]>(loadMessages);
  const [targetDate, setTargetDate] = useState(todayIso);
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState<Health>("checking");

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState(true);
  const [documentsError, setDocumentsError] = useState("");

  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);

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

  // "documentId/versionId" keys of versions whose original file is stored.
  const downloadableVersions = useMemo(() => {
    const keys = new Set<string>();
    for (const doc of documents) {
      for (const version of doc.versions) {
        if (version.originalFilename) keys.add(`${doc.documentId}/${version.versionId}`);
      }
    }
    return keys;
  }, [documents]);

  async function handleSend(question: string) {
    const date = targetDate;
    appendMessage({ id: newId(), role: "user", text: question, targetDate: date });
    setBusy(true);
    try {
      const result = await askQuestion(question, date);
      appendMessage({
        id: newId(),
        role: "assistant",
        text: result.answer,
        targetDate: result.targetDate,
        retrievedChunks: result.retrievedChunks,
        sources: result.sources ?? [],
      });
    } catch (error) {
      appendMessage({
        id: newId(),
        role: "system",
        tone: "error",
        text: error instanceof Error ? error.message : "Failed to get an answer. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  function handleUploaded(result: UploadResult) {
    const ended = result.endedVersion
      ? ` ${result.endedVersion.versionId} now ends on ${result.endedVersion.validUntil}.`
      : "";
    appendMessage({
      id: newId(),
      role: "system",
      tone: "info",
      text:
        `Stored “${result.title}” ${result.versionId} from ${result.originalFilename}: ` +
        `${result.chunks} chunk${result.chunks === 1 ? "" : "s"}, valid ${formatValidity(result.validFrom, result.validUntil)}.` +
        ended,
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
        ? ` ${reopened.versionId} is valid again ${
            reopened.validUntil ? `until ${reopened.validUntil}` : "with no end date"
          }.`
        : "";
      appendMessage({
        id: newId(),
        role: "system",
        tone: "info",
        text: `Deleted “${doc.title}” ${version.versionId}.${reopenedText}`,
      });
    } catch (error) {
      appendMessage({
        id: newId(),
        role: "system",
        tone: "error",
        text: error instanceof Error ? error.message : "Failed to delete the version.",
      });
    } finally {
      void refreshDocuments();
    }
  }

  function handleNewChat() {
    setMessages([]);
    clearStoredMessages();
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

  return (
    <div className="grid h-dvh grid-cols-1 md:grid-cols-[18rem_1fr]">
      <div
        className={`${sidebarOpen ? "fixed inset-0 z-20 block bg-zinc-50 dark:bg-zinc-950" : "hidden"} min-h-0 md:static md:block`}
      >
        <DocumentSidebar
          documents={documents}
          loading={documentsLoading}
          error={documentsError}
          targetDate={targetDate}
          onRefresh={() => void refreshDocuments()}
          onUploadClick={() => uploadInput.current?.click()}
          onDelete={handleDelete}
        />
        {sidebarOpen && (
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="absolute right-3 bottom-3 rounded-md border px-3 py-1 text-sm md:hidden"
          >
            Close
          </button>
        )}
      </div>

      <main
        className="relative flex min-h-0 flex-col"
        onDragOver={handleDragOver}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={handleDrop}
      >
        <header className="flex items-center gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="rounded-md border border-zinc-300 px-2 py-1 text-sm md:hidden dark:border-zinc-700"
          >
            Documents
          </button>
          <h1 className="text-lg font-semibold">ChronoSearch</h1>
          <span
            className="flex items-center gap-1.5 text-xs text-zinc-500"
            title={health === "down" ? "Check that the Express API is running and NEXT_PUBLIC_API_URL is set." : undefined}
          >
            <span
              className={`inline-block size-2 rounded-full ${
                health === "ok" ? "bg-emerald-500" : health === "down" ? "bg-red-500" : "bg-zinc-400"
              }`}
            />
            {health === "ok" ? "API connected" : health === "down" ? "API unreachable" : "Connecting…"}
          </span>
          <button
            type="button"
            onClick={handleNewChat}
            disabled={messages.length === 0 || busy}
            className="ml-auto rounded-md px-2.5 py-1 text-sm text-zinc-600 hover:bg-zinc-100 disabled:opacity-40 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            New chat
          </button>
        </header>

        <div className="flex-1 overflow-y-auto" aria-live="polite">
          <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
            {messages.length === 0 && (
              <div className="mt-16 text-center text-zinc-500">
                <p className="text-lg font-medium text-zinc-800 dark:text-zinc-200">
                  Ask questions about your documents, as of any date.
                </p>
                <p className="mt-2 text-sm">
                  Upload a .txt, .md, .pdf, .docx or .json file with the date range it was in effect, then ask
                  away. Answers only use versions that were valid on the selected date.
                </p>
              </div>
            )}
            {messages.map((message) => (
              <MessageBubble key={message.id} message={message} downloadableVersions={downloadableVersions} />
            ))}
            {busy && (
              <div className="flex items-center gap-2 text-sm text-zinc-500" role="status">
                <span className="inline-block size-2 animate-pulse rounded-full bg-zinc-400" />
                Searching documents valid on {targetDate}…
              </div>
            )}
            <div ref={endRef} />
          </div>
        </div>

        <div className="mx-auto w-full max-w-3xl px-4 pb-4">
          <Composer
            targetDate={targetDate}
            onTargetDateChange={setTargetDate}
            onSend={handleSend}
            onAttach={setPendingFile}
            busy={busy}
          />
        </div>

        {dragging && (
          <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-2xl border-2 border-dashed border-zinc-400 bg-white/80 text-lg font-medium dark:bg-zinc-900/80">
            Drop a document to upload it
          </div>
        )}
      </main>

      <input
        ref={uploadInput}
        type="file"
        accept={ACCEPTED_FILE_TYPES}
        className="hidden"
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
