import { Link } from "react-router";

import { AccountMenu } from "./AccountMenu";
import { SettingsIcon } from "./SettingsIcon";

export function AppHeader() {
  return (
    <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-stone-200 bg-white px-4">
      <h1 className="text-xl font-bold tracking-tight text-accent-800">Hiking</h1>
      <nav className="ml-auto flex items-center gap-1 text-sm font-semibold">
        <Link to="/books" className="flex min-h-11 items-center px-1 text-accent-700 hover:text-accent-800">
          Route books
        </Link>
        <Link
          to="/settings"
          aria-label="Settings"
          className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-accent-700 hover:bg-stone-100 hover:text-accent-800 focus-visible:outline-2 focus-visible:outline-accent-600"
        >
          <SettingsIcon />
        </Link>
      </nav>
      <AccountMenu />
    </header>
  );
}
