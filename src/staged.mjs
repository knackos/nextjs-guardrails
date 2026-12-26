import { relative, sep } from 'node:path';

export const NOTHING_STAGED = { status: 'passed', detail: 'no staged files' };

/** Staged files inside the app, relative to it. Deletions are left out. */
export async function stagedAppFiles(ctx) {
  const args = ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '--no-relative', '-z'];
  const { code, stdout } = await ctx.exec('git', args, { cwd: ctx.projectRoot, capture: true });
  if (code !== 0) throw new Error('git could not list the staged files');

  const app = relative(ctx.projectRoot, ctx.appDir).split(sep).join('/');
  const prefix = app ? `${app}/` : '';
  return stdout
    .split('\0')
    .filter((file) => file && file.startsWith(prefix) && !/^[^/]*-guardrails(\/|$)/.test(file))
    .map((file) => file.slice(prefix.length));
}
