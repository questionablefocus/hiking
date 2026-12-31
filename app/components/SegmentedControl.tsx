import type { ReactNode } from "react";

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: ReactNode;
}

const DEFAULT_OPTION_CLASS_NAME =
  "flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md px-2 text-center text-sm font-semibold text-stone-700 transition-colors hover:bg-stone-100 has-checked:bg-accent-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent-600";

/** One choice from a few, drawn as a row of radio buttons inside a bordered pill. */
export function SegmentedControl<T extends string | number>({
  legend,
  description,
  name,
  options,
  value,
  onChange,
  fieldsetClassName,
  legendClassName = "text-sm font-medium text-stone-800",
  groupClassName = "mt-1 flex rounded-lg border border-stone-300 p-0.5",
  optionClassName = DEFAULT_OPTION_CLASS_NAME,
}: {
  legend: ReactNode;
  description?: ReactNode;
  name: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  fieldsetClassName?: string;
  legendClassName?: string;
  groupClassName?: string;
  optionClassName?: string;
}) {
  return (
    <fieldset className={fieldsetClassName}>
      <legend className={legendClassName}>{legend}</legend>
      {description}
      <div className={groupClassName}>
        {options.map((option) => (
          <label key={String(option.value)} className={optionClassName}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
