import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { createPool, failed, verify } from './harness.mjs';

let pool;
before(async () => {
  pool = await createPool('react', 4);
});
after(() => pool?.remove());

describe('verification of a Vite React app', { concurrency: 4 }, () => {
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
    [
      'a floating promise',
      'fast',
      'src/bad.ts',
      'export async function f() {\n  await Promise.resolve();\n}\nf();\n',
      'lint',
    ],
    [
      'unsanitised HTML',
      'fast',
      'src/bad.tsx',
      'export function B({ h }: { h: string }) {\n  return <div dangerouslySetInnerHTML={{ __html: h }} />;\n}\n',
      'lint',
    ],
    ['bad formatting', 'fast', 'src/bad.ts', 'export const a   = 1\n', 'format'],
    ['a secret', 'fast', 'src/bad.ts', `export const token = "ghp_${randomBytes(18).toString('hex')}";\n`, 'secrets'],
    ['a type error', 'full', 'src/bad.ts', 'export const n: number = "x";\n', 'types'],
    [
      'a failing unit test',
      'full',
      'tests/bad.test.ts',
      'import { expect, test } from "vitest";\n\ntest("bad", () => {\n  expect(1).toBe(2);\n});\n',
      'unit',
    ],
    [
      'a missing asset',
      'full',
      'src/App.tsx',
      'import logo from "./missing.svg";\n\nexport default function App() {\n  return <img src={logo} alt="" />;\n}\n',
      'build',
    ],
  ];
  for (const [name, mode, file, text, expected] of cases) {
    test(`${name} fails ${expected}`, () =>
      pool.with(async (project) => {
        await project.write(`frontend/${file}`, text);
        const { code, results, output } = await verify(project, mode);
        assert.deepEqual(failed(results), [expected], output);
        assert.equal(code, 1);
      }));
  }
});
