import { Link } from "react-router";

/** The frame of every admin page: who's signed in can sign out (Access's own page), and a way back to the admin home. */
export function AdminPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-stone-200 bg-white px-4">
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
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 p-4 leading-relaxed text-stone-800">{children}</main>
    </div>
  );
}
