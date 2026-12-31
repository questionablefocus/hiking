import { Link, useLocation, useNavigate } from "react-router";

import { DistanceUnitsSetting } from "~/components/settings/DistanceUnitsSetting";
import { TextLink } from "~/components/TextLink";
import { TextPage } from "~/components/TextPage";
import { signInPath, useAccount } from "~/lib/account";

import type { Route } from "./+types/settings";

export function meta(): Route.MetaDescriptors {
  return [
    { title: "Settings · Hiking" },
    { name: "description", content: "Choose kilometres or miles, and how route pages look." },
  ];
}

/** Back to the page settings were opened from, or to the map if they were opened straight from a link. */
function BackLink() {
  const location = useLocation();
  const navigate = useNavigate();
  const cameFromThisSite = location.key !== "default";
  return (
    <p>
      <Link
        to="/"
        onClick={(event) => {
          if (!cameFromThisSite) return;
          event.preventDefault();
          void navigate(-1);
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
 * Settings (PLAN A11): the same page for everyone, so the page cache can keep it. What's chosen is read and applied in
 * the browser (signed out, from the device) or comes with the signed-in person's account, and is saved as it changes.
 */
export default function SettingsPage() {
  return (
    <TextPage>
      <BackLink />
      <h2 className="text-2xl font-bold text-stone-900">Settings</h2>
      <WhereSettingsAreKept />
      <DistanceUnitsSetting />
      <p className="text-sm text-stone-600">Changes are saved as you make them.</p>
    </TextPage>
  );
}
