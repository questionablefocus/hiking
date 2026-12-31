import { Link } from "react-router";

export const TEXT_LINK_CLASS_NAME = "font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800";

/**
 * An inline link in running text. React Router's Link renders external and mailto URLs as plain links. With
 * `reloadDocument`, it's always a whole-page load, as links to routes that aren't pages (signing in) must be.
 */
export function TextLink({
  href,
  reloadDocument,
  children,
}: {
  href: string;
  reloadDocument?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link to={href} reloadDocument={reloadDocument} className={TEXT_LINK_CLASS_NAME}>
      {children}
    </Link>
  );
}
