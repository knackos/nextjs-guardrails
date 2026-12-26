import { constants, existsSync } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

function gitleaksFlags(ctx) {
  const own = join(ctx.projectRoot, '.gitleaks.toml');
  return [
    ...['--config', existsSync(own) ? own : join(ctx.guardrailsRoot, 'configs/gitleaks.toml')],
    ...['--gitleaks-ignore-path', ctx.projectRoot],
    '--ignore-gitleaks-allow', // these comments carry no reason
    '--redact',
    '--verbose',
    '--no-banner',
  ];
}

/** Copies every file that could be committed, so gitignored files such as .env.local are left out. */
async function snapshot(ctx, target) {
  const { code, stdout } = await ctx.exec('git', ['ls-files', '-z', '-co', '--exclude-standard'], {
    cwd: ctx.projectRoot,
    capture: true,
  });
  if (code !== 0) throw new Error('git could not list the project files');

  for (const file of new Set(stdout.split('\0').filter(Boolean))) {
    const source = join(ctx.projectRoot, file);
    const stats = await lstat(source).catch(() => null); // deleted but still tracked
    if (!stats?.isFile()) continue;
    await mkdir(dirname(join(target, file)), { recursive: true });
    await copyFile(source, join(target, file), constants.COPYFILE_FICLONE);
  }
}

async function scanFiles(ctx) {
  const target = await mkdtemp(join(tmpdir(), 'guardrails-secrets-'));
  try {
    await snapshot(ctx, target);
    const { code } = await ctx.exec('gitleaks', ['dir', '.', ...gitleaksFlags(ctx)], { cwd: target });
    return code === 0;
  } finally {
    await rm(target, { recursive: true, force: true });
  }
}

async function scanHistory(ctx) {
  const { stdout } = await ctx.exec('git', ['rev-parse', '--is-shallow-repository'], {
    cwd: ctx.projectRoot,
    capture: true,
  });
  if (stdout.trim() !== 'false') {
    return { status: 'failed', detail: 'the Git history is incomplete; check out with fetch-depth: 0' };
  }
  // Only this branch: a leak on another one should not block it.
  const { code } = await ctx.exec('gitleaks', ['git', '.', '--log-opts=--full-history HEAD', ...gitleaksFlags(ctx)], {
    cwd: ctx.projectRoot,
  });
  return code === 0 ? { status: 'passed' } : { status: 'failed', detail: 'secret found in the Git history' };
}

export const secrets = {
  id: 'secrets',
  title: 'Secrets (Gitleaks)',
  modes: ['fast', 'full'],
  async run(ctx) {
    if (ctx.staged) {
      const args = ['git', '--staged', '.', ...gitleaksFlags(ctx)];
      const { code } = await ctx.exec('gitleaks', args, { cwd: ctx.projectRoot });
      return code === 0 ? { status: 'passed' } : { status: 'failed', detail: 'secret found in a staged file' };
    }
    if (!(await scanFiles(ctx))) return { status: 'failed', detail: 'secret found' };
    return ctx.mode === 'full' && ctx.ci ? scanHistory(ctx) : { status: 'passed' };
  },
};
