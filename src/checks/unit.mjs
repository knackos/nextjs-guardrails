import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const unit = {
  id: 'unit',
  title: 'Unit tests (Vitest)',
  modes: ['full'],
  async run(ctx) {
    const folder = await mkdtemp(join(tmpdir(), 'guardrails-unit-'));
    const reportFile = join(folder, 'report.json');
    try {
      const { code } = await ctx.exec(ctx.appBin('vitest'), [
        'run',
        '--passWithNoTests=false',
        '--allowOnly=false',
        ...['--exclude', 'e2e/**'],
        ...['--exclude', '*-guardrails/**'],
        ...['--reporter=default', '--reporter=json', `--outputFile.json=${reportFile}`],
      ]);
      if (code !== 0) return { status: 'failed' };

      // Vitest succeeds when every test is skipped.
      const report = JSON.parse(await readFile(reportFile, 'utf8'));
      return report.numPassedTests > 0 ? { status: 'passed' } : { status: 'failed', detail: 'every test was skipped' };
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  },
};
