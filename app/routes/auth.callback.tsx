import type { SignInProblem } from "@questionablefocus/auth-client";
import { useLoaderData } from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { TextLink } from "~/components/TextLink";
import { finishSignIn } from "~/lib/auth.server";

import type { Route } from "./+types/auth.callback";

export function meta(): Route.MetaDescriptors {
  return [{ title: "Sign-in didn't finish · Hiking" }, { name: "robots", content: "noindex, nofollow" }];
}

/** Finishes a sign-in and goes back to the page it started from, or says why it couldn't. */
export function loader({ request }: Route.LoaderArgs) {
  return finishSignIn(request);
}

export function headers(): HeadersInit {
  return { "Cache-Control": "no-store" };
}

const WHY_IT_DIDNT_FINISH: Record<SignInProblem, string> = {
  expired: "It may have taken too long, or started in another browser.",
  mismatched: "It started in another tab or browser.",
  refused: "The Questionable Focus sign-in turned it down.",
};

export default function SignInDidNotFinish() {
  const { problem } = useLoaderData<typeof loader>();
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 p-4 text-stone-800">
        <h2 className="text-2xl font-bold text-stone-900">That sign-in didn&apos;t finish</h2>
        <p>{WHY_IT_DIDNT_FINISH[problem]}</p>
        <p>
          <TextLink href="/auth/sign-in" reloadDocument>
            Try again
          </TextLink>
          {" or "}
          <TextLink href="/">go back to the map</TextLink>.
        </p>
      </main>
    </div>
  );
}
