import { AppHeader } from "~/components/AppHeader";

import type { Route } from "./+types/home";

export function meta(): Route.MetaDescriptors {
  return [
    { title: "Hiking: find and plan hikes" },
    {
      name: "description",
      content: "Find official, named hiking routes and plan multi-day trips, with places to stay along the way.",
    },
  ];
}

export default function Home() {
  return (
    <div className="flex h-dvh flex-col">
      <AppHeader />
      <main className="flex-1 p-4">
        <p className="text-stone-700">Map and route search coming soon.</p>
      </main>
    </div>
  );
}
