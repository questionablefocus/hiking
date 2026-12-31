import type { Session } from "@questionablefocus/auth-client";

/**
 * Someone on a plan, as the plan keeps them (PLAN A10c): their account, and the name others see them by, from the
 * shared sign-in's `name`. Never their email: an account with no name has none, and is shown as "Someone".
 */
export interface PlanPerson {
  accountId: string;
  name: string | null;
}

/** How longest a name is kept: plenty for a person's name, and a bound on what a plan's page shows. */
const LONGEST_NAME = 100;

/** The signed-in person, as a plan keeps them. */
export function planPersonOf(session: Session): PlanPerson {
  const name = session.name?.trim().slice(0, LONGEST_NAME);
  return { accountId: session.accountId, name: name || null };
}

/** The name to show for someone on a plan: theirs, or "Someone" if their account has none (or the plan has no owner). */
export function displayName(name: string | null): string {
  return name ?? "Someone";
}

/** A plan has at most this many collaborators, besides its owner, so a link shared too widely can't grow it for ever. */
export const MOST_COLLABORATORS = 50;

/** Someone the owner invited, as the owner's page lists them. */
export interface Collaborator {
  /** Names them in the owner's "Remove" form, without showing their account ID. */
  handle: number;
  name: string | null;
  joinedAt: string;
}

export interface PlanSharing {
  /** The invite link's secret, or null while the link is off. */
  inviteToken: string | null;
  collaborators: Collaborator[];
}
