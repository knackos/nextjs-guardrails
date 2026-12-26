import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';

const repo = join(import.meta.dirname, '..');
let root;
let bin;

before(() => {
  root = mkdtempSync(join(tmpdir(), 'guardrails-shim-'));
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '-co', '--exclude-standard', 'bin', 'src', 'mise.toml', 'mise.lock', 'package.json'],
    {
      cwd: repo,
      encoding: 'utf8',
    },
  );
  for (const file of files.split('\0').filter(Boolean)) {
    const target = join(root, 'nextjs-guardrails', file);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(repo, file), target);
  }
  bin = join(root, 'nextjs-guardrails/bin/verify');
});
after(() => rmSync(root, { recursive: true, force: true }));

const run = (args, env = process.env) => spawnSync(bin, args, { encoding: 'utf8', env, cwd: tmpdir() });

test('explains how to install mise when it is missing', () => {
  const { status, stderr } = run(['fast'], { PATH: '/usr/bin:/bin', HOME: join(root, 'no-home') });
  assert.equal(status, 1);
  assert.match(stderr, /https:\/\/mise\.jdx\.dev/);
});

test('rejects an unknown argument', () => {
  const { status, stderr } = run(['nonsense']);
  assert.equal(status, 2);
  assert.match(stderr, /Usage: verify \[fast\|full\] \[--staged\]/);
});

test('names the missing settings file and init', () => {
  const { status, stderr } = run(['fast']);
  assert.equal(status, 1);
  assert.match(stderr, /nextjs-guardrails\.json/);
  assert.match(stderr, /bin\/init/);
});

for (const [name, settings] of [
  ['an unknown type', { app: 'frontend', type: 'angular' }],
  ['an app outside the project', { app: '../elsewhere', type: 'next' }],
]) {
  test(`rejects ${name}`, () => {
    const file = join(root, 'nextjs-guardrails.json');
    writeFileSync(file, JSON.stringify(settings));
    const { status, stderr } = run(['fast']);
    rmSync(file);
    assert.equal(status, 1);
    assert.match(stderr, /nextjs-guardrails\.json/);
    assert.match(stderr, name.includes('type') ? /next.*react/ : /inside the project/);
  });
}
