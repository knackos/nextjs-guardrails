import assert from 'node:assert/strict';
import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createPool, failed, verify } from './harness.mjs';

let pool;
before(async () => {
  pool = await createPool('next');
});
after(() => pool?.remove());

describe('fast verification of a Next.js app', { concurrency: 3 }, () => {
  test('clean app passes', () =>
    pool.with(async (project) => {
      const { code, results, output } = await verify(project, 'fast');
      assert.equal(code, 0, output);
      assert.equal(results.format, 'passed');
      assert.equal(results.lint, 'passed');
    }));

  const violations = [
    ['format', 'app/bad.ts', 'export const a   = 1\n'],
    ['lint', 'app/bad.ts', 'export async function f() {\n  await Promise.resolve();\n}\nf();\n'],
    ['lint', 'app/bad.ts', '/* eslint-disable */\nexport const a = 1;\n'],
    [
      'lint',
      'app/bad.ts',
      '/* eslint no-eval: "off" -- a reason does not make this allowed */\neval("1");\nexport {};\n',
    ],
    ['lint', 'app/bad.ts', '// @ts-expect-error\nexport const n: number = "x";\n'],
    ['lint', 'app/bad.ts', 'import { exec } from "node:child_process";\nexec("ls");\n'],
    [
      'lint',
      'app/bad.tsx',
      'export function B({ h }: { h: string }) {\n  return <div dangerouslySetInnerHTML={{ __html: h }} />;\n}\n',
    ],
    [
      'lint',
      'tests/bad.test.ts',
      'import { expect, test } from "vitest";\n\ntest.skip("later", () => {\n  expect(1).toBe(1);\n});\n',
    ],
    [
      'lint',
      'e2e/bad.spec.ts',
      'import { expect, test } from "@playwright/test";\n\ntest.describe.skip("later", () => {\n  test("x", () => {\n    expect(1).toBe(1);\n  });\n});\n',
    ],
    [
      'lint',
      'lib/bad.ts',
      'export function find(\n  db: { $queryRawUnsafe: (q: string) => string },\n  id: string,\n) {\n  return db.$queryRawUnsafe(id);\n}\n',
    ],
  ];
  for (const [id, file, text] of violations) {
    test(`${id} fails on ${JSON.stringify(text.slice(0, 60))}`, () =>
      pool.with(async (project) => {
        await project.write(`frontend/${file}`, text);
        const { code, results, output } = await verify(project, 'fast');
        assert.deepEqual(failed(results), [id], output);
        assert.equal(code, 1);
      }));
  }

  test('an inline escape with a specific rule and a reason passes', () =>
    pool.with(async (project) => {
      await project.write(
        'frontend/app/ok.tsx',
        'export function B({ h }: { h: string }) {\n  // eslint-disable-next-line no-restricted-syntax -- sanitised on the server\n  return <div dangerouslySetInnerHTML={{ __html: h }} />;\n}\n',
      );
      const { results, output } = await verify(project, 'fast');
      assert.equal(results.lint, 'passed', output);
      assert.deepEqual(failed(results), []);
    }));

  test('a missing tool fails its own check only', () =>
    pool.with(async (project) => {
      const bin = join(project.root, 'nextjs-guardrails/node_modules/.bin/eslint');
      await rename(bin, `${bin}.away`);
      const { results, output } = await verify(project, 'fast');
      await rename(`${bin}.away`, bin);
      assert.deepEqual(failed(results), ['lint']);
      assert.equal(results.format, 'passed');
      assert.match(output, /pnpm install/);
    }));
  test('generated route types are available to the linter on a fresh checkout', () =>
    pool.with(async (project) => {
      await project.write(
        'frontend/app/items/[id]/page.tsx',
        'export default async function Item(props: PageProps<"/items/[id]">) {\n  const { id } = await props.params;\n  return <p>{id}</p>;\n}\n',
      );
      const { results, output } = await verify(project, 'fast');
      assert.deepEqual(failed(results), [], output);
    }));
});
