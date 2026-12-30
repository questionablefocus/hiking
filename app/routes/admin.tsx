import { useLoaderData } from "react-router";

import { AdminPage } from "~/components/admin/AdminPage";
import { TextLink } from "~/components/TextLink";
import { requireAdmin } from "~/lib/admin.server";

import type { Route } from "./+types/admin";

export function meta(): Route.MetaDescriptors {
  return [{ title: "Admin · Hiking" }, { name: "robots", content: "noindex, nofollow" }];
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
        <li>
          <TextLink href="/admin/books">Route books</TextLink>: write, order and publish books of routes.
        </li>
      </ul>
    </section>
  );
}

export default function AdminHome() {
  const { email } = useLoaderData<typeof loader>();
  return (
    <AdminPage>
      <p>{`Signed in as ${email}`}</p>
      <AdminTools />
    </AdminPage>
  );
}
