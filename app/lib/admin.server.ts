import { createContext, data, RouterContextProvider } from "react-router";

import type { SignedInAdmin } from "../../workers/admin-gate";

/** The admin the Worker's gate signed in (workers/admin-gate.ts). Only admin requests that passed the gate carry one. */
const signedInAdminContext = createContext<SignedInAdmin | null>(null);

export function adminRequestContext(admin: SignedInAdmin): RouterContextProvider {
  const context = new RouterContextProvider();
  context.set(signedInAdminContext, admin);
  return context;
}

/**
 * The signed-in admin, for admin loaders and actions (and their audit trail). Every admin route calls it, so an admin
 * page can never render for a request the gate didn't check: it answers as if the page didn't exist.
 */
export function requireAdmin(context: Readonly<RouterContextProvider>): SignedInAdmin {
  const admin = context.get(signedInAdminContext);
  if (!admin) throw data(null, { status: 404 });
  return admin;
}
