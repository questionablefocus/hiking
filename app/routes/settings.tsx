import { Link, useLocation, useNavigate } from "react-router";

import { DistanceUnitsSetting } from "~/components/settings/DistanceUnitsSetting";
import { PlacesSetting } from "~/components/settings/PlacesSetting";
import { PlannerDefaultsSetting } from "~/components/settings/PlannerDefaultsSetting";
import { RouteSectionsSetting } from "~/components/settings/RouteSectionsSetting";
import { TextLink } from "~/components/TextLink";
import { TextPage } from "~/components/TextPage";
import { signInPath, useAccount } from "~/lib/account";
import { useIsHydrated } from "~/lib/use-is-hydrated";

import type { Route } from "./+types/settings";

export function meta(): Route.MetaDescriptors {
  return [
    { title: "Settings · Hiking" },
    {
      name: "description",
      content:
        "Choose kilometres or miles, the places shown along routes, how new plans start, and what route pages show.",
    },
  ];
}

/**
 * Where "Back" goes: back in history when settings were opened from a page of this visit, within the app (keeping that
 * page's scroll position and state); the page on this site that opened them by a whole-page load (a tap before
 * hydration, or a new tab); or nowhere special, leaving the link to go to the map.
 */
function backDestination(openedWithinTheApp: boolean): -1 | string | null {
  if (openedWithinTheApp) return -1;
  if (!document.referrer) return null;
  const referrer = new URL(document.referrer);
  if (referrer.origin !== window.location.origin || referrer.pathname === "/settings") return null;
  return `${referrer.pathname}${referrer.search}`;
}

function isPlainClick(event: React.MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function BackLink() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <p>
      <Link
        to="/"
        onClick={(event) => {
          const destination = isPlainClick(event) ? backDestination(location.key !== "default") : null;
          if (destination === null) return;
          event.preventDefault();
          void (destination === -1 ? navigate(-1) : navigate(destination));
        }}
        className="font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800"
      >
        ← Back
      </Link>
    </p>
  );
}

/** Where settings are kept: with the account when signed in, otherwise on this device. */
function WhereSettingsAreKept() {
  const account = useAccount();
  if (account.canSignIn && account.signedIn) {
    return <p>Kept with your account, so they follow you to any device.</p>;
  }
  if (account.canSignIn) {
    return (
      <p>
        {"Kept on this device. "}
        <TextLink href={signInPath("/settings")} reloadDocument>
          Sign in
        </TextLink>
        {" to keep them with your account, on any device."}
      </p>
    );
  }
  return <p>Kept on this device.</p>;
}

/**
 * Every setting, disabled until the page has hydrated: a tap before then would change nothing, so it isn't offered.
 */
function AllSettings() {
  const isHydrated = useIsHydrated();
  return (
    <fieldset disabled={!isHydrated} className="min-w-0 space-y-8">
      <legend className="sr-only">Your settings</legend>
      <DistanceUnitsSetting />
      <PlacesSetting />
      <PlannerDefaultsSetting />
      <RouteSectionsSetting />
    </fieldset>
  );
}

/**
 * Settings (PLAN A11): the same page for everyone, so the page cache can keep it. What's chosen is read and applied in
 * the browser (signed out, from the device) or comes with the signed-in person's account, and is saved as it changes.
 */
export default function SettingsPage() {
  return (
    <TextPage>
      <BackLink />
      <h2 className="text-2xl font-bold text-stone-900">Settings</h2>
      <WhereSettingsAreKept />
      <AllSettings />
      <p className="text-sm text-stone-600">Changes are saved as you make them.</p>
    </TextPage>
  );
}
