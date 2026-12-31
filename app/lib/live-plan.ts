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

/**
 * From the room to an editor. The room numbers the edits it takes in (from 1, for as long as it's awake: `run` names
 * that stretch), so an editor knows which of its own are safely saved, and which to send again if the room restarted
 * before saving them.
 */
export type RoomMessage =
  /** On joining (and rejoining): the plan as it is, who else is here, and the room's run and edits so far. */
  | { type: "welcome"; content: PlanContent; people: string[]; run: string; upTo: number }
  /** The room took in this editor's edit, as edit number `seq` of `run`. */
  | { type: "ack"; seq: number; run: string }
  /** Someone else's change. */
  | { type: "edit"; edit: PlanEdit }
  /** Who else is here now, by name. */
  | { type: "people"; people: string[] }
  /** Every edit of `run` up to number `upTo` is saved to the plan's link. */
  | { type: "saved"; updatedAt: string; upTo: number; run: string }
  /** The plan couldn't be saved for a while: edits are kept in the room and the editors, but aren't saved yet. */
  | { type: "save-failed"; message: string }
  /** An edit that wasn't taken, and why. */
  | { type: "refused"; message: string };

/** The WebSocket close codes the room and the Worker end a connection with, so the editor knows whether to come back. */
export const ROOM_CLOSE = {
  /** Taken off the plan, or left it. */
  removed: 4001,
  /** The plan was deleted. */
  deleted: 4002,
  /** Not allowed in: signed out, or not on the plan. */
  notAllowed: 4003,
  /** Sent edits faster than anyone can make them: it may come back after a pause. */
  tooFast: 4008,
} as const;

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
