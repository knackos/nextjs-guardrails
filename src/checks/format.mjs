import { NOTHING_STAGED, stagedAppFiles } from '../staged.mjs';

const LOCKFILE = 'pnpm-lock.yaml';
const WHOLE_APP = ['.', '!*-guardrails/**', `!${LOCKFILE}`];

export const format = {
  id: 'format',
  title: 'Formatting (Prettier)',
  modes: ['fast', 'full'],
  async run(ctx) {
    const targets = ctx.staged ? (await stagedAppFiles(ctx)).filter((file) => file !== LOCKFILE) : WHOLE_APP;
    if (targets.length === 0) return NOTHING_STAGED;

    const args = ['--check', '--config', 'prettier.config.mjs', '--ignore-unknown', ...targets];
    const { code } = await ctx.exec(ctx.guardrailsBin('prettier'), args);
    return code === 0 ? { status: 'passed' } : { status: 'failed', detail: 'run Prettier with --write to fix' };
  },
};
