import { Link } from "react-router";

const TEXT_LINK_CLASS = "font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800";

/** An inline link in running text. Paths starting with `/` navigate within the app. */
export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  if (href.startsWith("/")) {
    return (
      <Link to={href} className={TEXT_LINK_CLASS}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} className={TEXT_LINK_CLASS}>
      {children}
    </a>
  );
}
