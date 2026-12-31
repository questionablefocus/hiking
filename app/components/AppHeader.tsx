import { Link } from "react-router";

import { AccountMenu } from "./AccountMenu";
import { FOCUS_RING_CLASS_NAME, QUIET_BUTTON_CLASS_NAME, QUIET_ICON_BUTTON_CLASS_NAME } from "./button-styles";
import { RouteBooksIcon } from "./RouteBooksIcon";
import { SettingsIcon } from "./SettingsIcon";

export function AppHeader() {
  return (
    <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-stone-200 bg-white px-4">
      <Link to="/" className={`flex min-h-11 items-center rounded-md ${FOCUS_RING_CLASS_NAME}`}>
        <h1 className="text-xl font-bold tracking-tight text-accent-800">Hiking</h1>
      </Link>
      <nav className="-mr-2 ml-auto flex items-center gap-1">
        {/* A book alone could be anything, so the words show beside it wherever there's room. */}
        <Link to="/books" aria-label="Route books" title="Route books" className={QUIET_BUTTON_CLASS_NAME}>
          <RouteBooksIcon />
          <span className="hidden sm:inline">Route books</span>
        </Link>
        <Link to="/settings" aria-label="Settings" title="Settings" className={QUIET_ICON_BUTTON_CLASS_NAME}>
          <SettingsIcon />
        </Link>
        <AccountMenu />
      </nav>
    </header>
  );
}
