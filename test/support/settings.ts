import { type CookieJar, fetchAs, signIn } from "./accounts";
import { SITE } from "./site";

/** Keeps settings for whoever this browser is, as /settings does, from hiking's own page. */
export function keepSettings(jar: CookieJar, settings: unknown, origin = SITE): Promise<Response> {
  return fetchAs(jar, "/api/preferences/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ settings }),
  });
}

/** Someone signed in as `email` who has chosen `settings`: their browser's cookies. */
export async function signedInHaving(email: string, settings: unknown): Promise<CookieJar> {
  const { jar } = await signIn({ email });
  await keepSettings(jar, settings);
  return jar;
}
