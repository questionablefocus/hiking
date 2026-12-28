/** Website values come from OSM tags, which are free text, so only http and https addresses are linked. */
export function isWebLink(url: string | null): url is string {
  return url !== null && /^https?:\/\//i.test(url);
}
