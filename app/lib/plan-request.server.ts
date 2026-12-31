import { InvalidPlan, MOST_PLAN_REQUEST_BYTES, ROUTE_LENGTH_SLACK_KM } from "./saved-plan";

/** An API answer saying what went wrong, for the planner and the editor to show. */
export function planError(status: number, message: string, headers?: HeadersInit): Response {
  return Response.json({ error: message }, { status, headers });
}

/** Reads a request body as UTF-8 up to `maxBytes`, aborting immediately if the stream exceeds the cap. */
async function readBoundedUtf8Body(request: Request, maxBytes: number): Promise<string | null> {
  const declared = request.headers.get("Content-Length");
  if (declared !== null) {
    const declaredBytes = Number(declared);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) return null;
  }
  const { body } = request;
  if (!body) return "";
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let totalBytes = 0;
  let text = "";
  let exceeded = false;
  try {
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop -- reading stream chunks sequentially to enforce byte cap
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        exceeded = true;
        break;
      }
      text += decoder.decode(value, { stream: true });
    }
    if (exceeded) {
      await reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}

/**
 * Reads a plan request's body and checks it with `parse`: what it holds, or an answer saying what's wrong with it (too
 * big, not JSON, or not a plan).
 */
export async function readPlanRequest<T>(request: Request, parse: (value: unknown) => T): Promise<T | Response> {
  const body = await readBoundedUtf8Body(request, MOST_PLAN_REQUEST_BYTES);
  if (body === null) return planError(413, "That plan is too big to save");
  try {
    return parse(JSON.parse(body));
  } catch (problem) {
    if (problem instanceof InvalidPlan || problem instanceof SyntaxError) return planError(400, problem.message);
    throw problem;
  }
}

/** Whether a plan's stretch runs past the end of its route, give or take the slack between the route and its profile. */
export function goesBeyondRoute(toKm: number, routeLengthKm: number): boolean {
  return toKm > routeLengthKm + ROUTE_LENGTH_SLACK_KM;
}
