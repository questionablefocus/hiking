/** Website values come from OSM tags, which are free text, so only valid http and https addresses are linked. */
export function isWebLink(url: string | null): url is string {
  if (url === null) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
