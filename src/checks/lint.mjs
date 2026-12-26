export const lint = {
  id: 'lint',
  title: 'Linting (ESLint)',
  modes: ['fast', 'full'],
  async run(ctx) {
    // Naming the config stops a nested one from replacing it.
    const args = ['--config', 'eslint.config.mjs', '--max-warnings', '0', '.'];
    const { code } = await ctx.exec(ctx.guardrailsBin('eslint'), args);
    return { status: code === 0 ? 'passed' : 'failed' };
  },
};
