import { FOCUS_RING_CLASS_NAME } from "~/components/button-styles";
import type { TripGpxForm } from "~/lib/trip-gpx";

const GPX_FORMS: { form: TripGpxForm; label: string; fileSuffix: string }[] = [
  { form: "one-track", label: "GPX: one track, nights as waypoints", fileSuffix: "trip" },
  { form: "track-per-day", label: "GPX: a track for each day", fileSuffix: "trip-by-day" },
];

const BLOB_REVOKE_DELAY_MS = 30_000;

/** Saves text as a file, the way a link with `download` would. */
function downloadFile(contents: string, fileName: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), BLOB_REVOKE_DELAY_MS);
}

const buttonClassName = `flex min-h-11 w-full items-center justify-center rounded-lg border border-stone-300 px-3 text-sm font-semibold text-stone-800 hover:bg-stone-100 ${FOCUS_RING_CLASS_NAME}`;

/** The plan as GPX (made in the browser, so unsaved plans can be downloaded too) or printed. */
export function TripExports({ slug, gpxFor }: { slug: string; gpxFor: (form: TripGpxForm) => string }) {
  return (
    <section aria-label="Take it with you" className="space-y-2 print:hidden">
      <h3 className="font-semibold text-stone-900">Take it with you</h3>
      {GPX_FORMS.map(({ form, label, fileSuffix }) => (
        <button
          key={form}
          type="button"
          onClick={() => downloadFile(gpxFor(form), `${slug}-${fileSuffix}.gpx`, "application/gpx+xml")}
          className={buttonClassName}
        >
          {label}
        </button>
      ))}
      <button type="button" onClick={() => window.print()} className={buttonClassName}>
        Print the itinerary
      </button>
    </section>
  );
}
