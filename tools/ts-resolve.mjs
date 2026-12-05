// A Node module hook for tools that load `src/**/*.ts` with type stripping:
// the sources import each other without an extension (as Vite and tsc
// allow), which Node's own resolver refuses. Tries `<specifier>.ts` then.
//
//   import { register } from 'node:module';
//   register('./ts-resolve.mjs', import.meta.url);
//   const module = await import('../src/render/marble.ts');

import path from 'node:path';

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (specifier.startsWith('.') && !path.extname(specifier)) {
      return nextResolve(`${specifier}.ts`, context);
    }
    throw error;
  }
}
