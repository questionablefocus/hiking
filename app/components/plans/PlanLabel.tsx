import type { Viewer } from "~/lib/plan-viewer";

/** Says whose plan this is, and whether others see your changes (`planLabel`), highlighted when they do. */
export function PlanLabel({ label, viewer }: { label: string | null; viewer: Viewer }) {
  if (!label) return null;
  const isShared = viewer === "collaborator";
  return (
    <p
      className={`inline-block rounded-md px-2 py-1 text-sm font-semibold ${isShared ? "bg-amber-100 text-amber-900" : "bg-stone-100 text-stone-800"}`}
    >
      {label}
    </p>
  );
}
