import { TextLink } from "./TextLink";

/** Short credit line with a link to the full data sources and licences page. */
export function DataSourcesFooter() {
  return (
    <footer className="border-t border-stone-200 p-4 text-xs text-stone-600">
      Map data © <TextLink href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</TextLink> (ODbL) ·{" "}
      <TextLink href="/data">Data sources and licences</TextLink>
    </footer>
  );
}
