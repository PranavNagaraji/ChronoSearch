"use client";

import { useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { ACCEPTED_FILE_TYPES } from "@/lib/api";

interface ComposerProps {
  targetDate: string;
  onTargetDateChange: (date: string) => void;
  onSend: (question: string) => void;
  onAttach: (file: File) => void;
  busy: boolean;
}

export function Composer({ targetDate, onTargetDateChange, onSend, onAttach, busy }: ComposerProps) {
  const [question, setQuestion] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const canSend = !busy && question.trim().length > 0 && targetDate.length > 0;

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!canSend) return;
    onSend(question.trim());
    setQuestion("");
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form
      onSubmit={submit}
      className="rounded-2xl border border-zinc-300 bg-white p-2 shadow-sm focus-within:border-zinc-500 dark:border-zinc-700 dark:bg-zinc-900"
    >
      <label htmlFor="question" className="sr-only">
        Your question
      </label>
      <textarea
        id="question"
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Ask about your documents…"
        rows={2}
        className="field-sizing-content max-h-48 min-h-12 w-full resize-none bg-transparent px-2 py-1.5 outline-none"
      />

      <div className="flex flex-wrap items-center gap-2 px-1 pt-1">
        <input
          ref={fileInput}
          type="file"
          accept={ACCEPTED_FILE_TYPES}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onAttach(file);
            event.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className="rounded-lg px-2.5 py-1.5 text-sm text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
          title="Upload a document (.txt, .md, .pdf, .docx, .json)"
        >
          📎 Upload
        </button>

        <label className="flex items-center gap-1.5 text-sm text-zinc-600 dark:text-zinc-300">
          As of
          <input
            type="date"
            value={targetDate}
            onChange={(event) => onTargetDateChange(event.target.value)}
            required
            className="rounded-md border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700"
          />
        </label>

        <button
          type="submit"
          disabled={!canSend}
          className="ml-auto rounded-lg bg-zinc-900 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {busy ? "Searching…" : "Send"}
        </button>
      </div>
    </form>
  );
}
