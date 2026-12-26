import { existsSync } from 'node:fs';
import { join } from 'node:path';

const CONFIGS = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'].map((extension) => `playwright.config.${extension}`);

export const e2e = {
  id: 'e2e',
  title: 'End-to-end tests (Playwright)',
  modes: ['full'],
  async run(ctx) {
    if (!CONFIGS.some((name) => existsSync(join(ctx.appDir, name)))) {
      return { status: 'skipped', detail: 'not configured' };
    }
    const { code } = await ctx.exec(ctx.appBin('playwright'), ['test', '--forbid-only']);
    return { status: code === 0 ? 'passed' : 'failed' };
  },
};
