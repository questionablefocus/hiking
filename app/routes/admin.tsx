import { useLoaderData } from "react-router";

import { requireAdmin } from "~/lib/admin.server";

import type { Route } from "./+types/admin";

export function meta(): Route.MetaDescriptors {
  return [{ title: "Admin · Hiking" }, { name: "robots", content: "noindex, nofollow" }];
}

export function headers(): HeadersInit {
  return { "Cache-Control": "private, no-store" };
}

export function loader({ context }: Route.LoaderArgs) {
  return { email: requireAdmin(context).email };
}

/** Admin tools, listed on the admin home page as they're built. */
function AdminTools() {
  return (
    <section className="space-y-2">
      <h3 className="text-lg font-semibold">Tools</h3>
      <ul aria-label="Admin tools" className="list-disc space-y-1 pl-5">
        <li className="text-stone-500">Nothing here yet.</li>
      </ul>
    </section>
  );
}

export default function AdminHome() {
  const { email } = useLoaderData<typeof loader>();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-stone-200 bg-white px-4">
        <h1 className="text-xl font-bold tracking-tight text-accent-800">Hiking admin</h1>
        {/* Access's own sign-out page, not one of the app's: a full page load, not a client-side navigation. */}
        <a
          href="/cdn-cgi/access/logout"
          className="font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800"
        >
          Sign out
        </a>
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 p-4 leading-relaxed text-stone-800">
        <p>{`Signed in as ${email}`}</p>
        <AdminTools />
      </main>
    </div>
  );
}
