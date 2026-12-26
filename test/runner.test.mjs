import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MissingToolError } from '../src/context.mjs';
import { formatSummary, runChecks } from '../src/runner.mjs';

const check = (id, modes, run) => ({ id, title: id, modes, run });
const pass = async () => ({ status: 'passed' });

test('runs every check even after a failure or a throw', async () => {
  const results = await runChecks(
    [
      check('a', ['full'], async () => ({ status: 'failed', detail: 'bad' })),
      check('b', ['full'], async () => {
        throw new MissingToolError('eslint');
      }),
      check('c', ['full'], pass),
    ],
    { mode: 'full' },
  );
  assert.deepEqual(
    results.map((r) => r.status),
    ['failed', 'failed', 'passed'],
  );
  assert.match(results[1].detail, /eslint.*pnpm install/);
});

test('fast runs only fast checks', async () => {
  const results = await runChecks([check('a', ['fast', 'full'], pass), check('b', ['full'], pass)], {
    mode: 'fast',
  });
  assert.deepEqual(
    results.map((r) => r.id),
    ['a'],
  );
});

test('summary shows each status', () => {
  const text = formatSummary([
    { id: 'lint', status: 'failed', detail: '2 problems' },
    { id: 'types', status: 'passed' },
    { id: 'e2e', status: 'skipped', detail: 'not configured' },
  ]);
  assert.match(text, /^FAIL\s+lint - 2 problems$/m);
  assert.match(text, /^PASS\s+types$/m);
  assert.match(text, /^SKIP\s+e2e - not configured$/m);
});
