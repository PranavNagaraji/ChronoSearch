"use client";

import { useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { ACCEPTED_FILE_TYPES } from "@/lib/api";
import { formatLong } from "@/lib/timeline";
import { ArrowUpIcon, PaperclipIcon } from "./icons";

interface ComposerProps {
  targetDate: string;
  onSend: (question: string) => void;
  onAttach: (file: File) => void;
  busy: boolean;
}

export function Composer({ targetDate, onSend, onAttach, busy }: ComposerProps) {
  const [question, setQuestion] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const canSend = !busy && question.trim().length > 0;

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
    <form onSubmit={submit} className="rounded-sm border border-rule-strong bg-raised has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-accent">
      <label htmlFor="question" className="sr-only">
        Question
      </label>
      <textarea
        id="question"
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="What did the policy say about…"
        rows={2}
        className="field-sizing-content max-h-48 min-h-14 w-full resize-none bg-transparent px-4 pt-3 pb-1 text-[15px] leading-6 text-ink outline-none placeholder:text-ink-3"
      />
      <div className="flex items-center gap-3 px-2 pb-2">
        <input
          ref={fileInput}
          type="file"
          accept={ACCEPTED_FILE_TYPES}
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onAttach(file);
            event.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-sm px-2 py-1.5 text-xs font-medium text-ink-2 hover:bg-sunk hover:text-ink"
        >
          <PaperclipIcon width={14} height={14} />
          Attach
        </button>
        <span className="hidden truncate font-mono text-[11px] text-ink-3 sm:inline">
          answering as of {formatLong(targetDate)} · Enter to ask, Shift+Enter for a new line
        </span>
        <button
          type="submit"
          disabled={!canSend}
          className="ml-auto inline-flex items-center gap-1.5 rounded-sm bg-ink px-3 py-1.5 text-sm font-medium text-paper hover:bg-ink-2 disabled:opacity-35 disabled:hover:bg-ink"
        >
          {busy ? "Reading…" : "Ask"}
          {!busy && <ArrowUpIcon width={14} height={14} />}
        </button>
      </div>
    </form>
  );
}
