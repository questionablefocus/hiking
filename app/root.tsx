import { addSessionCookies } from "@questionablefocus/auth-client/cookies";
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLoaderData,
  useRouteLoaderData,
} from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { DataSourcesFooter } from "~/components/DataSourcesFooter";
import {
  HiddenRouteSectionsHead,
  hiddenRouteSectionsAttribute,
  HiddenRouteSectionsKeptUpToDate,
} from "~/components/HiddenRouteSections";
import { TextLink } from "~/components/TextLink";
import { accountOf } from "~/lib/account";
import { settingsFor } from "~/lib/account-preferences.server";
import { authClient } from "~/lib/auth.server";
import { requestedBasemap } from "~/lib/basemap.server";
import { sessionContext } from "~/lib/session-context";
import { SettingsProvider } from "~/lib/use-settings";

import type { Route } from "./+types/root";

import "./app.css";

/**
 * Reading the API: the same for everyone, so it needs no session. Skipping the check keeps the frequent, often
 * cancelled data requests from refreshing the session, whose new cookie could be lost with them.
 */
function isApiRead(request: Request): boolean {
  return (request.method === "GET" || request.method === "HEAD") && new URL(request.url).pathname.startsWith("/api/");
}

/**
 * Reads who's signed in, for loaders and actions, and gives the response the session cookies the check refreshed or
 * cleared (they must reach the browser, or the person is signed out at the next check). What browsers and the edge
 * cache may keep of a signed-in person's pages is the page cache's business (workers/page-cache.ts).
 */
export const middleware: Route.MiddlewareFunction[] = [
  async ({ request, context }, next) => {
    const auth = isApiRead(request) ? null : await authClient();
    const check = await auth?.getSession(request);
    context.set(sessionContext, check?.session ?? null);
    const response = await next();
    return check ? addSessionCookies(response, check.headers) : response;
  },
];

export async function loader({ request, context }: Route.LoaderArgs) {
  const session = context.get(sessionContext);
  // A signed-in person's settings: one row read. Signed-in pages skip the page cache, so the server can render them;
  // signed out, nothing is read and every visitor gets the same page.
  const [client, settings] = await Promise.all([authClient(), session ? settingsFor(session.accountId) : null]);
  return {
    basemap: requestedBasemap(request),
    account: accountOf(session, client !== null),
    settings,
  };
}

/** Never reloaded on navigation, so a `?basemap=` choice lasts the whole visit, not just its first page. */
export function shouldRevalidate() {
  return false;
}

export function Layout({ children }: { children: React.ReactNode }) {
  // Error pages render without the root loader's data.
  const settings = useRouteLoaderData<typeof loader>("root")?.settings;
  return (
    // The head script may set the hidden sections before hydration: that's expected, not a mismatch.
    <html lang="en-GB" suppressHydrationWarning {...hiddenRouteSectionsAttribute(settings)}>
      <head>
        <meta charSet="utf-8" />
        <HiddenRouteSectionsHead />
        {/* On Android the on-screen keyboard shrinks the page, and so the screen-high map page and its sheet, instead of
            covering it, so the field being typed in stays in view above the keyboard. */}
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content"
        />
        <meta name="theme-color" content="#1c4428" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  const { settings } = useLoaderData<typeof loader>();
  return (
    <SettingsProvider fromServer={settings}>
      <HiddenRouteSectionsKeptUpToDate />
      <Outlet />
    </SettingsProvider>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let message = "Something went wrong";
  let details = "An unexpected error occurred.";
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    message = error.status === 404 ? "Page not found" : "Error";
    details = error.status === 404 ? "The page you asked for doesn't exist." : error.statusText || details;
  } else if (import.meta.env.DEV && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main className="container mx-auto flex-1 space-y-3 p-4 pt-12">
        <h2 className="text-2xl font-semibold">{message}</h2>
        <p>{details}</p>
        <p>
          <TextLink href="/">Back to the map</TextLink>
        </p>
        {stack && (
          <pre className="mt-4 w-full overflow-x-auto p-4">
            <code>{stack}</code>
          </pre>
        )}
      </main>
      <DataSourcesFooter />
    </div>
  );
}
