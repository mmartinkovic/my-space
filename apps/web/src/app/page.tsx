import { AppLogo } from '../features/shell/app-logo.tsx';
import { appName } from '../lib/app-name.ts';

/** Wordmark geometry (DESIGN.md §6): the mark is 28 px high, the gap 0.35 × that. */
const markHeight = 28;

const HomePage = () => (
  <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
    <h1 className="flex items-center gap-2.5 text-xl font-bold">
      <AppLogo height={markHeight} />
      {appName}
    </h1>
  </main>
);

export default HomePage;
