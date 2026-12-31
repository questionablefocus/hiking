import { Link } from "react-router";

import { AccountMenu } from "./AccountMenu";
import { FOCUS_RING_CLASS_NAME } from "./button-styles";
import { SettingsIcon } from "./SettingsIcon";

export function AppHeader() {
  return (
    <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-stone-200 bg-white px-4">
      <Link to="/" className={`flex min-h-11 items-center rounded-md ${FOCUS_RING_CLASS_NAME}`}>
        <h1 className="text-xl font-bold tracking-tight text-accent-800">Hiking</h1>
      </Link>
      <nav className="ml-auto flex items-center gap-1 text-sm font-semibold">
        <Link
          to="/books"
          className={`flex min-h-11 items-center rounded-md px-1 text-accent-700 hover:text-accent-800 ${FOCUS_RING_CLASS_NAME}`}
        >
          Route books
        </Link>
        <Link
          to="/settings"
          aria-label="Settings"
          className={`flex min-h-11 min-w-11 items-center justify-center rounded-lg text-accent-700 hover:bg-stone-100 hover:text-accent-800 ${FOCUS_RING_CLASS_NAME}`}
        >
          <SettingsIcon />
        </Link>
      </nav>
      <AccountMenu />
    </header>
  );
}
