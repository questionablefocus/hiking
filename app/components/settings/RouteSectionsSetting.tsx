import { ROUTE_SECTION_LABELS, ROUTE_SECTIONS, type RouteSection } from "~/lib/route-sections";
import { useSettings } from "~/lib/use-settings";

/** A switch for each section of the route page someone can hide: on, it shows. */
export function RouteSectionsSetting() {
  const [{ hiddenRouteSections }, changeSettings] = useSettings();

  function setShown(section: RouteSection, isShown: boolean) {
    const isHidden = (each: RouteSection) => (each === section ? !isShown : hiddenRouteSections.includes(each));
    changeSettings({ hiddenRouteSections: ROUTE_SECTIONS.filter(isHidden) });
  }

  return (
    <section aria-labelledby="route-sections-setting" className="space-y-2">
      <h3 id="route-sections-setting" className="text-lg font-semibold text-stone-900">
        Route pages show
      </h3>
      <p className="text-sm text-stone-700">
        Switch off what you don&apos;t need. A route&apos;s name, its key facts and &quot;Plan a trip&quot; always show.
      </p>
      <ul className="divide-y divide-stone-200 border-y border-stone-200">
        {ROUTE_SECTIONS.map((section) => (
          <li key={section}>
            <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 text-sm font-medium text-stone-800">
              {ROUTE_SECTION_LABELS[section]}
              <input
                type="checkbox"
                // A native checkbox carries its checked state; aria-checked would only repeat it.
                // oxlint-disable-next-line jsx-a11y/role-has-required-aria-props
                role="switch"
                checked={!hiddenRouteSections.includes(section)}
                onChange={(event) => setShown(section, event.target.checked)}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="relative h-7 w-12 shrink-0 rounded-full bg-stone-300 transition-colors peer-checked:bg-accent-700 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-600 after:absolute after:top-1 after:left-1 after:size-5 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-5"
              />
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
