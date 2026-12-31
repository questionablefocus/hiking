import { useAccount } from "~/lib/account";
import { type PlanPeople, planLabel, type Viewer } from "~/lib/plan-viewer";

/** Says whose plan this is, and whether others see your changes (`planLabel`). Nothing where signing in is off. */
export function PlanLabel({ viewer, people }: { viewer: Viewer; people: PlanPeople }) {
  const label = planLabel(viewer, people, useAccount().canSignIn);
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
