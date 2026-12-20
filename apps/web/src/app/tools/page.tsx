import { getDictionary } from '@projectu/core-i18n';
import type { Metadata } from 'next';
import Link from 'next/link';
import { BackLink } from '../../features/shell/back-link.tsx';
import { getRequestLocale } from '../../i18n/request-locale.ts';
import { appName } from '../../lib/app-name.ts';

export const generateMetadata = async (): Promise<Metadata> => {
  const locale = await getRequestLocale();
  return { title: `${getDictionary(locale).nav.tools} · ${appName}` };
};

/** The networking tools that exist so far. */
const ToolsPage = async () => {
  const { nav, tools } = getDictionary(await getRequestLocale());
  const pages = [
    { href: '/tools/subnet', title: tools.subnet.title },
    { href: '/tools/vlsm', title: tools.vlsm.title },
    { href: '/tools/ipv6', title: tools.ipv6.title },
    { href: '/tools/dns', title: tools.dns.title },
    { href: '/tools/encoders', title: tools.encoders.title },
    { href: '/tools/hashes', title: tools.hashes.title },
    { href: '/tools/whoami', title: tools.whoami.title },
    { href: '/tools/ports', title: tools.ports.title },
  ];
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-8">
      <div className="flex flex-col gap-2">
        <BackLink href="/" label={nav.dashboard} />
        <h1 className="text-xl font-bold">{nav.tools}</h1>
      </div>
      <ul className="flex flex-col divide-y divide-border border-y border-border">
        {pages.map(({ href, title }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-11 items-center py-3 font-semibold">
              {title}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
};

export default ToolsPage;
