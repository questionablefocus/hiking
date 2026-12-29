import { useState } from "react";

const inputClassName =
  "min-h-11 w-full rounded-lg border border-stone-400 bg-white px-3 text-base text-stone-900 focus:border-accent-700 focus:outline-2 focus:outline-accent-600";

/**
 * A number someone types, showing the plan's value while they aren't typing. The plan changes on Enter or leaving
 * the field, not on each keystroke: typing "10" would otherwise re-split the trip into 1 day on the way. A number
 * outside `min` to `max` is ignored, and the field shows the plan's value again.
 */
export function NumberField({
  label,
  value,
  min,
  max,
  step,
  onCommit,
  className = "block",
}: {
  label: string;
  value: number;
  min: number;
  max?: number;
  step: number;
  onCommit: (value: number) => void;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const parsed = (text: string) => {
    const number = Number(text);
    return text.trim() !== "" && Number.isFinite(number) && number >= min && (max === undefined || number <= max)
      ? number
      : null;
  };
  const commitDraft = () => {
    const number = draft === null ? null : parsed(draft);
    if (number !== null) onCommit(number);
    setDraft(null);
  };
  return (
    <label className={className}>
      <span className="text-sm font-medium text-stone-800">{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={draft ?? String(value)}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") commitDraft();
        }}
        onBlur={commitDraft}
        className={inputClassName}
      />
    </label>
  );
}
