import { env } from "cloudflare:workers";

/**
 * Telling a shared plan's room (PLAN A10d) about changes made from the plan's page: someone taken off the plan (or
 * leaving it) is disconnected, and a deleted plan's room closes. Best effort: if the room can't be reached, the change
 * still stands, and the room finds it the next time it saves.
 */
async function tellRoom(
  planId: string,
  tell: (room: DurableObjectStub<import("../../workers/plan-room").PlanRoom>) => Promise<void>,
) {
  try {
    await tell(env.PLAN_ROOMS.getByName(planId));
  } catch (error) {
    console.warn("Couldn't tell a plan's room", error);
  }
}

export function disconnectFromPlanRoom(planId: string, accountId: string): Promise<void> {
  return tellRoom(planId, (room) => room.removePerson(accountId));
}

export function closePlanRoom(planId: string): Promise<void> {
  return tellRoom(planId, (room) => room.closeRoom());
}
