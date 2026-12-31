import { useLocation } from "react-router";

import { type SignedInPerson, signInPath, useAccount } from "~/lib/account";
import { useIsHydrated } from "~/lib/use-is-hydrated";

import { QUIET_BUTTON_CLASS_NAME, QUIET_ICON_BUTTON_CLASS_NAME } from "./button-styles";

const MENU_ITEM_CLASS_NAME =
  "flex min-h-11 w-full items-center px-4 text-left text-sm font-semibold text-stone-800 hover:bg-stone-100";

/**
 * The page to come back to after signing in or out: this one, unless it's part of signing in (a sign-in that didn't
 * finish), which would only fail again.
 *
 * The server's HTML names the page by its path alone. The page cache keeps a signed-out page for everyone whose
 * address differs only in a query it ignores (`?utm_source=…`), so a query in the kept HTML would be the first
 * visitor's, sending everyone else back to their address. Once the page has hydrated, the browser adds this visitor's
 * own query.
 */
function useReturnPath(): string {
  const { pathname, search } = useLocation();
  const isHydrated = useIsHydrated();
  if (pathname.startsWith("/auth/")) return "/";
  return isHydrated ? `${pathname}${search}` : pathname;
}

function Avatar({ person }: { person: SignedInPerson }) {
  if (person.picture) {
    return <img src={person.picture} alt="" referrerPolicy="no-referrer" className="size-8 rounded-full" />;
  }
  return (
    <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-full bg-accent-700 text-white">
      {person.name.charAt(0).toUpperCase()}
    </span>
  );
}

/** A sign-out form, posted to `action`, coming back to `returnTo` if given. */
function SignOutButton({ action, returnTo, children }: { action: string; returnTo?: string; children: string }) {
  return (
    <form method="post" action={action}>
      {returnTo && <input type="hidden" name="return_to" value={returnTo} />}
      <button type="submit" className={MENU_ITEM_CLASS_NAME}>
        {children}
      </button>
    </form>
  );
}

function SignedInMenu({ person }: { person: SignedInPerson }) {
  const returnTo = useReturnPath();
  return (
    <details className="group relative">
      <summary
        aria-label={`Account: ${person.name}`}
        className={`${QUIET_ICON_BUTTON_CLASS_NAME} cursor-pointer list-none group-open:bg-stone-100 [&::-webkit-details-marker]:hidden`}
      >
        <Avatar person={person} />
      </summary>
      <div className="absolute right-0 z-30 mt-1 w-56 rounded-lg border border-stone-200 bg-white py-1 shadow-lg">
        <p className="truncate px-4 py-2 text-sm text-stone-700">{person.name}</p>
        <a href="/my-plans" className={MENU_ITEM_CLASS_NAME}>
          My plans
        </a>
        <SignOutButton action="/auth/sign-out" returnTo={returnTo}>
          Sign out
        </SignOutButton>
        <SignOutButton action="/auth/sign-out-of-all-apps">Sign out of all apps</SignOutButton>
      </div>
    </details>
  );
}

/**
 * "Sign in" for a signed-out person, or the signed-in person's picture with their account menu. Nothing where signing
 * in isn't set up. Signing in and out are whole-page requests, so the page is rendered afresh for whoever is now there.
 */
export function AccountMenu() {
  const account = useAccount();
  const returnTo = useReturnPath();
  if (!account.canSignIn) return null;
  if (account.signedIn) return <SignedInMenu person={account.signedIn} />;
  return (
    <a href={signInPath(returnTo)} className={QUIET_BUTTON_CLASS_NAME}>
      Sign in
    </a>
  );
}
