import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MissingToolError } from '../context.mjs';

const failed = (detail) => ({ status: 'failed', detail });

function typescriptVersion(ctx) {
  const manifest = join(ctx.appDir, 'node_modules/typescript/package.json');
  if (!existsSync(manifest)) throw new MissingToolError('typescript');
  return JSON.parse(readFileSync(manifest, 'utf8')).version;
}

export const types = {
  id: 'types',
  title: 'Types (tsc)',
  modes: ['full'],
  async run(ctx) {
    const version = typescriptVersion(ctx);
    if (!version.startsWith('6.0.')) return failed(`TypeScript ${version} is not supported; use 6.0.x`);

    // Route types are gitignored, so a fresh checkout does not have them.
    if (ctx.type === 'next' && (await ctx.exec(ctx.appBin('next'), ['typegen'])).code !== 0) {
      return failed('next typegen failed');
    }

    // tsc succeeds when a tsconfig selects nothing, as the default Vite one does.
    const listed = await ctx.exec(ctx.appBin('tsc'), ['--noEmit', '--listFilesOnly'], { capture: true });
    const sources = listed.stdout.split('\n').filter((file) => file && !file.includes('/node_modules/'));
    if (listed.code === 0 && sources.length === 0) return failed('tsconfig.json selects no source files');

    const { code } = await ctx.exec(ctx.appBin('tsc'), ['--noEmit']);
    return { status: code === 0 ? 'passed' : 'failed' };
  },
};
