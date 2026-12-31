import { displayName } from "./plan-people";

/**
 * Who's looking at a plan (PLAN A10c): its `owner` (it's theirs to edit, share and delete), a `collaborator` the owner
 * invited (who edits it too), someone else signed in (a `visitor`, who can save a copy), or someone `signed-out`,
 * whose page is the same as everyone's, so the page cache can keep it.
 */
export type Viewer = "owner" | "collaborator" | "visitor" | "signed-out";

export function viewerOf(
  plan: { ownerAccountId: string | null; isCollaborator: boolean },
  accountId: string | undefined,
): Viewer {
  if (!accountId) return "signed-out";
  if (plan.ownerAccountId === accountId) return "owner";
  return plan.isCollaborator ? "collaborator" : "visitor";
}

/** Whose plan it is, as its pages say. */
interface PlanPeople {
  ownerName: string | null;
  /** For a copy: whose plan it was copied from. */
  copiedFrom: { name: string | null } | null;
}

/**
 * What every page of a plan says it is, plainly, so it's obvious whether you're working on your own plan, with others
 * on theirs, or looking at someone else's. Where signing in is off, plans have no owners, and pages say nothing.
 * Worked out on the server, so a page carries only what its viewer is shown (not, say, whose plan a copy came from).
 */
export function planLabel(viewer: Viewer, { ownerName, copiedFrom }: PlanPeople, canSignIn: boolean): string | null {
  if (!canSignIn) return null;
  const owner = displayName(ownerName);
  switch (viewer) {
    case "owner":
      return copiedFrom ? `Your copy of ${displayName(copiedFrom.name)}'s plan` : "Your plan";
    case "collaborator":
      return `Shared with you by ${owner}: everyone on this plan sees your changes`;
    default:
      return `${owner}'s plan`;
  }
}
