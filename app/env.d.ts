interface ImportMetaEnv {
  /** Git commit the app was built from, injected by Vite at build time. */
  readonly APP_COMMIT_SHA: string;
}

/** Hiking's client secret at the shared sign-in: a Worker secret from go-live (PLAN.md A9 "Go-live"). */
interface HikingClientSecret {
  HIKING_CLIENT_SECRET?: string;
}

declare namespace Cloudflare {
  interface Env extends HikingClientSecret {}
}

interface Env extends HikingClientSecret {}
