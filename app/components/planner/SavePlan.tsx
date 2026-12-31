import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { isSignedIn, signInPath, useAccount } from "~/lib/account";
import { forgetPlannerDraft } from "~/lib/planner-draft";
import type { SavePlanRequest } from "~/lib/saved-plan";
import type { StarredPlace, TripInputs } from "~/lib/trip-plan";

const TURNSTILE_SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: { sitekey: string; callback: (token: string) => void; "error-callback": () => void },
  ) => string;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let turnstileScript: Promise<TurnstileApi> | null = null;

/** Loads Cloudflare's Turnstile script once, the first time someone saves a plan. */
function loadTurnstile(): Promise<TurnstileApi> {
  turnstileScript ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.addEventListener("load", () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error("No Turnstile")),
    );
    script.addEventListener("error", () => {
      turnstileScript = null;
      reject(new Error("Couldn't load Turnstile"));
    });
    document.head.appendChild(script);
  });
  return turnstileScript;
}

/**
 * What happens to a saved plan: anyone with the link can see it. Signed in, it's kept in My plans, and its owner can
 * keep changing it at the same link; signed out (only where signing in is off), it can't be changed.
 */
function AboutSavedPlans({ signedIn }: { signedIn: boolean }) {
  return (
    <p className="text-xs text-stone-600">
      {signedIn
        ? "Anyone with the link can see the plan. It's kept in My plans, and you can keep changing it at the same link."
        : "Anyone with the link can see the plan. A saved plan can't be changed: editing it saves a new copy."}
    </p>
  );
}

/** Signing in again, to come back to the planner, which starts from the trip kept as a draft. */
function SignInAgain() {
  const { pathname, search } = useLocation();
  return (
    <Link
      to={signInPath(`${pathname}${search}`)}
      reloadDocument
      className="text-sm font-semibold text-accent-700 underline"
    >
      Sign in again (your trip is kept)
    </Link>
  );
}

type SaveState =
  | { step: "idle" }
  | { step: "checking" }
  | { step: "saving" }
  | { step: "failed"; message: string }
  | { step: "signed-out"; message: string };

function TurnstileCheck({
  siteKey,
  onToken,
  onError,
}: {
  siteKey: string;
  onToken: (token: string) => void;
  onError: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onToken, onError });
  useEffect(() => {
    callbacks.current = { onToken, onError };
  });
  useEffect(() => {
    let widgetId: string | null = null;
    let turnstile: TurnstileApi | null = null;
    loadTurnstile()
      .then((api) => {
        if (!containerRef.current) return;
        turnstile = api;
        widgetId = api.render(containerRef.current, {
          sitekey: siteKey,
          callback: (token) => callbacks.current.onToken(token),
          "error-callback": () => callbacks.current.onError(),
        });
      })
      .catch(() => callbacks.current.onError());
    return () => {
      if (turnstile && widgetId) turnstile.remove(widgetId);
    };
  }, [siteKey]);
  return <div ref={containerRef} data-testid="turnstile" />;
}

/**
 * Saves the plan (its days and the places starred, as snapshots) behind an unguessable link, then opens the saved
 * plan's summary page. Someone signed in saves straight away; someone signed out (only where signing in is off) first
 * passes a Cloudflare Turnstile check that they aren't a robot.
 */
export function SavePlan({
  routeId,
  inputs,
  starred,
  turnstileSiteKey,
  draftKey,
}: {
  routeId: string;
  inputs: TripInputs;
  starred: StarredPlace[];
  turnstileSiteKey: string;
  /** Where the unsaved trip is kept, forgotten once it's saved: its link is its record from then on. */
  draftKey: string;
}) {
  const navigate = useNavigate();
  const [state, setState] = useState<SaveState>({ step: "idle" });
  const signedIn = isSignedIn(useAccount());

  async function save(turnstileToken: string | null) {
    setState({ step: "saving" });
    const request: SavePlanRequest = { turnstileToken, routeId, inputs, starred };
    const response = await fetch("/api/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    }).catch(() => null);
    if (!response?.ok) {
      const body = (await response?.json().catch(() => null)) as { error?: string } | null;
      const message = body?.error ?? "Couldn't save the plan. Please try again.";
      // Signed out meanwhile (from another app, or the session ran out): the trip is kept here while they sign in.
      setState(response?.status === 401 ? { step: "signed-out", message } : { step: "failed", message });
      return;
    }
    const { id } = (await response.json()) as { id: string };
    forgetPlannerDraft(draftKey);
    navigate(`/plans/${id}`);
  }

  return (
    <section aria-label="Save and share" className="space-y-2 print:hidden">
      {state.step === "idle" || state.step === "failed" || state.step === "signed-out" ? (
        <button
          type="button"
          onClick={() => (signedIn ? save(null) : setState({ step: "checking" }))}
          className="flex min-h-11 w-full items-center justify-center rounded-lg bg-accent-700 px-4 font-semibold text-white hover:bg-accent-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600"
        >
          Save and share this plan
        </button>
      ) : null}
      {state.step === "checking" && (
        <TurnstileCheck
          siteKey={turnstileSiteKey}
          onToken={save}
          onError={() => setState({ step: "failed", message: "The robot check didn't work. Please try again." })}
        />
      )}
      <output aria-live="polite" className="block text-sm text-stone-700">
        {state.step === "checking" && "Checking you're not a robot…"}
        {state.step === "saving" && "Saving…"}
        {(state.step === "failed" || state.step === "signed-out") && state.message}
      </output>
      {state.step === "signed-out" && <SignInAgain />}
      <AboutSavedPlans signedIn={signedIn} />
    </section>
  );
}
