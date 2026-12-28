/** Plain-English names for the OSM tag values in a route's difficulty and surface breakdowns. */

const SAC_SCALE_LABELS: Record<string, string> = {
  hiking: "Easy walking (T1)",
  mountain_hiking: "Mountain walking (T2)",
  demanding_mountain_hiking: "Demanding mountain walking (T3)",
  alpine_hiking: "Alpine walking (T4)",
  demanding_alpine_hiking: "Demanding alpine walking (T5)",
  difficult_alpine_hiking: "Difficult alpine walking (T6)",
};

const NOT_RECORDED = "Not recorded";

function sentenceCase(tagValue: string): string {
  const words = tagValue.replaceAll(/[_:]/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function difficultyLabel(sacScale: string): string {
  if (sacScale === "unknown") return NOT_RECORDED;
  return SAC_SCALE_LABELS[sacScale] ?? sentenceCase(sacScale);
}

export function surfaceLabel(surface: string): string {
  return surface === "unknown" ? NOT_RECORDED : sentenceCase(surface);
}
