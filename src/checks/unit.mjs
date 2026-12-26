export const unit = {
  id: 'unit',
  title: 'Unit tests (Vitest)',
  modes: ['full'],
  async run(ctx) {
    const { code } = await ctx.exec(ctx.appBin('vitest'), [
      'run',
      '--passWithNoTests=false',
      '--allowOnly=false',
      ...['--exclude', 'e2e/**'],
      ...['--exclude', '*-guardrails/**'],
    ]);
    return { status: code === 0 ? 'passed' : 'failed' };
  },
};
