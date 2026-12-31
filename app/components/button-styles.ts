/** Shared focus ring for interactive buttons and links. */
export const FOCUS_RING_CLASS_NAME =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600";

/** Button looks shared by plan pages: the main thing to do, other things, and things that can't be undone. */
export const PRIMARY_BUTTON_CLASS_NAME = `flex min-h-11 flex-1 items-center justify-center rounded-lg bg-accent-700 px-3 font-semibold text-white hover:bg-accent-800 ${FOCUS_RING_CLASS_NAME}`;
export const SECONDARY_BUTTON_CLASS_NAME = `flex min-h-11 flex-1 items-center justify-center rounded-lg border border-stone-300 px-3 font-semibold text-stone-800 hover:bg-stone-100 ${FOCUS_RING_CLASS_NAME}`;
export const DANGER_BUTTON_CLASS_NAME = `flex min-h-11 items-center justify-center rounded-lg border border-red-700 px-3 font-semibold text-red-700 hover:bg-red-50 ${FOCUS_RING_CLASS_NAME}`;
