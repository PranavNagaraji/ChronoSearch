"use client";

import dynamic from "next/dynamic";

// The app reads localStorage and today's date while it initializes, so it is
// rendered in the browser. The static shell below is prerendered and shown
// until it loads, which keeps the first paint fast.
function Shell() {
  return (
    <div className="grid h-dvh grid-cols-1 md:grid-cols-[17rem_minmax(0,1fr)]">
      <div className="hidden border-r border-rule bg-sunk md:block">
        <div className="border-b border-rule px-5 py-5">
          <p className="font-serif text-xl leading-none tracking-tight text-ink">ChronoSearch</p>
          <p className="mt-1 font-mono text-[10px] text-ink-3">answers as of any date</p>
        </div>
      </div>
      <main className="mx-auto w-full max-w-[46rem] px-5 py-24 md:px-8">
        <h1 className="sr-only">ChronoSearch</h1>
        <p className="label">Temporal question answering</p>
        <p className="mt-3 font-serif text-[2.1rem] leading-[1.15] text-ink">
          Ask what your documents said on a given day.
        </p>
        <p className="mt-4 font-mono text-xs text-ink-3">Opening the library…</p>
      </main>
    </div>
  );
}

const ChatApp = dynamic(() => import("@/components/ChatApp"), {
  ssr: false,
  loading: Shell,
});

export default function Home() {
  return <ChatApp />;
}
