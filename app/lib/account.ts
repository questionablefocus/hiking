import type { Session } from "@questionablefocus/auth-client";
import { useRouteLoaderData } from "react-router";

import type { loader as rootLoader } from "../root";

/** Who's signed in, as the header shows them. */
export interface SignedInPerson {
  /** Their account (the shared sign-in's `accountId`): theirs alone, shown to nobody, for keeping things per account. */
  accountId: string;
  /** Their name, or their email address if the account has no name. */
  name: string;
  picture: string | null;
}

/** Whether signing in is offered at all (it isn't where it's not set up), and who's signed in. */
export type Account = { canSignIn: false } | { canSignIn: true; signedIn: SignedInPerson | null };

/** Whether someone is signed in. */
export function isSignedIn(account: Account): boolean {
  return account.canSignIn && account.signedIn !== null;
}

/** The account, from the root loader. Pages rendered without it (error pages) show no sign-in. */
export function useAccount(): Account {
  return useRouteLoaderData<typeof rootLoader>("root")?.account ?? { canSignIn: false };
}

/** The account for the header. Signed-out pages show the same for everyone, so the edge cache can keep them. */
export function accountOf(session: Session | null, canSignIn: boolean): Account {
  if (!canSignIn) return { canSignIn: false };
  if (!session) return { canSignIn: true, signedIn: null };
  const { accountId, picture } = session;
  return { canSignIn: true, signedIn: { accountId, name: session.name ?? session.email, picture } };
}

/** Where "Sign in" goes, to come back to `returnTo` (a path on hiking) once signed in. */
export function signInPath(returnTo: string): string {
  return `/auth/sign-in?return_to=${encodeURIComponent(returnTo)}`;
}
