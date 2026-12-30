import type { ReactNode } from "react";

import { AppHeader } from "./AppHeader";

/** A page of text under the header, in a readable column: route books, My plans, messages. */
export function TextPage({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 p-4 text-stone-800">{children}</main>
    </div>
  );
}
