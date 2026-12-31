/** Shared focus ring for interactive buttons and links. */
export const FOCUS_RING_CLASS_NAME =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600";

/**
 * The site's button looks, for buttons and for links that look like buttons: the main thing to do, other things,
 * things that can't be undone, and small actions that read as links. Each is at least 44 px tall, shows the keyboard's
 * focus, and fades when disabled. They size to their text: a caller adds `flex-1` or `w-full` to fill a row or a panel.
 */
const BUTTON_CLASS_NAME = `flex min-h-11 items-center justify-center rounded-lg font-semibold ${FOCUS_RING_CLASS_NAME} disabled:opacity-60`;

export const PRIMARY_BUTTON_CLASS_NAME = `${BUTTON_CLASS_NAME} bg-accent-700 px-3 text-white hover:bg-accent-800`;
export const SECONDARY_BUTTON_CLASS_NAME = `${BUTTON_CLASS_NAME} border border-stone-300 px-3 text-stone-800 hover:bg-stone-100`;
export const DANGER_BUTTON_CLASS_NAME = `${BUTTON_CLASS_NAME} border border-red-700 px-3 text-red-700 hover:bg-red-50`;
export const LINK_BUTTON_CLASS_NAME = `${BUTTON_CLASS_NAME} text-accent-700 underline underline-offset-2 hover:text-accent-800`;
export const DANGER_LINK_BUTTON_CLASS_NAME = `${BUTTON_CLASS_NAME} text-red-700 underline underline-offset-2 hover:text-red-800`;
