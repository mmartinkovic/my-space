import Link from 'next/link';

type BackLinkProps = {
  readonly href: string;
  /** Title of the page the link leads to. */
  readonly label: string;
};

/**
 * Link to the parent page, shown above the page title: the app installed on the iPhone has no
 * browser back button. It leads to a fixed page, so it also works on a page opened directly.
 */
export const BackLink = ({ href, label }: BackLinkProps) => (
  <Link
    href={href}
    className="flex min-h-11 items-center gap-2 self-start pr-2 font-semibold text-muted transition-colors hover:text-text"
  >
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 20 20"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16 10 H4 M9 5 L4 10 L9 15" />
    </svg>
    {label}
  </Link>
);
