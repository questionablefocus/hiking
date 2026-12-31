import { SignInError, type SignInProblem } from "@questionablefocus/auth-client/errors";
import { useLoaderData } from "react-router";

import { TextLink } from "~/components/TextLink";
import { TextPage } from "~/components/TextPage";
import { requireAuthClient } from "~/lib/auth.server";

import type { Route } from "./+types/auth.callback";

export function meta(): Route.MetaDescriptors {
  return [{ title: "Sign-in didn't finish · Hiking" }, { name: "robots", content: "noindex, nofollow" }];
}

/**
 * Finishes a sign-in and goes back to the page it started from, or says why it couldn't. Other errors (the auth
 * service unreachable) reach the error boundary.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuthClient();
  try {
    return (await auth.handleCallback(request)).response;
  } catch (error) {
    if (error instanceof SignInError) return { problem: error.problem };
    throw error;
  }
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
    <TextPage>
      <h2 className="text-2xl font-bold text-stone-900">That sign-in didn&apos;t finish</h2>
      <p>{WHY_IT_DIDNT_FINISH[problem]}</p>
      <p>
        <TextLink href="/auth/sign-in" reloadDocument>
          Try again
        </TextLink>
        {" or "}
        <TextLink href="/">go back to the map</TextLink>.
      </p>
    </TextPage>
  );
}
