import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";

import type { Settings } from "./settings";
import { postPreference, useSaveSoon } from "./use-save-soon";

interface AccountSettings {
  /** The signed-in person's settings, or null when signed out (settings then live on the device alone). */
  settings: Settings | null;
  /** Keeps a changed setting with the signed-in person's account. Signed out, it does nothing. */
  change: (change: Settings) => void;
}

const SIGNED_OUT: AccountSettings = { settings: null, change: () => {} };
const AccountSettingsContext = createContext<AccountSettings>(SIGNED_OUT);

function save(settings: Settings) {
  postPreference("/api/preferences/settings", { settings });
}

/**
 * A signed-in person's settings (PLAN A11) for every page of the visit: started from the root loader (which isn't
 * reloaded on navigation, so this keeps the latest choice), and saved to their account a second after each change, or
 * at once if the page is going away. They win over what the device has. `fromServer` is null when signed out.
 */
export function AccountSettingsProvider({
  fromServer,
  children,
}: {
  fromServer: Settings | null;
  children: ReactNode;
}) {
  const [settings, setSettings] = useState<Settings | null>(fromServer);
  const saveSoon = useSaveSoon(save);

  const change = useCallback(
    (changed: Settings) => {
      if (!settings) return;
      const next = { ...settings, ...changed };
      setSettings(next);
      saveSoon(next);
    },
    [settings, saveSoon],
  );

  const value = useMemo(() => ({ settings, change }), [settings, change]);
  return <AccountSettingsContext value={value}>{children}</AccountSettingsContext>;
}

export function useAccountSettings(): AccountSettings {
  return useContext(AccountSettingsContext);
}
