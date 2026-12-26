export const build = {
  id: 'build',
  title: 'Build',
  modes: ['full'],
  async run(ctx) {
    const { code } = await ctx.exec(ctx.appBin(ctx.type === 'next' ? 'next' : 'vite'), ['build']);
    return code === 0
      ? { status: 'passed' }
      : { status: 'failed', detail: 'if an environment value is missing, add a placeholder to verify.env' };
  },
};
