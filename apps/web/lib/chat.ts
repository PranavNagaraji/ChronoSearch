import type { AnswerSource, Citation } from "./api";

/** One entry in the conversation log. */
export type ChatMessage =
  | { id: string; role: "question"; text: string; targetDate: string }
  | {
      id: string;
      role: "answer";
      /** The question this answers, for the evidence panel heading. */
      question: string;
      text: string;
      targetDate: string;
      retrievedChunks: number;
      sources: AnswerSource[];
      citations: Citation[];
    }
  | { id: string; role: "notice"; text: string; tone: "info" | "error" };

export type AnswerMessage = Extract<ChatMessage, { role: "answer" }>;

const STORAGE_KEY = "chronosearch.log.v2";
const MAX_STORED_MESSAGES = 200;

function isMessage(value: unknown): value is ChatMessage {
  if (typeof value !== "object" || value === null) return false;
  const { id, role, text } = value as Record<string, unknown>;
  return (
    typeof id === "string" &&
    typeof text === "string" &&
    (role === "question" || role === "answer" || role === "notice")
  );
}

export function loadMessages(): ChatMessage[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isMessage).map((message) =>
      message.role === "answer"
        ? { ...message, citations: message.citations ?? [], sources: message.sources ?? [] }
        : message,
    );
  } catch {
    return [];
  }
}

export function saveMessages(messages: ChatMessage[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)));
  } catch {
    // Storage can be full or disabled; history is a convenience only.
  }
}

export function clearStoredMessages(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore.
  }
}

export function newId(): string {
  return crypto.randomUUID();
}
