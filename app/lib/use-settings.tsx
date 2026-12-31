import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  changeDeviceSettings,
  readDeviceSettings,
  readNoDeviceSettings,
  subscribeToDeviceSettings,
} from "./device-settings";
import { type ChosenSettings, DEFAULT_SETTINGS, type Settings, settingsIn } from "./settings";
import { useIsHydrated } from "./use-is-hydrated";
import { useSaveSoon } from "./use-save-soon";

interface AccountSettings {
  /** What the signed-in person's account has chosen, or null when signed out. */
  chosen: ChosenSettings | null;
  /** Keeps a change with the signed-in person's account. Signed out, it does nothing. */
  change: (change: ChosenSettings) => void;
}

/**
 * Keeps changed settings with the signed-in person's account, keeping the request alive if the page is going away. A
 * failure is let go: the next change tries again.
 */
function saveToAccount(change: ChosenSettings) {
  fetch("/api/preferences/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ settings: change }),
    keepalive: true,
  }).catch(() => {});
}

const SIGNED_OUT: AccountSettings = { chosen: null, change: () => {} };
const AccountSettingsContext = createContext<AccountSettings>(SIGNED_OUT);

/**
 * The settings on this device that the signed-in person's account hasn't chosen: kept with the account once, when
 * they sign in, so what they already had follows them.
 */
function useKeepDeviceSettingsWithAccount(account: AccountSettings) {
  const hasKept = useRef(false);
  const { chosen, change } = account;
  useEffect(() => {
    if (hasKept.current || !chosen) return;
    hasKept.current = true;
    const missing = Object.entries(readDeviceSettings()).filter(([name]) => !Object.hasOwn(chosen, name));
    if (missing.length > 0) change(Object.fromEntries(missing));
  }, [chosen, change]);
}

/**
 * A signed-in person's settings (PLAN A11) for every page of the visit: started from the root loader (which isn't
 * reloaded on navigation, so this keeps the latest choice). Each change is saved to their account a second after the
 * last, or at once if the page is going away; only what changed is sent, so a tab left open never undoes a change
 * made elsewhere. `fromServer` is null when signed out: settings then live on the device alone.
 */
export function SettingsProvider({ fromServer, children }: { fromServer: ChosenSettings | null; children: ReactNode }) {
  const [chosen, setChosen] = useState<ChosenSettings | null>(fromServer);
  const unsaved = useRef<ChosenSettings>({});
  const saveSoon = useSaveSoon(() => {
    saveToAccount(unsaved.current);
    unsaved.current = {};
  });

  const change = useCallback(
    (changed: ChosenSettings) => {
      if (!fromServer) return;
      setChosen((current) => ({ ...current, ...changed }));
      unsaved.current = { ...unsaved.current, ...changed };
      saveSoon();
    },
    [fromServer, saveSoon],
  );

  const account = useMemo(() => ({ chosen, change }), [chosen, change]);
  useKeepDeviceSettingsWithAccount(account);
  return <AccountSettingsContext value={account}>{children}</AccountSettingsContext>;
}

/**
 * The settings in use, and a way to change them: the signed-in person's account's, else this device's, else the
 * defaults. Signed in, the server renders them; signed out, it renders the defaults (one page for everyone, so the
 * page cache can keep it), and the device's apply after hydration. A change is kept on the device and, signed in,
 * with the account.
 */
export function useSettings(): [Settings, (change: ChosenSettings) => void] {
  const account = useContext(AccountSettingsContext);
  const device = useSyncExternalStore(subscribeToDeviceSettings, readDeviceSettings, readNoDeviceSettings);
  const settings = useMemo(() => ({ ...DEFAULT_SETTINGS, ...device, ...account.chosen }), [device, account.chosen]);
  const changeAccount = account.change;
  const change = useCallback(
    (changed: ChosenSettings) => {
      // As they'll be read back (a distance typed in miles, to the nearest 100 m), so this visit uses the same.
      const readable = settingsIn(changed) ?? {};
      changeDeviceSettings(readable);
      changeAccount(readable);
    },
    [changeAccount],
  );
  return [settings, change];
}

/**
 * Whether the settings in use are the person's own yet: from the start for a signed-in person (the server renders
 * theirs), and once the page has hydrated for anyone else (the server renders the defaults, the same for everyone).
 */
export function useKnowsChosenSettings(): boolean {
  const isHydrated = useIsHydrated();
  const isSignedIn = useContext(AccountSettingsContext).chosen !== null;
  return isHydrated || isSignedIn;
}
