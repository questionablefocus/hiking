import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import type { SavePlanRequest } from "~/lib/saved-plan";
import type { TripInputs, TripPlan, WalkingDay } from "~/lib/trip-planner";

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

/** Each night's place as it is now, kept with the plan so it reads the same later (PLAN 1.7). */
function overnightsOf(plan: TripPlan): SavePlanRequest["overnights"] {
  return Object.fromEntries(
    plan.days
      .filter((day): day is WalkingDay => day.kind === "walk" && day.overnight !== null)
      .map((day) => [day.walkingDayNumber, day.overnight!]),
  );
}

type SaveState = { step: "idle" } | { step: "checking" } | { step: "saving" } | { step: "failed"; message: string };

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
 * Saves the plan behind an unguessable link, after a Cloudflare Turnstile check that someone isn't a robot, then
 * opens the saved plan's page.
 */
export function SavePlan({
  routeId,
  inputs,
  plan,
  turnstileSiteKey,
}: {
  routeId: string;
  inputs: TripInputs;
  plan: TripPlan;
  turnstileSiteKey: string;
}) {
  const navigate = useNavigate();
  const [state, setState] = useState<SaveState>({ step: "idle" });

  async function save(turnstileToken: string) {
    setState({ step: "saving" });
    const request: SavePlanRequest = { turnstileToken, routeId, inputs, overnights: overnightsOf(plan) };
    const response = await fetch("/api/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    }).catch(() => null);
    if (!response?.ok) {
      const body = (await response?.json().catch(() => null)) as { error?: string } | null;
      setState({ step: "failed", message: body?.error ?? "Couldn't save the plan. Please try again." });
      return;
    }
    const { id } = (await response.json()) as { id: string };
    navigate(`/plans/${id}`);
  }

  return (
    <section aria-label="Save and share" className="space-y-2">
      {state.step === "idle" || state.step === "failed" ? (
        <button
          type="button"
          onClick={() => setState({ step: "checking" })}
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
        {state.step === "failed" && state.message}
      </output>
      <p className="text-xs text-stone-600">
        Anyone with the link can see the plan. There are no accounts, so a saved plan can't be changed: editing it saves
        a new copy.
      </p>
    </section>
  );
}
