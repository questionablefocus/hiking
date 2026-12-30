import { TextLink } from "./TextLink";

/**
 * The data credits on pages without a map, in one line: OpenStreetMap's required credit, the elevation source, and
 * the page with every source's full notice. Map pages carry the same credits in the map's attribution instead.
 */
export function DataSourcesFooter() {
  return (
    <footer aria-label="Data credits" className="border-t border-stone-200 p-4 text-xs text-stone-600">
      <TextLink href="https://www.openstreetmap.org/copyright">© OpenStreetMap</TextLink> · Elevation: Copernicus ·{" "}
      <TextLink href="/data">Sources and licences</TextLink>
    </footer>
  );
}
