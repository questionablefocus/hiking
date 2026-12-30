import type { Session } from "@questionablefocus/auth-client";
import { createContext } from "react-router";

/** Who's signed in, for loaders and actions: set for every request by the root middleware (app/root.tsx). */
export const sessionContext = createContext<Session | null>(null);
