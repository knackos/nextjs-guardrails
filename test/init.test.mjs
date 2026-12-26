import assert from 'node:assert/strict';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { createEmptyProject, createProject, run, verify } from './harness.mjs';

const read = (project, path) => readFile(join(project.root, path), 'utf8');
const exists = (project, path) =>
  read(project, path).then(
    () => true,
    () => false,
  );
const init = (project, ...args) => run(project.root, join(project.root, 'nextjs-guardrails/bin/init'), args);

/** An empty project with an untouched starter app in `folder`. */
async function withScaffold(type, folder, use) {
  const project = await createEmptyProject();
  try {
    await cp(join(import.meta.dirname, 'scaffolds', type), join(project.root, folder), { recursive: true });
    await project.git('init', '-q', '-b', 'main');
    await project.commitAll('scaffold');
    await use(project);
  } finally {
    await project.remove();
  }
}

describe('init', { concurrency: 4 }, () => {
  for (const type of ['next', 'react']) {
    test(`sets up a new ${type} app that passes, and is safe to run again`, () =>
      withScaffold(type, 'frontend', async (project) => {
        const first = await init(project, '--app', 'frontend', '--type', type);
        assert.equal(first.code, 0, first.output);
        await project.commitAll('init');
        const { code, output } = await verify(project, 'full');
        assert.equal(code, 0, output);

        const second = await init(project);
        assert.equal(second.code, 0, second.output);
        assert.equal(await project.git('status', '--porcelain'), '');
        assert.ok(await exists(project, '.git/hooks/pre-commit'));
      }));

    test(`changes nothing in the ${type} fixture`, async () => {
      const project = await createProject(type);
      try {
        const { code, output } = await init(project);
        assert.equal(code, 0, output);
        assert.equal(await project.git('diff'), '');
        assert.equal(await project.git('status', '--porcelain'), '');
      } finally {
        await project.remove();
      }
    });
  }

  test('supports an app at the repo root without checking the guardrails themselves', () =>
    withScaffold('next', '.', async (project) => {
      const { code, output } = await init(project, '--app', '.');
      assert.equal(code, 0, output);
      // A real commit, so the hook sees the new lockfile.
      await project.git('add', '-A');
      const commit = await run(project.root, 'git', ['commit', '-m', 'init']);
      assert.equal(commit.code, 0, commit.output);
      assert.match(await project.git('show', '--stat', '--format='), /pnpm-lock\.yaml/);
      await project.write('nextjs-guardrails/configs/ugly.test.ts', 'export const a   = 1;f()\n');
      const verified = await verify(project, 'full');
      assert.equal(verified.code, 0, verified.output);
    }));

  test('stops at a customised config without changing anything, unless forced', () =>
    withScaffold('next', 'frontend', async (project) => {
      await project.write('frontend/eslint.config.mjs', 'export default [{ rules: { "no-var": "off" } }];\n');
      await project.commitAll('customise');
      const stopped = await init(project, '--app', 'frontend');
      assert.equal(stopped.code, 1);
      assert.match(stopped.output, /-export default \[\{ rules: \{ "no-var": "off" \} \}\];/);
      assert.match(stopped.output, /--force/);
      assert.equal(await project.git('status', '--porcelain'), '');

      const forced = await init(project, '--app', 'frontend', '--force');
      assert.equal(forced.code, 0, forced.output);
      assert.match(await read(project, 'frontend/eslint.config.mjs'), /nextjs-guardrails\/configs\/eslint\/next\.mjs/);
    }));

  test('keeps a local override that builds on the shared config', async () => {
    const project = await createProject('next');
    try {
      const config = `${await read(project, 'frontend/eslint.config.mjs')}// a local override\n`;
      await project.write('frontend/eslint.config.mjs', config);
      const { code, output } = await init(project);
      assert.equal(code, 0, output);
      assert.equal(await read(project, 'frontend/eslint.config.mjs'), config);
    } finally {
      await project.remove();
    }
  });

  test('keeps custom tsconfig paths, existing tests and other guardrails entries', () =>
    withScaffold('next', 'frontend', async (project) => {
      const tsconfig = JSON.parse(await read(project, 'frontend/tsconfig.json'));
      tsconfig.compilerOptions.paths = { '~/*': ['./app/*'] };
      await writeFile(join(project.app, 'tsconfig.json'), JSON.stringify(tsconfig));
      await project.write('frontend/app/own.test.ts', 'import { test } from "vitest";\n\ntest("own", () => {});\n');
      const claude = '# Project\n\n<!-- BEGIN:go-guardrails -->\n\ngo   rules\n\n<!-- END:go-guardrails -->\n';
      await project.write('CLAUDE.md', claude);
      const lefthook = '# hooks\nextends:\n  - go-guardrails/hooks/lefthook.yml\n';
      await project.write('lefthook.yml', lefthook);
      await project.write('go-guardrails/hooks/lefthook.yml', 'pre-push: {}\n');

      const { code, output } = await init(project, '--app', 'frontend');
      assert.equal(code, 0, output);
      assert.deepEqual(JSON.parse(await read(project, 'frontend/tsconfig.json')).compilerOptions.paths, {
        '~/*': ['./app/*'],
      });
      assert.equal(await exists(project, 'frontend/tests/starter.test.ts'), false);
      assert.ok((await read(project, 'CLAUDE.md')).startsWith(claude));
      assert.equal(await read(project, 'lefthook.yml'), `${lefthook}  - nextjs-guardrails/hooks/lefthook.yml\n`);
    }));

  test('names a missing option when it cannot ask', () =>
    withScaffold('next', 'frontend', async (project) => {
      const noApp = await init(project);
      assert.equal(noApp.code, 1);
      assert.match(noApp.output, /--app/);
      await rm(join(project.app, 'package.json'));
      await project.write('frontend/package.json', '{ "name": "frontend" }\n');
      const noType = await init(project, '--app', 'frontend');
      assert.equal(noType.code, 1);
      assert.match(noType.output, /--type/);
    }));
});
