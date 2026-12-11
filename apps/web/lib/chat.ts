import type { AnswerSource } from "./api";

export type ChatMessage =
  | { id: string; role: "user"; text: string; targetDate: string }
  | {
      id: string;
      role: "assistant";
      text: string;
      targetDate: string;
      retrievedChunks: number;
      sources: AnswerSource[];
    }
  | { id: string; role: "system"; text: string; tone: "info" | "error" };

const STORAGE_KEY = "chronosearch.chat.v1";
const MAX_STORED_MESSAGES = 200;

export function loadMessages(): ChatMessage[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChatMessage[]) : [];
  } catch {
    return [];
  }
}

export function saveMessages(messages: ChatMessage[]): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)),
    );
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
