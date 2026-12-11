"use client";

import dynamic from "next/dynamic";

// The chat reads localStorage and today's date while it initializes, so it is
// rendered only in the browser instead of being prerendered on the server.
const ChatApp = dynamic(() => import("@/components/ChatApp"), {
  ssr: false,
  loading: () => (
    <div className="flex h-dvh items-center justify-center text-sm text-zinc-500">Loading ChronoSearch…</div>
  ),
});

export default function Home() {
  return <ChatApp />;
}
