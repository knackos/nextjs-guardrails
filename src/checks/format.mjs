const EXCLUDED = ['!*-guardrails/**', '!pnpm-lock.yaml'];

export const format = {
  id: 'format',
  title: 'Formatting (Prettier)',
  modes: ['fast', 'full'],
  async run(ctx) {
    const args = ['--check', '--config', 'prettier.config.mjs', '.', ...EXCLUDED];
    const { code } = await ctx.exec(ctx.guardrailsBin('prettier'), args);
    return code === 0 ? { status: 'passed' } : { status: 'failed', detail: 'run Prettier with --write to fix' };
  },
};
