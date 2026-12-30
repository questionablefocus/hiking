import { exports } from "cloudflare:workers";

import { signedInHeaders } from "./access-tokens";

/** Requests to the admin as the signed-in admin, through Cloudflare Access (the tests' stand-in team). */

const SITE = "https://hiking.test";

export async function adminPage(path: string) {
  const response = await exports.default.fetch(`${SITE}${path}`, { headers: await signedInHeaders() });
  return { response, html: await response.text() };
}

/** Submits an admin form from the admin's own pages, as a browser would without JavaScript. Redirects aren't followed. */
export async function submitAdminForm(path: string, fields: Record<string, string>) {
  const response = await exports.default.fetch(`${SITE}${path}`, {
    method: "POST",
    redirect: "manual",
    headers: { ...(await signedInHeaders()), Origin: SITE },
    body: new URLSearchParams(fields),
  });
  return { response, html: await response.text(), location: response.headers.get("location") };
}
