import { AppHeader } from "~/components/AppHeader";
import { TextLink } from "~/components/TextLink";
import { DATA_REQUEST_EMAIL } from "~/site-config";

import type { Route } from "./+types/data";

export function meta(): Route.MetaDescriptors {
  return [
    { title: "Data sources and licences · Hiking" },
    {
      name: "description",
      content: "Where Hiking's map, route and place data comes from, and the licences it's under.",
    },
  ];
}

function LicenceSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-lg font-semibold">{title}</h3>
      {children}
    </section>
  );
}

export default function DataSourcesAndLicences() {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 p-4 leading-relaxed text-stone-800">
        <p>
          <TextLink href="/">← Back to the map</TextLink>
        </p>
        <h2 className="text-2xl font-bold">Data sources and licences</h2>

        <LicenceSection title="Routes and places">
          <p>
            Route and place data ©{" "}
            <TextLink href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</TextLink>, available
            under the{" "}
            <TextLink href="https://opendatacommons.org/licenses/odbl/1-0/">Open Database License (ODbL) 1.0</TextLink>.
            Hiking&apos;s routes and places database is a Derivative Database of OpenStreetMap, built from{" "}
            <TextLink href="https://download.geofabrik.de/">Geofabrik</TextLink> extracts.
          </p>
          <p>
            A copy of the derived data is available on request: email{" "}
            <TextLink href={`mailto:${DATA_REQUEST_EMAIL}`}>{DATA_REQUEST_EMAIL}</TextLink>.
          </p>
        </LicenceSection>

        <LicenceSection title="Basemap">
          <p>
            <TextLink href="https://openfreemap.org/">OpenFreeMap</TextLink> ©{" "}
            <TextLink href="https://openmaptiles.org/">OpenMapTiles</TextLink> Data from{" "}
            <TextLink href="https://www.openstreetmap.org/copyright">OpenStreetMap</TextLink>.
          </p>
        </LicenceSection>

        <LicenceSection title="Coming soon: elevation">
          <p>
            Elevation profiles and climb figures are on the way. Their source is being confirmed: Copernicus
            WorldDEM-30, or OS Terrain 50 for Great Britain. Its licence notice will appear here when the first figures
            do.
          </p>
        </LicenceSection>
      </main>
    </div>
  );
}
