import { INPUT_CLASS_NAME } from "~/components/form-styles";

/** Admin form controls: plain HTML forms that post to the page's action, so they work before any JavaScript loads. */

export const PRIMARY_BUTTON_CLASS_NAME =
  "inline-flex min-h-11 items-center justify-center rounded-lg bg-accent-700 px-4 font-semibold text-white hover:bg-accent-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600";

export const SECONDARY_BUTTON_CLASS_NAME =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-stone-300 px-3 text-sm font-semibold text-stone-800 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600 disabled:opacity-40";

export const DANGER_BUTTON_CLASS_NAME =
  "inline-flex min-h-11 items-center justify-center rounded-lg bg-red-700 px-4 font-semibold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600";

function FieldError({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return (
    <p id={id} className="text-sm font-medium text-red-700">
      {error}
    </p>
  );
}

interface TextFieldProps {
  name: string;
  label: string;
  defaultValue?: string;
  error?: string;
  hint?: string;
  maxLength: number;
  required?: boolean;
  multiline?: boolean;
}

/** A labelled text input or textarea, with its hint and its error, if any, tied to it for screen readers. */
export function TextField({ name, label, defaultValue, error, hint, maxLength, required, multiline }: TextFieldProps) {
  const errorId = `${name}-error`;
  const hintId = `${name}-hint`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined;
  const shared = {
    id: name,
    name,
    defaultValue,
    maxLength,
    required,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
  };
  return (
    <div className="space-y-1">
      <label htmlFor={name} className="block font-semibold text-stone-900">
        {label}
      </label>
      {hint && (
        <p id={hintId} className="text-sm text-stone-600">
          {hint}
        </p>
      )}
      {multiline ? (
        <textarea {...shared} rows={10} className={`${INPUT_CLASS_NAME} py-2`} />
      ) : (
        <input {...shared} type="text" className={INPUT_CLASS_NAME} />
      )}
      <FieldError id={errorId} error={error} />
    </div>
  );
}

/** A form-wide message, such as why a change couldn't be made. */
export function FormError({ error }: { error?: string }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-md bg-red-50 p-3 text-sm font-medium text-red-800">
      {error}
    </p>
  );
}
