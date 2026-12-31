import type { PlanContent } from "./saved-plan";
import type { StarredPlace, TripInputs } from "./trip-plan";

/**
 * Live co-editing (PLAN A10d): the messages between an editor in the browser and its plan's room (a Durable Object,
 * `workers/plan-room.ts`), over a WebSocket at `/plans/:id/live`. Safe to import in the browser.
 *
 * How edits merge: field by field, the last one the room receives wins. The trip (`inputs`: the stretch and its days)
 * is one field, because its days depend on each other and on the stretch; merged piecemeal, two people's edits could
 * make a trip that breaks the planner's rules. Each starred place is a field of its own, so two people starring
 * different places at once both keep theirs. Edits reach everyone within a moment, so the losing edit is replaced on
 * its author's screen almost as soon as it's made.
 */

/** One change to a plan, by whoever made it. */
export type PlanEdit =
  | { type: "inputs"; inputs: TripInputs }
  | { type: "star"; place: StarredPlace }
  | { type: "unstar"; placeId: string };

/** From the editor to its room. */
export type EditorMessage =
  | PlanEdit
  /** Saves the plan to its link now, rather than a moment after the last edit: the editor is about to close. */
  | { type: "save-now" };

/** From the room to an editor. */
export type RoomMessage =
  /** On joining (and rejoining): the plan as it is, and who else is here. */
  | { type: "welcome"; content: PlanContent; people: string[] }
  /** Someone else's change. */
  | { type: "edit"; edit: PlanEdit; by: string }
  /** Who else is here now, by name. */
  | { type: "people"; people: string[] }
  /** Everything so far is saved to the plan's link. */
  | { type: "saved"; updatedAt: string }
  /** An edit that wasn't taken, and why. */
  | { type: "refused"; message: string };

/** The WebSocket close codes the room ends a connection with, so the editor stops reconnecting. */
export const ROOM_CLOSE = { removed: 4001, deleted: 4002 } as const;

/** Applies an edit to a plan's content, as the room and every editor do. */
export function withEdit(content: PlanContent, edit: PlanEdit): PlanContent {
  switch (edit.type) {
    case "inputs":
      return { ...content, inputs: edit.inputs };
    case "star":
      return content.starred.some((place) => place.id === edit.place.id)
        ? content
        : { ...content, starred: [...content.starred, edit.place] };
    case "unstar":
      return { ...content, starred: content.starred.filter((place) => place.id !== edit.placeId) };
  }
}

/** The edits that turn `before` into `after`: a new trip, and each place starred or unstarred. */
export function editsBetween(before: PlanContent, after: PlanContent): PlanEdit[] {
  const edits: PlanEdit[] = before.inputs === after.inputs ? [] : [{ type: "inputs", inputs: after.inputs }];
  const beforeIds = new Set(before.starred.map((place) => place.id));
  const afterIds = new Set(after.starred.map((place) => place.id));
  for (const place of after.starred) if (!beforeIds.has(place.id)) edits.push({ type: "star", place });
  for (const place of before.starred) if (!afterIds.has(place.id)) edits.push({ type: "unstar", placeId: place.id });
  return edits;
}
