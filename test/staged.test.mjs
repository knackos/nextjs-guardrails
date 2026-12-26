import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createPool, failed, run, verify } from './harness.mjs';

const BAD_FORMAT = 'export const a   = 1\n';
const FLOATING = 'export async function f() {\n  await Promise.resolve();\n}\nf();\n';
const secret = () => `export const token = "ghp_${randomBytes(18).toString('hex')}";\n`;

let pool;
before(async () => {
  pool = await createPool('next', 4);
});
after(() => pool?.remove());

const commit = (project) => run(project.root, 'git', ['commit', '-m', 'change']);

describe('staged mode and the pre-commit hook', { concurrency: 4 }, () => {
  test('checks only staged files', () =>
    pool.with(async (project) => {
      await project.write('frontend/app/bad.ts', BAD_FORMAT);
      const unstaged = await verify(project, 'fast', '--staged');
      assert.deepEqual(failed(unstaged.results), [], unstaged.output);
      assert.deepEqual(failed((await verify(project, 'fast')).results), ['format']);

      await project.git('add', '-A');
      const staged = await verify(project, 'fast', '--staged');
      assert.deepEqual(failed(staged.results), ['format'], staged.output);
    }));

  test('handles file names with spaces and brackets', () =>
    pool.with(async (project) => {
      await project.write('frontend/app/[id]/my file.ts', FLOATING);
      await project.git('add', '-A');
      const { results, output } = await verify(project, 'fast', '--staged');
      assert.deepEqual(failed(results), ['lint'], output);
      assert.match(output, /no-floating-promises/);
    }));

  test('a staged symlink passes', () =>
    pool.with(async (project) => {
      await symlink('package.json', join(project.app, 'linked.json'));
      await project.git('add', '-A');
      const { results, output } = await verify(project, 'fast', '--staged');
      assert.deepEqual(failed(results), [], output);
    }));

  test('a staged deletion passes', () =>
    pool.with(async (project) => {
      await project.git('rm', '-q', 'frontend/tests/greeting.test.ts');
      const { results, output } = await verify(project, 'fast', '--staged');
      assert.deepEqual(failed(results), [], output);
    }));

  test('files outside the app are only scanned for secrets', () =>
    pool.with(async (project) => {
      await project.write('backend/Main.java', 'class   Main {}\n');
      await project.git('add', '-A');
      const { results, output } = await verify(project, 'fast', '--staged');
      assert.deepEqual(results, { format: 'passed', lint: 'passed', secrets: 'passed' });
      assert.match(output, /format - no staged files/);
      assert.match(output, /lint - no staged files/);
    }));

  test('finds a staged secret, and leaves an unstaged one for later', () =>
    pool.with(async (project) => {
      await project.write('backend/token.ts', secret());
      const unstaged = await verify(project, 'fast', '--staged');
      assert.deepEqual(failed(unstaged.results), [], unstaged.output);
      await project.git('add', '-A');
      assert.deepEqual(failed((await verify(project, 'fast', '--staged')).results), ['secrets']);
    }));

  test('full cannot be staged', () =>
    pool.with(async (project) => {
      assert.equal((await verify(project, 'full', '--staged')).code, 2);
    }));

  test('git commit is refused on a violation', () =>
    pool.with(async (project) => {
      const head = await project.git('rev-parse', 'HEAD');
      await project.write('frontend/app/bad.ts', FLOATING);
      await project.git('add', '-A');
      const { code, output } = await commit(project);
      assert.notEqual(code, 0, output);
      assert.match(output, /FAIL\s+lint/);
      assert.equal(await project.git('rev-parse', 'HEAD'), head);
    }));

  test('git commit runs every guardrails repo listed in lefthook.yml', () =>
    pool.with(async (project) => {
      const head = await project.git('rev-parse', 'HEAD');
      await project.write(
        'go-guardrails/hooks/lefthook.yml',
        'pre-commit:\n  commands:\n    go-guardrails:\n      run: echo GO-RAN\n',
      );
      await project.write(
        'lefthook.yml',
        'extends:\n  - nextjs-guardrails/hooks/lefthook.yml\n  - go-guardrails/hooks/lefthook.yml\n',
      );
      await project.git('add', '-A');
      const { code, output } = await commit(project);
      const moved = (await project.git('rev-parse', 'HEAD')) !== head;
      await project.git('reset', '-q', '--hard', head);
      assert.equal(code, 0, output);
      assert.ok(moved);
      assert.match(output, /GO-RAN/);
      assert.match(output, /PASS\s+lint/);
    }));
});
