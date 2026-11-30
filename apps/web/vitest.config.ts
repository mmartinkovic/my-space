import { vitestPreset } from '@projectu/core-config/vitest';
import { defineConfig } from 'vitest/config';

// Component tests (`*.test.tsx`) opt into jsdom per file with `// @vitest-environment jsdom`.
// tsconfig keeps `jsx: preserve` for Next.js, so the tests compile JSX with the automatic runtime.
export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  test: { ...vitestPreset.test, include: [...vitestPreset.test.include, 'src/**/*.test.tsx'] },
});
