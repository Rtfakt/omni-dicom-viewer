/**
 * Resolves extensionless relative imports to TypeScript sources.
 *
 * Node runs `.ts` files natively (type stripping), but ESM requires a file
 * extension, while the whole repository imports `./foo` without one — that is
 * what webpack, babel and jest expect. This hook bridges the two so the CLI can
 * run the harness sources as-is, with no build step and no duplicated files.
 */
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SUFFIXES = ['', '.ts', '.tsx', '.js', '.mjs', '/index.ts', '/index.tsx', '/index.js'];

export async function resolve(specifier, context, nextResolve) {
  const isRelative = specifier.startsWith('./') || specifier.startsWith('../');

  if (isRelative && context.parentURL && context.parentURL.startsWith('file:')) {
    const parentDirectory = path.dirname(fileURLToPath(context.parentURL));
    const base = path.resolve(parentDirectory, specifier);

    for (const suffix of SUFFIXES) {
      const candidate = base + suffix;

      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
  }

  return nextResolve(specifier, context);
}
