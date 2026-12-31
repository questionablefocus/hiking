import { useLayoutEffect } from "react";

import { DEVICE_SETTINGS_KEY } from "~/lib/device-settings";
import { ROUTE_SECTIONS } from "~/lib/route-sections";
import type { ChosenSettings } from "~/lib/settings";
import { useIsHydrated } from "~/lib/use-is-hydrated";
import { useSettings } from "~/lib/use-settings";

/**
 * Route page sections someone has switched off in settings (PLAN A11), hidden by CSS from one attribute on `<html>`,
 * which has three writers, all here:
 * - the server, for a signed-in person whose account has chosen (their pages skip the page cache);
 * - a script in `<head>`, from the device, before the page is drawn, unless the server set it (the account wins);
 * - the page, once hydrated, as settings change during the visit.
 * The root loader never revalidates (root.tsx), so the server's value never changes under the page's.
 */
const ATTRIBUTE = "data-hide-route-sections";

/** The server's part: the attribute on `<html>`, when a signed-in person's account has chosen. */
export function hiddenRouteSectionsAttribute(settings: ChosenSettings | null | undefined) {
  const hidden = settings?.hiddenRouteSections;
  return hidden === undefined ? {} : { [ATTRIBUTE]: hidden.join(" ") };
}

const HIDING_STYLES = ROUTE_SECTIONS.map(
  (section) => `[${ATTRIBUTE}~="${section}"] [data-route-section="${section}"]`,
).join(",\n");

/** Fixed: nothing in it comes from a request or a person. */
const DEVICE_SCRIPT = `(function(){var h=document.documentElement;if(h.hasAttribute(${JSON.stringify(ATTRIBUTE)}))return;try{var s=JSON.parse(localStorage.getItem(${JSON.stringify(DEVICE_SETTINGS_KEY)}));if(s&&Array.isArray(s.hiddenRouteSections))h.setAttribute(${JSON.stringify(ATTRIBUTE)},s.hiddenRouteSections.join(" "))}catch(e){}})()`;

/** For `<head>`: the CSS that hides each switched-off section, and the device's script. */
export function HiddenRouteSectionsHead() {
  return (
    <>
      <style>{`${HIDING_STYLES} { display: none; }`}</style>
      {/* oxlint-disable-next-line react/no-danger -- a fixed script, with nothing from anyone in it */}
      <script dangerouslySetInnerHTML={{ __html: DEVICE_SCRIPT }} />
    </>
  );
}

/**
 * The page's part: keeps the attribute up to date once hydrated, before each paint. Not while hydrating, when the
 * settings in use are still the server's and the head script's value would be lost.
 */
export function HiddenRouteSectionsKeptUpToDate() {
  const [{ hiddenRouteSections }] = useSettings();
  const isHydrated = useIsHydrated();
  useLayoutEffect(() => {
    if (isHydrated) document.documentElement.setAttribute(ATTRIBUTE, hiddenRouteSections.join(" "));
  }, [isHydrated, hiddenRouteSections]);
  return null;
}
