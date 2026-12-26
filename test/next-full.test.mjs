import assert from 'node:assert/strict';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createPool, failed, verify } from './harness.mjs';

let pool;
before(async () => {
  pool = await createPool('next', 4);
});
after(() => pool?.remove());

const PLAYWRIGHT_CONFIG =
  'import { defineConfig } from "@playwright/test";\n\nexport default defineConfig({ testDir: "e2e" });\n';
const NEEDS_VALUE =
  'import type { NextConfig } from "next";\n\nif (!process.env.REQUIRED_VALUE) throw new Error("REQUIRED_VALUE is missing");\n\nconst nextConfig: NextConfig = {};\n\nexport default nextConfig;\n';

describe('full verification of a Next.js app', { concurrency: 4 }, () => {
  test('clean app passes and leaves the tree clean', () =>
    pool.with(async (project) => {
      const { code, results, output } = await verify(project, 'full');
      assert.equal(code, 0, output);
      assert.deepEqual(results, {
        format: 'passed',
        lint: 'passed',
        secrets: 'passed',
        types: 'passed',
        unit: 'passed',
        build: 'passed',
        e2e: 'skipped',
      });
      assert.equal(await project.git('status', '--porcelain'), '');
    }));

  const cases = [
    ['a type error', { 'app/bad.ts': 'export const n: number = "x";\n' }, ['types', 'build']],
    [
      'a failing unit test',
      {
        'tests/bad.test.ts':
          'import { expect, test } from "vitest";\n\ntest("bad", () => {\n  expect(1).toBe(2);\n});\n',
      },
      ['unit'],
    ],
    [
      'every unit test skipped, even with a reason',
      {
        'tests/greeting.test.ts':
          'import { expect, test } from "vitest";\n\n// eslint-disable-next-line no-restricted-syntax -- waiting for the backend\ntest.skip("later", () => {\n  expect(1).toBe(1);\n});\n',
      },
      ['unit'],
    ],
    ['no unit tests', { 'tests/greeting.test.ts': null }, ['unit']],
    [
      'a page that cannot render',
      { 'app/page.tsx': 'export default function Home() {\n  throw new Error("boom");\n}\n' },
      ['build'],
    ],
    [
      'a placeholder value in verify.env',
      { 'next.config.ts': NEEDS_VALUE, 'verify.env': 'REQUIRED_VALUE=placeholder\n' },
      [],
    ],
    ['Playwright configured without tests', { 'playwright.config.ts': PLAYWRIGHT_CONFIG }, ['e2e']],
  ];
  for (const [name, files, expected] of cases) {
    test(name, () =>
      pool.with(async (project) => {
        for (const [file, text] of Object.entries(files)) {
          if (text === null) await rm(join(project.app, file));
          else await project.write(`frontend/${file}`, text);
        }
        const { code, results, output } = await verify(project, 'full');
        assert.deepEqual(failed(results), expected, output);
        assert.equal(code, expected.length ? 1 : 0);
      }),
    );
  }

  test('a missing build value fails the build', () =>
    pool.with(async (project) => {
      await project.write('frontend/next.config.ts', NEEDS_VALUE);
      const { results, output } = await verify(project, 'full');
      assert.equal(results.build, 'failed', output);
    }));

  test('Playwright tests run when configured, and Vitest leaves them alone', () =>
    pool.with(async (project) => {
      await project.write('frontend/playwright.config.ts', PLAYWRIGHT_CONFIG);
      await project.write(
        'frontend/e2e/ok.spec.ts',
        'import { expect, test } from "@playwright/test";\n\ntest("needs no browser", () => {\n  expect(1).toBe(1);\n});\n',
      );
      const { results, output } = await verify(project, 'full');
      assert.deepEqual(failed(results), [], output);
      assert.equal(results.e2e, 'passed');
    }));

  test('a tsconfig that selects no files fails', () =>
    pool.with(async (project) => {
      const file = join(project.app, 'tsconfig.json');
      const tsconfig = JSON.parse(await readFile(file, 'utf8'));
      await writeFile(file, JSON.stringify({ ...tsconfig, files: [], include: [] }));
      const { results, output } = await verify(project, 'full');
      assert.equal(results.types, 'failed', output);
      assert.match(output, /no source files/);
    }));

  test('an unsupported TypeScript version fails', () =>
    pool.with(async (project) => {
      const installed = join(project.app, 'node_modules/typescript');
      await rename(installed, `${installed}.away`);
      await mkdir(installed);
      await writeFile(join(installed, 'package.json'), '{ "name": "typescript", "version": "7.1.2" }');
      const { results, output } = await verify(project, 'full');
      await rm(installed, { recursive: true });
      await rename(`${installed}.away`, installed);
      assert.equal(results.types, 'failed');
      assert.match(output, /7\.1\.2.*6\.0/);
    }));
});
