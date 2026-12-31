import { data, useLoaderData } from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { DataSourcesFooter } from "~/components/DataSourcesFooter";
import { TextLink } from "~/components/TextLink";
import type { Basemap } from "~/lib/basemap";
import { publishedProtomapsBuildDate } from "~/lib/basemap.server";
import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import { formatDate } from "~/lib/format";
import { describeImportRun, type ImportRun } from "~/lib/import-runs";
import { currentImportRuns } from "~/lib/import-runs.server";
import { useBasemap } from "~/lib/use-basemap";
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

export async function loader() {
  const [routesImports, placesImports, protomapsBuildDate] = await Promise.all([
    currentImportRuns("routes"),
    currentImportRuns("places"),
    publishedProtomapsBuildDate(),
  ]);
  return data(
    { routesImports, placesImports, protomapsBuildDate },
    { headers: { "Cache-Control": ROUTE_DATA_CACHE_CONTROL } },
  );
}

export function headers({ loaderHeaders }: Route.HeadersArgs): Headers {
  return loaderHeaders;
}

/** One line per source the dataset is imported from (the routes come from the UK's extract and the ones abroad). */
function ImportFreshness({ dataset, runs }: { dataset: string; runs: ImportRun[] }) {
  if (runs.length === 0) return <li>{`${dataset}: not imported yet.`}</li>;
  return runs.map((run) => <li key={run.source}>{`${dataset} ${describeImportRun(run)}.`}</li>);
}

function LicenceSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-lg font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** The credit for whichever basemap the map is showing. */
function BasemapCredit({ basemap, protomapsBuildDate }: { basemap: Basemap; protomapsBuildDate: string | null }) {
  if (basemap === "openfreemap")
    return (
      <p>
        <TextLink href="https://openfreemap.org/">OpenFreeMap</TextLink> ©{" "}
        <TextLink href="https://openmaptiles.org/">OpenMapTiles</TextLink> Data from{" "}
        <TextLink href="https://www.openstreetmap.org/copyright">OpenStreetMap</TextLink>.
      </p>
    );
  const build = protomapsBuildDate ? ` (the daily build of ${formatDate(protomapsBuildDate)})` : "";
  return (
    <>
      <p>
        <TextLink href="https://protomaps.com">Protomaps</TextLink> ©{" "}
        <TextLink href="https://www.openstreetmap.org/copyright">OpenStreetMap</TextLink>. Map tiles from the Protomaps
        basemap{build}, available under the{" "}
        <TextLink href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</TextLink>, served by Hiking. Map design by
        Protomaps (CC0).
      </p>
      <p>
        Labels use Noto Sans, under the <TextLink href="https://openfontlicense.org/">SIL Open Font License</TextLink>.
        Map icons are derived from{" "}
        <TextLink href="https://github.com/tangrams/icons">MIT-licensed Tangram icons</TextLink>.
      </p>
    </>
  );
}

export default function DataSourcesAndLicences() {
  const { routesImports, placesImports, protomapsBuildDate } = useLoaderData<typeof loader>();
  const basemap = useBasemap();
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
          <ul aria-label="Data freshness" className="list-disc space-y-1 pl-5">
            <ImportFreshness dataset="Routes" runs={routesImports} />
            <ImportFreshness dataset="Places to stay and other points of interest" runs={placesImports} />
          </ul>
          <p>
            A copy of the derived data is available on request: email{" "}
            <TextLink href={`mailto:${DATA_REQUEST_EMAIL}`}>{DATA_REQUEST_EMAIL}</TextLink>.
          </p>
        </LicenceSection>

        <LicenceSection title="Basemap">
          <BasemapCredit basemap={basemap} protomapsBuildDate={protomapsBuildDate} />
        </LicenceSection>

        <LicenceSection title="Elevation">
          <p>
            Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018
            provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of
            the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus
            WorldDEM-30.
          </p>
          <p>
            The elevation profiles, ascent and descent figures on this site, and the walking times, are worked out from
            it. Climb counts rises and falls of 3 m or more.
          </p>
        </LicenceSection>
      </main>
      <DataSourcesFooter />
    </div>
  );
}
