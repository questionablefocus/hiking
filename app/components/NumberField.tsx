import { useId, useState } from "react";

import { type DistanceUnits, DISTANCE_UNITS } from "~/lib/distance-unit-definitions";
import { distanceInUnits } from "~/lib/format";

import { INPUT_CLASS_NAME } from "./form-styles";

/** Why a typed number wasn't used, or null if it's within the limits. */
function outOfRangeMessage(number: number, min: number, max: number | undefined): string | null {
  if (number < min) return `At least ${min}`;
  if (max !== undefined && number > max) return `At most ${max}`;
  return null;
}

/**
 * A number someone types, showing the plan's value while they aren't typing. The plan changes on Enter or leaving
 * the field, not on each keystroke: typing "10" would otherwise re-split the trip into 1 day on the way. A number
 * outside `min` to `max` isn't used: the field shows the plan's value again, and says what the limit is until the
 * next keystroke or the value changes.
 */
export function NumberField({
  label,
  value,
  min,
  max,
  step,
  onCommit,
  className,
}: {
  label: string;
  value: number;
  min: number;
  max?: number;
  step: number;
  onCommit: (value: number) => void;
  /** Layout for the field as a whole, such as its width. */
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // Kept with the value shown when the number was refused, so it goes once the value changes some other way.
  const [rejection, setRejection] = useState<{ message: string; shownValue: number } | null>(null);
  const rejectionMessage = rejection?.shownValue === value ? rejection.message : null;
  const inputId = useId();
  const rejectionId = useId();
  const commitDraft = () => {
    if (draft === null) return;
    const number = Number(draft);
    if (draft.trim() !== "" && Number.isFinite(number)) {
      const message = outOfRangeMessage(number, min, max);
      if (message === null) onCommit(number);
      setRejection(message === null ? null : { message, shownValue: value });
    }
    setDraft(null);
  };
  return (
    <div className={className}>
      <label htmlFor={inputId} className="block text-sm font-medium text-stone-800">
        {label}
      </label>
      <input
        id={inputId}
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={draft ?? String(value)}
        onChange={(event) => {
          setDraft(event.target.value);
          setRejection(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") commitDraft();
        }}
        onBlur={commitDraft}
        aria-describedby={rejectionMessage ? rejectionId : undefined}
        className={INPUT_CLASS_NAME}
      />
      <output id={rejectionId} className="block text-sm text-red-700 empty:hidden">
        {rejectionMessage}
      </output>
    </div>
  );
}

/**
 * A distance typed in the units chosen (km or mi), to one decimal place, given and committed in metres. Its limits
 * are rounded inwards to that step, so a number the field accepts is always within `minM` to `maxM`.
 */
export function DistanceField({
  label,
  valueM,
  minM,
  maxM,
  units,
  onCommit,
  className,
}: {
  label: string;
  valueM: number;
  minM: number;
  maxM?: number;
  units: DistanceUnits;
  onCommit: (metres: number) => void;
  className?: string;
}) {
  const tenths = (metres: number, round: (value: number) => number) => round(distanceInUnits(metres, units) * 10) / 10;
  const min = tenths(minM, Math.ceil);
  const max = maxM === undefined ? undefined : Math.max(min, tenths(maxM, Math.floor));
  return (
    <NumberField
      label={label}
      value={tenths(valueM, Math.round)}
      min={min}
      max={max}
      step={0.1}
      onCommit={(amount) => onCommit(amount * DISTANCE_UNITS[units].metresPerUnit)}
      className={className}
    />
  );
}
