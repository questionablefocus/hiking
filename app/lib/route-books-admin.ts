/** Route books in the admin: what it shows, and reading and checking what's typed. Safe to import in the browser. */

import { data } from "react-router";

export const BOOK_STATUSES = ["draft", "published"] as const;
export type BookStatus = (typeof BOOK_STATUSES)[number];

export const ROUTE_BOOK_LIMITS = {
  slugLength: 80,
  titleLength: 120,
  areaLength: 80,
  introLength: 5000,
  noteLength: 280,
  routesPerBook: 100,
} as const;

/** Lower-case words of letters and digits joined by single hyphens, e.g. `englands-national-trails`. */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface RouteBookFields {
  slug: string;
  title: string;
  area: string;
  intro: string;
  status: BookStatus;
}

/** Why a book's route can't be shown: it has left the routes import, or is now a stage or variant. */
export type BookRouteProblem = "gone" | "not-main-route";

export interface AdminBookListing {
  id: number;
  slug: string;
  title: string;
  area: string;
  status: BookStatus;
  routeCount: number;
  /** Routes that can't be shown on the public page (BookRouteProblem). */
  problemRouteCount: number;
}

export interface AdminBookEntry {
  routeId: string;
  note: string | null;
  /** The route it is now (following route_aliases), if it's still in the import. */
  route: { slug: string; name: string; distanceM: number } | null;
  problem: BookRouteProblem | null;
}

export interface AdminBook extends RouteBookFields {
  id: number;
  publishedAt: string | null;
  updatedAt: string;
  entries: AdminBookEntry[];
}

export type MoveDirection = "up" | "down";

export type RouteBookFieldErrors = Partial<Record<keyof RouteBookFields, string>>;

/** A slug made from a title: "England's National Trails" → "englands-national-trails". */
export function slugFromTitle(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, ROUTE_BOOK_LIMITS.slugLength)
    .replace(/-+$/, "");
}

function textField(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
}

function lengthError(label: string, value: string, maxLength: number): string | undefined {
  return value.length > maxLength ? `${label} can be at most ${maxLength} characters.` : undefined;
}

function slugError(slug: string): string | undefined {
  if (slug === "") return "Give the book a slug, or a title to make one from.";
  if (!SLUG.test(slug)) return "Use lower-case letters, digits and single hyphens, e.g. englands-national-trails.";
  return lengthError("The slug", slug, ROUTE_BOOK_LIMITS.slugLength);
}

/** The book's fields from the form, tidied (an empty slug is made from the title), and what's wrong with them. */
export function readRouteBookFields(form: FormData): { fields: RouteBookFields; errors: RouteBookFieldErrors } {
  const title = textField(form, "title");
  const status = textField(form, "status");
  const fields: RouteBookFields = {
    slug: textField(form, "slug").toLowerCase() || slugFromTitle(title),
    title,
    area: textField(form, "area"),
    intro: textField(form, "intro"),
    status: status === "published" ? "published" : "draft",
  };
  const errors: RouteBookFieldErrors = {
    slug: slugError(fields.slug),
    title:
      fields.title === "" ? "Give the book a title." : lengthError("The title", title, ROUTE_BOOK_LIMITS.titleLength),
    area: lengthError("The area", fields.area, ROUTE_BOOK_LIMITS.areaLength),
    intro: lengthError("The intro", fields.intro, ROUTE_BOOK_LIMITS.introLength),
    status:
      status === "" || (BOOK_STATUSES as readonly string[]).includes(status) ? undefined : "Choose draft or published.",
  };
  return { fields, errors: withoutEmptyErrors(errors) };
}

function withoutEmptyErrors(errors: RouteBookFieldErrors): RouteBookFieldErrors {
  return Object.fromEntries(Object.entries(errors).filter(([, error]) => error !== undefined));
}

/** The form shown again with what's wrong: what was typed, and the errors by field. */
export function invalidBookForm(fields: RouteBookFields, errors: RouteBookFieldErrors) {
  return data({ errors, fields }, { status: 400 });
}

export function hasErrors(errors: RouteBookFieldErrors): boolean {
  return Object.keys(errors).length > 0;
}

/** A route's note from the form, tidied, or an error if it's too long. */
export function readRouteNote(form: FormData): { note: string | null; error?: string } {
  const note = textField(form, "note");
  const error = lengthError("A note", note, ROUTE_BOOK_LIMITS.noteLength);
  return error ? { note: null, error } : { note: note === "" ? null : note };
}
