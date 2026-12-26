import { NOTHING_STAGED, stagedAppFiles } from '../staged.mjs';

const LINTABLE = /\.[cm]?[jt]sx?$/;

export const lint = {
  id: 'lint',
  title: 'Linting (ESLint)',
  modes: ['fast', 'full'],
  async run(ctx) {
    const targets = ctx.staged ? (await stagedAppFiles(ctx)).filter((file) => LINTABLE.test(file)) : ['.'];
    if (targets.length === 0) return NOTHING_STAGED;

    // Naming the config stops a nested one from replacing it.
    const args = ['--config', 'eslint.config.mjs', '--max-warnings', '0', '--no-warn-ignored', ...targets];
    const { code } = await ctx.exec(ctx.guardrailsBin('eslint'), args);
    return { status: code === 0 ? 'passed' : 'failed' };
  },
};
