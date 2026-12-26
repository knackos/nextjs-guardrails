import { NOTHING_STAGED, stagedAppFiles } from '../staged.mjs';

const EXCLUDED = ['!*-guardrails/**', '!pnpm-lock.yaml'];

export const format = {
  id: 'format',
  title: 'Formatting (Prettier)',
  modes: ['fast', 'full'],
  async run(ctx) {
    const targets = ctx.staged ? await stagedAppFiles(ctx) : ['.'];
    if (targets.length === 0) return NOTHING_STAGED;

    const args = ['--check', '--config', 'prettier.config.mjs', '--ignore-unknown', ...targets, ...EXCLUDED];
    const { code } = await ctx.exec(ctx.guardrailsBin('prettier'), args);
    return code === 0 ? { status: 'passed' } : { status: 'failed', detail: 'run Prettier with --write to fix' };
  },
};
