import { UnitsToggle } from "./UnitsToggle";

export function AppHeader() {
  return (
    <header className="z-20 flex h-14 shrink-0 items-center justify-between border-b border-stone-200 bg-white px-4">
      <h1 className="text-xl font-bold tracking-tight text-accent-800">Hiking</h1>
      <UnitsToggle />
    </header>
  );
}
