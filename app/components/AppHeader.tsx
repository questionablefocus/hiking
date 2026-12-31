import { Link } from "react-router";

import { AccountMenu } from "./AccountMenu";
import { QUIET_BUTTON_CLASS_NAME, QUIET_ICON_BUTTON_CLASS_NAME } from "./button-styles";
import { SettingsIcon } from "./SettingsIcon";

export function AppHeader() {
  return (
    <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-stone-200 bg-white px-4">
      <h1 className="text-xl font-bold tracking-tight text-accent-800">Hiking</h1>
      <nav className="-mr-2 ml-auto flex items-center gap-1">
        <Link to="/books" className={QUIET_BUTTON_CLASS_NAME}>
          Route books
        </Link>
        <Link to="/settings" aria-label="Settings" className={QUIET_ICON_BUTTON_CLASS_NAME}>
          <SettingsIcon />
        </Link>
        <AccountMenu />
      </nav>
    </header>
  );
}
