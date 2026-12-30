import { Link } from "react-router";

import { DataSourcesFooter } from "../DataSourcesFooter";

/** The admin's header: a way back to the admin home, and a way to sign out (Access's own page). */
export function AdminHeader() {
  return (
    <header className="z-20 flex h-14 shrink-0 items-center justify-between border-b border-stone-200 bg-white px-4">
      <h1 className="text-xl font-bold tracking-tight text-accent-800">
        <Link to="/admin">Hiking admin</Link>
      </h1>
      {/* Access's own sign-out page, not one of the app's: a full page load, not a client-side navigation. */}
      <a
        href="/cdn-cgi/access/logout"
        className="font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800"
      >
        Sign out
      </a>
    </header>
  );
}

/** The frame of every admin page but the map pages (a book's preview): the admin's header above the page. */
export function AdminPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <AdminHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 p-4 leading-relaxed text-stone-800">{children}</main>
      <DataSourcesFooter />
    </div>
  );
}
