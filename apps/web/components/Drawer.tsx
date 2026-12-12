"use client";

import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { CloseIcon } from "./icons";

interface DrawerProps {
  title: string;
  side: "left" | "right";
  onClose: () => void;
  children: ReactNode;
}

/** A side sheet for small screens, built on <dialog> for focus trapping and Esc. */
export function Drawer({ title, side, onClose, children }: DrawerProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) ref.current?.close();
      }}
      className={`fixed inset-y-0 m-0 h-dvh max-h-none w-[min(22rem,88vw)] border-rule bg-paper p-0 text-ink ${
        side === "left" ? "left-0 border-r" : "right-0 left-auto border-l"
      }`}
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-end border-b border-rule px-3 py-2">
          <button
            type="button"
            onClick={() => ref.current?.close()}
            className="inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs text-ink-2 hover:bg-sunk hover:text-ink"
          >
            <CloseIcon width={14} height={14} />
            Close
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </dialog>
  );
}
