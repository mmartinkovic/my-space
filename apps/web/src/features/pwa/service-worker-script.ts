import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { appName } from '../../lib/app-name.ts';
import { offlinePath } from './paths.ts';

/** Next.js and Vitest both run in `apps/web`. */
const sourcePath = join(process.cwd(), 'service-worker', 'sw.ts');

/** The JavaScript of `service-worker/sw.ts` with the constants it declares. */
export const buildServiceWorkerScript = async (buildVersion: string): Promise<string> => {
  const source = await readFile(sourcePath, 'utf8');
  return [
    `const buildVersion = ${JSON.stringify(buildVersion)};`,
    `const offlinePath = ${JSON.stringify(offlinePath)};`,
    `const appName = ${JSON.stringify(appName)};`,
    stripTypeScriptTypes(source),
  ].join('\n');
};
