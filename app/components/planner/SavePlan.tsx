import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { FOCUS_RING_CLASS_NAME } from "~/components/button-styles";
import { isSignedIn, signInPath, useAccount } from "~/lib/account";
import type { SavePlanRequest } from "~/lib/saved-plan";
import type { StarredPlace, TripInputs } from "~/lib/trip-plan";

const TURNSTILE_SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      "error-callback": () => void;
      "expired-callback": () => void;
    },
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
  if (window.turnstile) return Promise.resolve(window.turnstile);
  turnstileScript ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    const fail = (message: string) => {
      turnstileScript = null;
      script.remove();
      reject(new Error(message));
    };
    script.addEventListener("load", () => {
      if (window.turnstile) resolve(window.turnstile);
      else fail("No Turnstile");
    });
    script.addEventListener("error", () => fail("Couldn't load Turnstile"));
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
  onExpired,
}: {
  siteKey: string;
  onToken: (token: string) => void;
  onError: () => void;
  onExpired: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onToken, onError, onExpired });
  useEffect(() => {
    callbacks.current = { onToken, onError, onExpired };
  });
  useEffect(() => {
    let isCancelled = false;
    let widgetId: string | null = null;
    let turnstile: TurnstileApi | null = null;
    loadTurnstile()
      .then((api) => {
        if (isCancelled || !containerRef.current) return;
        turnstile = api;
        const renderedId = api.render(containerRef.current, {
          sitekey: siteKey,
          callback: (token) => {
            if (!isCancelled) callbacks.current.onToken(token);
          },
          "error-callback": () => {
            if (!isCancelled) callbacks.current.onError();
          },
          "expired-callback": () => {
            if (!isCancelled) callbacks.current.onExpired();
          },
        });
        if (isCancelled) api.remove(renderedId);
        else widgetId = renderedId;
      })
      .catch(() => {
        if (!isCancelled) callbacks.current.onError();
      });
    return () => {
      isCancelled = true;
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
  onSaved,
}: {
  routeId: string;
  inputs: TripInputs;
  starred: StarredPlace[];
  turnstileSiteKey: string;
  /** Once it's saved to a link of its own, which is its record from then on (the planner forgets its draft). */
  onSaved: () => void;
}) {
  const navigate = useNavigate();
  const [state, setState] = useState<SaveState>({ step: "idle" });
  const signedIn = isSignedIn(useAccount());
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  async function save(turnstileToken: string | null) {
    setState({ step: "saving" });
    const request: SavePlanRequest = { turnstileToken, routeId, inputs, starred };
    const response = await fetch("/api/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    }).catch(() => null);
    if (!isMountedRef.current) return;
    if (!response?.ok) {
      const body = (await response?.json().catch(() => null)) as { error?: string } | null;
      if (!isMountedRef.current) return;
      const message = body?.error ?? "Couldn't save the plan. Please try again.";
      // Signed out meanwhile (from another app, or the session ran out): the trip is kept here while they sign in.
      setState(response?.status === 401 ? { step: "signed-out", message } : { step: "failed", message });
      return;
    }
    let savedId: string | null = null;
    try {
      const body = (await response.json()) as { id?: unknown };
      if (typeof body.id === "string" && body.id.length > 0) savedId = body.id;
    } catch {
      savedId = null;
    }
    if (!isMountedRef.current) return;
    if (!savedId) {
      setState({ step: "failed", message: "Couldn't save the plan. Please try again." });
      return;
    }
    onSaved();
    navigate(`/plans/${savedId}`);
  }

  return (
    <section aria-label="Save and share" className="space-y-2 print:hidden">
      {state.step === "idle" || state.step === "failed" || state.step === "signed-out" ? (
        <button
          type="button"
          onClick={() => (signedIn ? save(null) : setState({ step: "checking" }))}
          className={`flex min-h-11 w-full items-center justify-center rounded-lg bg-accent-700 px-4 font-semibold text-white hover:bg-accent-800 ${FOCUS_RING_CLASS_NAME}`}
        >
          Save and share this plan
        </button>
      ) : null}
      {state.step === "checking" && (
        <div className="space-y-2">
          <TurnstileCheck
            siteKey={turnstileSiteKey}
            onToken={save}
            onError={() => setState({ step: "failed", message: "The robot check didn't work. Please try again." })}
            onExpired={() => setState({ step: "failed", message: "The robot check expired. Please try again." })}
          />
          <button
            type="button"
            onClick={() => setState({ step: "idle" })}
            className={`min-h-11 rounded-lg border border-stone-300 px-3 text-sm font-semibold text-stone-800 hover:bg-stone-100 ${FOCUS_RING_CLASS_NAME}`}
          >
            Cancel
          </button>
        </div>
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
