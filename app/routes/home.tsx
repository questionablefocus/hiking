import { AppHeader } from "~/components/AppHeader";
import { DataSourcesFooter } from "~/components/DataSourcesFooter";
import { HikingMap } from "~/components/HikingMap";
import { RoutePanel } from "~/components/RoutePanel";
import { RouteSearchPlaceholder } from "~/components/RouteSearchPlaceholder";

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
      <div className="relative flex min-h-0 flex-1">
        <RoutePanel>
          <RouteSearchPlaceholder />
          <DataSourcesFooter />
        </RoutePanel>
        <main className="relative min-w-0 flex-1">
          <HikingMap />
        </main>
      </div>
    </div>
  );
}
