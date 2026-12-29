import { isWebLink } from "~/lib/web-links";

/** A place's own website, or its OpenStreetMap page if it has none. */
export function PlaceLink({ website, osmUrl }: { website: string | null; osmUrl: string }) {
  const hasWebsite = isWebLink(website);
  return (
    <a
      href={hasWebsite ? website : osmUrl}
      target="_blank"
      rel="noreferrer"
      className="text-sm font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800"
    >
      {hasWebsite ? "Website" : "View on OpenStreetMap"}
    </a>
  );
}
