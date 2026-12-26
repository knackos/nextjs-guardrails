import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (path) => readFileSync(join(import.meta.dirname, '..', path), 'utf8');
const template = read('templates/verify-nextjs.yml');
const action = read('actions/verify/action.yml');
const own = read('.github/workflows/test.yml');

test('the project workflow runs on every pull request and on main', () => {
  assert.match(template, /^ {2}pull_request:$/m);
  assert.match(template, /^ {2}push:\n {4}branches: \[main\]$/m);
  assert.doesNotMatch(template, /paths(-ignore)?:/);
});

test('the project workflow checks out the submodule and the whole history', () => {
  assert.match(template, /submodules: true/);
  assert.doesNotMatch(template, /recursive/);
  assert.match(template, /fetch-depth: 0/);
});

test('job names match the checks that protect requires', () => {
  assert.match(template, /^ {2}verify-nextjs:$/m);
  assert.match(template, /^ {2}dependency-review-nextjs:$/m);
});

for (const [name, text] of Object.entries({ template, action, own })) {
  test(`${name}: third-party actions are pinned to a commit`, () => {
    const uses = [...text.matchAll(/uses: (.+)$/gm)].map((match) => match[1]).filter((use) => !use.startsWith('./'));
    for (const use of uses) assert.match(use, /^[\w-]+\/[\w-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
  });
}

test('workflows get read-only access', () => {
  for (const text of [template, own]) assert.match(text, /^permissions:\n {2}contents: read$/m);
});

test('the action installs from the lockfile and runs full verification', () => {
  assert.match(action, /pnpm install --frozen-lockfile/);
  assert.match(action, /bin\/verify" full/);
  assert.match(action, /playwright install --with-deps chromium/);
});
