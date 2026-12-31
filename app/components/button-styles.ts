/** Shared focus ring for interactive buttons and links. */
export const FOCUS_RING_CLASS_NAME =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600";

/**
 * The site's button looks, for buttons and for links that look like buttons: the main thing to do, other things,
 * things that can't be undone, small actions that read as links, and the header's quiet controls. Each is at least 44 px tall, shows the keyboard's
 * focus, and fades when disabled. They size to their text: a caller adds `flex-1` or `w-full` to fill a row or a panel.
 */
const BUTTON_CLASS_NAME = `flex min-h-11 items-center justify-center rounded-lg font-semibold ${FOCUS_RING_CLASS_NAME} disabled:opacity-60`;

export const PRIMARY_BUTTON_CLASS_NAME = `${BUTTON_CLASS_NAME} bg-accent-700 px-3 text-white hover:bg-accent-800`;
export const SECONDARY_BUTTON_CLASS_NAME = `${BUTTON_CLASS_NAME} border border-stone-300 px-3 text-stone-800 hover:bg-stone-100`;
export const DANGER_BUTTON_CLASS_NAME = `${BUTTON_CLASS_NAME} border border-red-700 px-3 text-red-700 hover:bg-red-50`;
export const LINK_BUTTON_CLASS_NAME = `${BUTTON_CLASS_NAME} text-accent-700 underline underline-offset-2 hover:text-accent-800`;
export const DANGER_LINK_BUTTON_CLASS_NAME = `${BUTTON_CLASS_NAME} text-red-700 underline underline-offset-2 hover:text-red-800`;
/** The header's quiet controls: no border or fill until hovered, so a row of them reads as one set. */
const QUIET_BUTTON_BASE_CLASS_NAME = `${BUTTON_CLASS_NAME} text-sm text-accent-700 hover:bg-stone-100 hover:text-accent-800`;
/** Words, or an icon with words: at least 44 px wide, for when the words are hidden on a phone. */
export const QUIET_BUTTON_CLASS_NAME = `${QUIET_BUTTON_BASE_CLASS_NAME} min-w-11 gap-1.5 px-2`;
/** A square, 44 px each way, for an icon or a picture. */
export const QUIET_ICON_BUTTON_CLASS_NAME = `${QUIET_BUTTON_BASE_CLASS_NAME} size-11`;
