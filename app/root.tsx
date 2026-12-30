import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";

import { DataSourcesFooter } from "~/components/DataSourcesFooter";
import { requestedBasemap } from "~/lib/basemap.server";

import type { Route } from "./+types/root";

import "./app.css";

export function loader({ request }: Route.LoaderArgs) {
  return { basemap: requestedBasemap(request) };
}

/** Never reloaded on navigation, so a `?basemap=` choice lasts the whole visit, not just its first page. */
export function shouldRevalidate() {
  return false;
}

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <head>
        <meta charSet="utf-8" />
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
  return <Outlet />;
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
      <main className="container mx-auto flex-1 p-4 pt-16">
        <h1 className="text-2xl font-semibold">{message}</h1>
        <p className="mt-2">{details}</p>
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
