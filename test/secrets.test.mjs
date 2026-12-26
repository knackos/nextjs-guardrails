import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { secrets } from '../src/checks/secrets.mjs';
import { loadContext } from '../src/context.mjs';
import { createPool, run, verify } from './harness.mjs';

// Built at run time, so no realistic secret is ever committed.
const fakeToken = () =>
  `ghp_${randomBytes(60)
    .toString('base64')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 36)}`;
const line = (token) => `export const token = "${token}";\n`;

const scanHistory = (root, { ci }) => {
  const ctx = loadContext({ guardrailsRoot: join(root, 'nextjs-guardrails'), mode: 'full', staged: false });
  return secrets.run({ ...ctx, ci });
};

let pool;
before(async () => {
  pool = await createPool('next');
});
after(() => pool?.remove());

describe('secret scanning', { concurrency: 3 }, () => {
  test('clean project passes', () =>
    pool.with(async (project) => {
      const { results, output } = await verify(project, 'fast');
      assert.equal(results.secrets, 'passed', output);
    }));

  test('finds a secret in an untracked file, without printing it', () =>
    pool.with(async (project) => {
      const token = fakeToken();
      await project.write('frontend/lib.ts', line(token));
      const { results, output } = await verify(project, 'fast');
      assert.equal(results.secrets, 'failed', output);
      assert.ok(!output.includes(token));
      assert.match(output, /frontend\/lib\.ts/);
    }));

  test('ignores gitleaks:allow comments', () =>
    pool.with(async (project) => {
      await project.write('frontend/lib.ts', `export const token = "${fakeToken()}"; // gitleaks:allow\n`);
      assert.equal((await verify(project, 'fast')).results.secrets, 'failed');
    }));

  test('does not scan gitignored files', () =>
    pool.with(async (project) => {
      await project.write('frontend/.env.local', `TOKEN=${fakeToken()}\n`);
      const { results, output } = await verify(project, 'fast');
      await rm(join(project.app, '.env.local'));
      assert.equal(results.secrets, 'passed', output);
    }));

  test('scans outside the frontend app', () =>
    pool.with(async (project) => {
      await project.write('backend/App.java', `class App { String token = "${fakeToken()}"; }\n`);
      assert.equal((await verify(project, 'fast')).results.secrets, 'failed');
    }));

  test('copes with a tracked file deleted from disk', () =>
    pool.with(async (project) => {
      await rm(join(project.app, 'lib/greeting.ts'));
      assert.equal((await verify(project, 'fast')).results.secrets, 'passed');
    }));

  test('honours an allowlist in the project config', () =>
    pool.with(async (project) => {
      await project.write('frontend/lib.ts', line(fakeToken()));
      await project.write(
        '.gitleaks.toml',
        "[extend]\nuseDefault = true\n\n[[allowlists]]\ndescription = \"sample\"\npaths = ['''frontend/lib\\.ts''']\n",
      );
      const { results, output } = await verify(project, 'fast');
      assert.equal(results.secrets, 'passed', output);
    }));

  test('a leak on another branch does not fail this one', () =>
    pool.with(async (project) => {
      await project.git('checkout', '-q', '-b', 'other');
      await project.write('frontend/lib.ts', line(fakeToken()));
      await project.commitAll('leak');
      await project.git('checkout', '-q', 'main');
      const { status } = await scanHistory(project.root, { ci: true });
      await project.git('branch', '-q', '-D', 'other');
      assert.equal(status, 'passed');
    }));

  test('CI also scans the history and refuses a shallow clone', () =>
    pool.with(async (project) => {
      const start = await project.git('rev-parse', 'HEAD');
      await project.write('frontend/lib.ts', line(fakeToken()));
      await project.commitAll('leak');
      await rm(join(project.app, 'lib.ts'));
      await project.commitAll('remove leak');

      const inCi = await scanHistory(project.root, { ci: true });
      const locally = await scanHistory(project.root, { ci: false });
      const clone = `${project.root}-shallow`;
      const cloned = await run(project.root, 'git', ['clone', '-q', '--depth', '1', `file://${project.root}`, clone]);
      const shallow = cloned.code === 0 ? await scanHistory(clone, { ci: true }) : cloned;
      await rm(clone, { recursive: true, force: true });
      await project.git('reset', '-q', '--hard', start);

      assert.equal(inCi.status, 'failed');
      assert.equal(locally.status, 'passed');
      assert.equal(shallow.status, 'failed');
      assert.match(shallow.detail, /fetch-depth: 0/);
    }));
});
