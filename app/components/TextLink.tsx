import { Link } from "react-router";

/** An inline link in running text. React Router's Link renders external and mailto URLs as plain links. */
export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link to={href} className="font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800">
      {children}
    </Link>
  );
}
