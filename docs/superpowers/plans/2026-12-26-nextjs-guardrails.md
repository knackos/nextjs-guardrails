# nextjs-guardrails Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the shared `verify`, `init` and `protect` commands that Next.js and React projects include as a git submodule.

**Architecture:** Small bash shims in `bin/` start Node modules in `src/` through mise, so every machine uses the same tool versions. `verify` runs a list of independent check modules and prints a summary. `init` and `protect` are idempotent. Tests build a throwaway consuming project from a committed fixture and run the real commands against it.

**Tech Stack:** Node 24 (plain `.mjs`, `node:test`), mise, pnpm workspaces, ESLint, Prettier, Gitleaks, Vitest, Playwright, Lefthook, GitHub Actions, `gh`.

**Spec:** [docs/BRIEF.md](../../BRIEF.md), with terms in [docs/GLOSSARY.md](../../GLOSSARY.md) and [ADR 0001](../../adr/0001-one-guardrails-repo-per-stack.md)

## Global Constraints

- mise tools: Node `24.24.0`, pnpm `12.31.0`, Gitleaks `8.30.1`. `mise.lock` is committed.
- Guardrails dependencies, exact versions: `eslint` 10.17.0, `@eslint/js` 10.0.1, `typescript` 6.0.3, `typescript-eslint` 8.77.0, `eslint-config-next` 16.5.3, `eslint-plugin-react-hooks` 7.1.1, `eslint-plugin-react-refresh` 0.5.8, `@eslint-community/eslint-plugin-eslint-comments` 4.8.1, `eslint-plugin-no-unsanitized` 4.1.5, `prettier` 3.10.3, `lefthook` 2.3.3.
- App dependencies that `init` sets: `typescript` 6.0.3, `vitest` 5.1.2, `@types/node` ^24. Recommended Playwright: `@playwright/test` 1.66.1.
- `init` and `protect` use only Node built-ins, because `init` runs before `pnpm install`.
- The submodule folder is always `nextjs-guardrails/` at the project root. The project root is the parent of that folder, whatever the current directory.
- No mode of `verify` rewrites source files.
- Nothing changes another guardrails repo's entries in a shared file.
- Never commit a realistic secret. Tests generate one at run time.
- Run tests with `mise exec -- node --test --test-concurrency=4 'test/**/*.test.mjs'`.
- Work on a branch, not `main`. Commit with the GitHub no-reply address, because the repo is public.

## Decisions this plan adds to the spec

- `verify` with no argument means `full`. An unknown argument exits with code 2.
- Placeholder build values live in `<app>/verify.env`, because Next.js projects gitignore `.env*`.
- Settings live in `nextjs-guardrails.json` at the project root: `{ "app": "frontend", "type": "next" }`.
- Gitleaks scans tracked files plus untracked files that are not gitignored, so real keys in `.env.local` do not fail `verify`.
- `gitleaks:allow` comments are ignored, because they carry no reason. Exceptions go in the protected `.gitleaks.toml`.
- The ruleset requires a PR and passing checks, but no approvals, and has no bypass. Agents share the owner's account, and GitHub does not let authors approve their own PRs.

## Review Focus

1. A real key in a gitignored `.env.local` must not fail `verify`; the same key in an untracked, non-ignored file must. (Task 3)
2. A `tsconfig.json` that selects zero files, as in a new Vite app, must fail the types check instead of passing. (Task 4)
3. A shallow clone in CI must fail the history scan, not silently scan one commit. (Task 3)
4. Staged file names with spaces, and staged deletions, must not break the pre-commit hook. (Task 5)
5. An app at the repo root (`"app": "."`) must not have the guardrails' own files linted, formatted or tested. (Task 8)

## File Structure

    bin/verify, bin/init, bin/protect   shims, one line each beyond calling src/with-tools.sh
    src/with-tools.sh                   finds mise, starts src/<name>.mjs with pinned tools
    src/verify.mjs                      argument parsing, builds the context, prints, sets exit code
    src/runner.mjs                      runChecks, formatSummary
    src/context.mjs                     loadContext: settings, paths, env, exec
    src/checks/<id>.mjs                 one check each: format lint secrets types unit build e2e
    src/checks/index.mjs                ordered list of checks
    src/staged.mjs                      staged file list
    src/init.mjs                        init command
    src/edit.mjs                        pure text edits: YAML lists and maps, marked sections
    src/install-hooks.mjs               run by the package's `prepare` script
    src/protect.mjs                     GitHub settings
    configs/eslint/{shared,next,react}.mjs, configs/prettier.mjs, configs/gitleaks.toml
    configs/tsconfig/{base,next,react}.json
    hooks/lefthook.yml
    actions/verify/action.yml
    templates/                          files and sections init writes; defaults/ holds known scaffold files
    test/harness.mjs                    createProject, verify
    test/fixtures/{next,react}/         complete consuming projects, without the submodule folder
    test/scaffolds/{next,react}/        untouched create-next-app and create-vite output
    .github/workflows/test.yml          this repo's own CI

---

### Task 1: Tool shims and check runner

**Files:**

- Create: `bin/verify`, `src/with-tools.sh`, `src/verify.mjs`, `src/runner.mjs`, `src/context.mjs`, `src/checks/index.mjs`, `mise.toml`, `mise.lock`, `package.json`, `.gitignore`
- Test: `test/runner.test.mjs`, `test/shim.test.mjs`

**Interfaces:**

- Produces:
  - Check: `{ id: string, title: string, modes: ('fast'|'full')[], run(ctx): Promise<Result> }`
  - Result: `{ status: 'passed'|'failed'|'skipped', detail?: string }`
  - `runChecks(checks, ctx): Promise<(Result & { id, title })[]>`, sequential, in list order
  - `formatSummary(results): string`, one line per check: `PASS|FAIL|SKIP <id>` padded, then ` - <detail>` if present
  - `loadContext({ guardrailsRoot, mode, staged }): ctx` where ctx is `{ projectRoot, guardrailsRoot, appDir, type, mode, staged, ci, env, exec }`
  - `ctx.exec(bin, args, { cwd = appDir, capture = false }): Promise<{ code, stdout }>`; throws `MissingToolError` on ENOENT
  - `ctx.guardrailsBin(name)` and `ctx.appBin(name)`: paths under `node_modules/.bin`

- [ ] **Step 1: Write the failing runner tests**

```js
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
  const results = await runChecks([check('a', ['fast', 'full'], pass), check('b', ['full'], pass)], { mode: 'fast' });
  assert.deepEqual(
    results.map((r) => r.id),
    ['a'],
  );
});
test('summary shows each status', () => {
  const text = formatSummary([
    { id: 'lint', status: 'failed', detail: '2 problems' },
    { id: 'e2e', status: 'skipped', detail: 'not configured' },
  ]);
  assert.match(text, /^FAIL\s+lint - 2 problems$/m);
  assert.match(text, /^SKIP\s+e2e - not configured$/m);
});
```

- [ ] **Step 2: Write the failing shim tests** in `test/shim.test.mjs`
  - With `PATH=/usr/bin:/bin` and an empty `HOME`, `bin/verify` exits 1 and stderr contains `https://mise.jdx.dev`.
  - `bin/verify nonsense` exits 2 and prints `Usage: verify [fast|full] [--staged]`.
  - `bin/verify fast` with no `nextjs-guardrails.json` in the parent folder exits 1 and names that file and `bin/init`. Copy the repo's tracked files into a temporary `nextjs-guardrails/` folder for this test.

- [ ] **Step 3: Run both** and see them fail because the modules do not exist.

- [ ] **Step 4: Pin the tools.** Write `mise.toml` with the three versions and `[settings] lockfile = true`. Run `touch mise.lock && mise install && mise lock --platform linux-x64,linux-arm64,macos-arm64`. Write `package.json`: name `nextjs-guardrails`, `private`, `type: module`, version `0.1.0`, the dependencies from Global Constraints. `.gitignore` holds `node_modules/`.

- [ ] **Step 5: Implement `src/with-tools.sh <name> [args]`.** Look for `mise` on `PATH`, then `~/.local/bin/mise` (git clients often lack the shell's `PATH`). Export `MISE_TRUSTED_CONFIG_PATHS=<root>`, `MISE_LOCKED=1` and `MISE_YES=1`, then `exec mise -C <root> exec -- node <root>/src/<name>.mjs "$@"`. Each `bin/` file only calls it.

- [ ] **Step 6: Implement `runner.mjs`, `context.mjs` and `verify.mjs`.** `ctx.env` is `process.env` plus the values from `<app>/verify.env` (`util.parseEnv`, optional file) plus `NEXT_TELEMETRY_DISABLED=1`; `ci` is `process.env.CI === 'true'`. Reject a `type` other than `next` or `react`, and an `app` outside the project root. `verify` exits 1 if any result is `failed`.

- [ ] **Step 7: Run the tests** and see them pass. **Commit:** `feat: add check runner and pinned tools`

---

### Task 2: Test harness, Next.js fixture, formatting and linting

**Files:**

- Create: `test/harness.mjs`, `test/update-fixture-locks.mjs`, `test/fixtures/next/**`, `src/checks/format.mjs`, `src/checks/lint.mjs`, `configs/prettier.mjs`, `configs/eslint/shared.mjs`, `configs/eslint/next.mjs`, `configs/tsconfig/base.json`, `configs/tsconfig/next.json`
- Test: `test/next-fast.test.mjs`

**Interfaces:**

- Consumes: Check, ctx (Task 1)
- Produces:
  - `createProject(type): Promise<{ root, app, git(...args), write(path, text), reset(), remove() }>`: copies the fixture and this repo's tracked files (without `test/` and `.agent-skills`) into a temp folder, runs `pnpm install --frozen-lockfile --prefer-offline`, commits. `reset()` is `git reset --hard && git clean -fd`.
  - `verify(project, ...args): Promise<{ code, output, results }>` where `results` is `{ [id]: 'passed'|'failed'|'skipped' }`, parsed from the summary
  - `failed(results): string[]`, the ids that failed
  - `configs/eslint/next.mjs` and `react.mjs` default-export `(appDir: string) => FlatConfig[]`

- [ ] **Step 1: Create the fixture** as a consuming project: root `package.json`-free workspace with `pnpm-workspace.yaml` (`packages`: `frontend`, `nextjs-guardrails`; `allowBuilds`: `sharp`, `unrs-resolver`, `lefthook` all `false`), `nextjs-guardrails.json`, `.gitignore`, and `frontend/` with a minimal App Router app, one real unit test in `frontend/tests/`, `verify.env`, and thin configs that extend `../nextjs-guardrails/configs`. Include `@playwright/test` 1.66.1 but no Playwright config. Generate `pnpm-lock.yaml` with `test/update-fixture-locks.mjs`, which runs `pnpm install --lockfile-only` in a temp project and copies the lockfile back.

- [ ] **Step 2: Write the harness and the failing tests**

```js
test('clean app passes', async () => {
  const { code, results } = await verify(project, 'fast');
  assert.equal(code, 0);
  assert.equal(results.format, 'passed');
  assert.equal(results.lint, 'passed');
});

const violations = [
  ['format', 'app/bad.ts', 'export const a   = 1\n'],
  ['lint', 'app/bad.ts', 'export async function f() {\n  await Promise.resolve();\n}\nf();\n'],
  ['lint', 'app/bad.ts', '/* eslint-disable */\nexport const a = 1;\n'],
  ['lint', 'app/bad.ts', '/* eslint no-eval: "off" */\neval("1");\nexport {};\n'],
  ['lint', 'app/bad.ts', '// @ts-expect-error\nexport const n: number = "x";\n'],
  ['lint', 'app/bad.ts', 'import { exec } from "node:child_process";\nexec("ls");\n'],
  [
    'lint',
    'app/bad.tsx',
    'export function B({ h }: { h: string }) {\n  return <div dangerouslySetInnerHTML={{ __html: h }} />;\n}\n',
  ],
];
for (const [id, file, text] of violations) {
  test(`${id} fails on ${JSON.stringify(text.slice(0, 40))}`, async () => {
    await project.write(`frontend/${file}`, text);
    assert.deepEqual(failed((await verify(project, 'fast')).results), [id]);
    await project.reset();
  });
}
```

Also test: the `dangerouslySetInnerHTML` case passes with `// eslint-disable-next-line no-restricted-syntax -- sanitised on the server` above it. With `nextjs-guardrails/node_modules/.bin/eslint` renamed, `lint` fails, `format` still passes, and the output mentions `pnpm install`.

- [ ] **Step 3: Run** `test/next-fast.test.mjs` and see it fail because the checks do not exist.

- [ ] **Step 4: Implement the configs.** `configs/prettier.mjs` exports `{}`, which is Prettier's defaults. `configs/tsconfig/base.json` sets `strict`, `noUncheckedIndexedAccess`, `noEmit`, `target` ES2023, `module` esnext, `moduleResolution` bundler, `jsx` react-jsx, `isolatedModules`, `skipLibCheck`, `esModuleInterop`, `resolveJsonModule`, `allowJs`, `incremental`; `next.json` extends it. `paths`, `plugins`, `include` and `exclude` stay in the app's own `tsconfig.json`, because they resolve relative to it.

  `shared.mjs` exports `shared(appDir): FlatConfig[]`, used by both types:
  - `recommendedTypeCheckedOnly` for `**/*.{ts,tsx}`, with `projectService: true` and `tsconfigRootDir: appDir`
  - `linterOptions.reportUnusedDisableDirectives: 'error'`
  - ESLint comments plugin: recommended, plus `require-description`, `no-unlimited-disable`, and `no-use` allowing only the four `eslint-disable*`/`eslint-enable` forms
  - `ban-ts-comment`: `ts-expect-error` allowed with a description of 10+ characters; `ts-ignore` and `ts-nocheck` banned
  - security: `no-eval`, `no-new-func`, `@typescript-eslint/no-implied-eval`, `no-unsanitized` recommended, `no-restricted-imports` for `child_process` and `node:child_process`, `no-restricted-syntax` for the `dangerouslySetInnerHTML` attribute, `$queryRawUnsafe`, `$executeRawUnsafe` and `sql.raw`
  - ignores: `nextjs-guardrails/**`, `*-guardrails/**`

  `next.mjs` is `eslint-config-next/core-web-vitals`, `eslint-config-next/typescript`, then `shared`, ignoring `.next/**`, `out/**`, `next-env.d.ts`.

- [ ] **Step 5: Implement the checks.** Both use the guardrails' binaries with `cwd` set to the app, and name the config explicitly so a nested config cannot replace it.
  - `format`: `prettier --check --config prettier.config.mjs . '!*-guardrails/**' '!pnpm-lock.yaml'`
  - `lint`: `eslint --config eslint.config.mjs --max-warnings 0 .`

- [ ] **Step 6: Run the tests** and see them pass. **Commit:** `feat: add formatting and lint checks`

---

### Task 3: Secret scanning

**Files:**

- Create: `src/checks/secrets.mjs`, `configs/gitleaks.toml` (`[extend] useDefault = true`)
- Test: `test/secrets.test.mjs`

**Interfaces:**

- Consumes: Check, ctx, harness
- Produces: check `secrets`, modes `fast` and `full`

- [ ] **Step 1: Write the failing tests.** `fakeToken()` returns `ghp_` plus 36 random alphanumeric characters.

| Setup                                                           | Command           | Expected                                  |
| --------------------------------------------------------------- | ----------------- | ----------------------------------------- |
| clean                                                           | `fast`            | `secrets` passed                          |
| token in untracked `frontend/lib.ts`                            | `fast`            | failed, output does not contain the token |
| same line ending in `// gitleaks:allow`                         | `fast`            | failed                                    |
| token in gitignored `frontend/.env.local`                       | `fast`            | passed                                    |
| token outside the app, in `backend/App.java`                    | `fast`            | failed                                    |
| token committed, then removed in a later commit                 | `full`, `CI=true` | failed                                    |
| same history                                                    | `full`, no `CI`   | passed                                    |
| project cloned with `--depth 1` (via a `file://` URL)           | `full`, `CI=true` | failed, output contains `fetch-depth: 0`  |
| project `.gitleaks.toml` allowlisting `frontend/lib.ts` by path | `fast`            | passed                                    |

For the `full` rows, assert only `results.secrets`.

- [ ] **Step 2: Run** and see them fail.

- [ ] **Step 3: Implement.** List files with `git ls-files -z -co --exclude-standard`, copy the regular files (skip symlinks, submodules and deleted files) into a temp folder, and run `gitleaks dir <temp> --redact --no-banner --ignore-gitleaks-allow --config <config>` from the project root. Always delete the temp folder. The config is the project's `.gitleaks.toml` if present, otherwise `configs/gitleaks.toml`. In `full` with `ctx.ci`, first fail if `git rev-parse --is-shallow-repository` is `true`, then also run `gitleaks git` on the project root with the same flags.

- [ ] **Step 4: Run** and see them pass. **Commit:** `feat: add secret scanning`

---

### Task 4: Types, unit tests, build and end-to-end

**Files:**

- Create: `src/checks/types.mjs`, `src/checks/unit.mjs`, `src/checks/build.mjs`, `src/checks/e2e.mjs`
- Test: `test/next-full.test.mjs`

**Interfaces:**

- Produces: checks `types`, `unit`, `build`, `e2e`, mode `full` only, in that order after `secrets`

- [ ] **Step 1: Write the failing tests**

```js
test('clean app passes and leaves the tree clean', async () => {
  const { code, results } = await verify(project, 'full');
  assert.equal(code, 0);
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
});
```

| Violation                                                                         | `failed(results)`                                   |
| --------------------------------------------------------------------------------- | --------------------------------------------------- |
| `app/bad.ts`: `export const n: number = "x";`                                     | `['types', 'build']`                                |
| `tsconfig.json` gains `"files": [], "include": []`                                | includes `types`, output contains `no source files` |
| installed `typescript/package.json` version changed to `7.1.2`                    | includes `types`, output contains `6.0`             |
| a unit test asserting `1 === 2`                                                   | `['unit']`                                          |
| all unit tests deleted                                                            | `['unit']`                                          |
| a page that throws `new Error("boom")` while rendering                            | `['build']`                                         |
| `next.config.ts` throws unless `REQUIRED_VALUE` is set, and `verify.env` lacks it | includes `build`                                    |
| same, with `REQUIRED_VALUE=placeholder` in `verify.env`                           | none                                                |
| `playwright.config.ts` with no tests                                              | `['e2e']`                                           |
| `playwright.config.ts` plus an `e2e/ok.spec.ts` that needs no browser             | none, and `e2e` is `passed`                         |

The TypeScript version row edits a pnpm-linked file. Replace the package folder's symlink with a copy first, so the shared pnpm store is not modified, and run it in its own project.

- [ ] **Step 2: Run** and see them fail.

- [ ] **Step 3: Implement**, using the app's own binaries and `ctx.env`:
  - `types`: fail unless the installed TypeScript is `>=6.0.0 <6.1.0`. For `next`, run `next typegen`. Fail with `no source files` if `tsc --noEmit --listFilesOnly` lists nothing outside `node_modules`. Then run `tsc --noEmit`.
  - `unit`: `vitest run --passWithNoTests=false --allowOnly=false --exclude 'e2e/**' --exclude '*-guardrails/**'`
  - `build`: `next build` or `vite build`
  - `e2e`: skipped with `not configured` when no `playwright.config.{ts,mts,js,mjs,cjs}` exists. Otherwise `playwright test --forbid-only`.

- [ ] **Step 4: Run** and see them pass. **Commit:** `feat: add type, test and build checks`

---

### Task 5: Staged mode and pre-commit hook

**Files:**

- Create: `src/staged.mjs`, `src/install-hooks.mjs`, `hooks/lefthook.yml`
- Modify: `src/verify.mjs`, `src/checks/format.mjs`, `src/checks/lint.mjs`, `src/checks/secrets.mjs`, `package.json`, `test/fixtures/next/` (add `lefthook.yml`)
- Test: `test/staged.test.mjs`

**Interfaces:**

- Produces: `stagedAppFiles(ctx): Promise<string[]>`, paths relative to the app, from `git diff --cached --name-only --diff-filter=ACMR -z`

- [ ] **Step 1: Write the failing tests**
  - A badly formatted unstaged file: `fast --staged` passes, `fast` fails.
  - The same file staged: `fast --staged` fails with `['format']`.
  - Staged `frontend/app/my file.ts` with a floating promise: fails with `['lint']`.
  - Only a staged deletion: passes.
  - Only a staged `backend/Main.java`: `format` and `lint` pass with the detail `no staged files`.
  - A staged token: fails with `['secrets']`. The same token unstaged: passes.
  - `full --staged` exits 2.
  - A real `git commit` of a violation is refused and `HEAD` does not move. A real `git commit` of a clean change succeeds.
  - With a second entry for `go-guardrails/hooks/lefthook.yml` in the project's `lefthook.yml`, one commit runs both hooks.

- [ ] **Step 2: Run** and see them fail.

- [ ] **Step 3: Implement.**
  - Staged `format`: pass the files with `--ignore-unknown`. Staged `lint`: only `.js .mjs .cjs .jsx .ts .mts .cts .tsx`, with `--no-warn-ignored`. Staged `secrets`: `gitleaks git --staged` with the usual flags.
  - `hooks/lefthook.yml`: `pre-commit.commands.nextjs-guardrails.run: ./nextjs-guardrails/bin/verify fast --staged`
  - The project's `lefthook.yml`: `assert_lefthook_installed: true` and `extends:` listing `nextjs-guardrails/hooks/lefthook.yml`
  - `package.json`: `"prepare": "node src/install-hooks.mjs"`, so every `pnpm install` installs the hooks. It runs `lefthook install` from the project root and does nothing when `CI` is set or the project has no `lefthook.yml` or `.git`.

- [ ] **Step 4: Run** and see them pass. **Commit:** `feat: add staged mode and pre-commit hook`

---

### Task 6: React (Vite) support

**Files:**

- Create: `configs/eslint/react.mjs`, `configs/tsconfig/react.json`, `test/fixtures/react/**`
- Test: `test/react.test.mjs`

**Interfaces:**

- Consumes: `shared(appDir)` (Task 2), checks (Tasks 2 to 5)

- [ ] **Step 1: Create the fixture**, like Task 2's but with Vite, `"type": "react"`, and a single `tsconfig.json` including `src`, `tests` and `vite.config.ts`.

- [ ] **Step 2: Write the failing tests.** The clean app gives the same `full` result as in Task 4. Then:

| Violation                                          | Command | `failed(results)` |
| -------------------------------------------------- | ------- | ----------------- |
| floating promise in `src/bad.ts`                   | `fast`  | `['lint']`        |
| `dangerouslySetInnerHTML` in `src/bad.tsx`         | `fast`  | `['lint']`        |
| badly formatted `src/bad.ts`                       | `fast`  | `['format']`      |
| token in `src/bad.ts`                              | `fast`  | `['secrets']`     |
| `src/bad.ts`: `export const n: number = "x";`      | `full`  | `['types']`       |
| failing unit test                                  | `full`  | `['unit']`        |
| `src/main.tsx` imports `./missing.svg` and uses it | `full`  | `['build']`       |

- [ ] **Step 3: Run** and see them fail.

- [ ] **Step 4: Implement.** `react.mjs`: `@eslint/js` recommended, typescript-eslint recommended, react-hooks recommended, react-refresh `vite`, then `shared`, ignoring `dist/**`. `react.json` extends `base.json` with `types: ["vite/client", "node"]` and `allowImportingTsExtensions: true`, which the Vite scaffold needs.

- [ ] **Step 5: Run** and see them pass. **Commit:** `feat: support Vite React apps`

---

### Task 7: File editing helpers

**Files:**

- Create: `src/edit.mjs`
- Test: `test/edit.test.mjs`

**Interfaces:**

- Produces (pure, text in, text out):
  - `addToYamlList(text, key, value): string` for a top-level block list
  - `addToYamlMap(text, key, name, value): string` for a top-level block map; keeps an existing `name`
  - `replaceSection(text, name, body, comment: 'html'|'hash'): string` between `BEGIN:<name>` and `END:<name>` markers, appended if absent
  - `EditError` when the text has a shape it cannot edit safely

- [ ] **Step 1: Write the failing tests**

```js
const yaml = '# keep me\nextends:\n    - go-guardrails/hooks/lefthook.yml\n\npre-push:\n  parallel: true\n';
const added = addToYamlList(yaml, 'extends', 'nextjs-guardrails/hooks/lefthook.yml');
assert.equal(
  added,
  '# keep me\nextends:\n    - go-guardrails/hooks/lefthook.yml\n    - nextjs-guardrails/hooks/lefthook.yml\n\npre-push:\n  parallel: true\n',
);
assert.equal(addToYamlList(added, 'extends', 'nextjs-guardrails/hooks/lefthook.yml'), added);
assert.equal(addToYamlList('', 'packages', 'frontend'), 'packages:\n  - frontend\n');
assert.throws(() => addToYamlList('extends: [a.yml]\n', 'extends', 'b.yml'), EditError);
assert.equal(
  addToYamlMap('allowBuilds:\n  sharp: true\n', 'allowBuilds', 'sharp', 'false'),
  'allowBuilds:\n  sharp: true\n',
);
```

Also test: quoted list items (`- "frontend"`) count as present; CRLF files keep CRLF; `replaceSection` leaves text before and after byte-identical, is idempotent, and throws `EditError` when `BEGIN` has no matching `END`.

- [ ] **Step 2: Run, implement, run.** Edit line by line; do not add a YAML dependency. **Commit:** `feat: add safe file editing helpers`

---

### Task 8: `init`

**Files:**

- Create: `bin/init`, `src/init.mjs`, `templates/**`, `test/scaffolds/{next,react}/**`, `test/update-scaffolds.mjs`
- Test: `test/init.test.mjs`

**Interfaces:**

- Consumes: `edit.mjs` (Task 7), `install-hooks.mjs` through `pnpm install` (Task 5)
- Produces: `init [--app <dir>] [--type next|react] [--force]`

- [ ] **Step 1: Save the scaffolds.** `test/update-scaffolds.mjs` runs `create-next-app@16.5.3 --ts --app --eslint --no-tailwind --no-src-dir --import-alias '@/*' --use-pnpm --skip-install --disable-git --yes` and `create-vite@9.4.2 --template react-ts --no-interactive`. Commit the output. Copy the configs `init` recognises as untouched into `templates/defaults/<type>/`.

- [ ] **Step 2: Write the failing tests**
  - For each scaffold in `frontend/`: `init --app frontend --type <type>` exits 0, then `verify full` exits 0.
  - Running `init` again leaves `git status --porcelain` empty after a commit.
  - Running `init` on each fixture from Tasks 2 and 6 changes nothing, which keeps fixtures and templates in step.
  - The Next.js scaffold at the root with `--app .`: `verify full` exits 0, and the output names no file under `nextjs-guardrails/`.
  - A customised `eslint.config.mjs`: exits 1, prints a diff, and changes **no** file. With `--force`, it is replaced.
  - A `tsconfig.json` whose only difference is `compilerOptions.paths` counts as untouched, and its `paths` are kept.
  - Existing `go-guardrails` entries in `lefthook.yml` and `CLAUDE.md` are byte-identical afterwards.
  - Without `--type`, it detects `next` or `vite` from the app's `package.json`. Without a terminal and with no detectable type or no `--app`, it exits 1 naming the missing option.
  - An app with an existing test gets no starter test.

- [ ] **Step 3: Run** and see them fail.

- [ ] **Step 4: Implement `init`.** Compute every change first, stop if any file conflicts, and only then write. In order:
  1. Settings: options, then the existing `nextjs-guardrails.json`, then a prompt if there is a terminal.
  2. `pnpm-workspace.yaml`: add the app and `nextjs-guardrails` to `packages`, and `sharp`, `unrs-resolver`, `lefthook` as `false` to `allowBuilds`. Merge the app's nested `pnpm-workspace.yaml` if it holds only `allowBuilds`, then delete it with the nested `pnpm-lock.yaml`; pnpm would otherwise treat the app as its own workspace.
  3. App `package.json`: remove `eslint`, `eslint-config-next`, `oxlint`; set TypeScript when outside `6.0.x`; set `@types/node`; add Vitest if missing; set the `lint` script to `verify fast`.
  4. Configs: `eslint.config.mjs`, `prettier.config.mjs`, `tsconfig.json`. For `react`, replace the three scaffold tsconfigs with one and delete `.oxlintrc.json`. Prettier's config has no scaffold default, so any existing different one is a conflict.
  5. `verify.env` with a comment saying it holds placeholders only, and `tests/starter.test.ts` if there are no tests.
  6. `lefthook.yml`, `.github/workflows/verify-nextjs.yml`, and the CLAUDE.md section.
  7. `pnpm install`, which also installs the hooks. On the first run only, `prettier --write` on the app.

  CLAUDE.md section, exact copy:

```md
## Verification

- Before you finish, run `./nextjs-guardrails/bin/verify full` and fix every failure.
- Never use `--no-verify`, and never weaken a rule, delete a test or skip a test to make a check pass.
- Leave merging pull requests to the owner.
- Ask the owner before changing anything that can weaken verification: `nextjs-guardrails`,
  `nextjs-guardrails.json`, `.gitmodules`, `.github/`, `lefthook.yml`, `.gitleaks.toml`, or any
  ESLint, Prettier, TypeScript, Vite, Vitest or Playwright config.
- If a rule is wrong for one line, disable that specific rule there and give the reason after `--`.
- Every Server Action and route handler needs a test proving that an unauthorised user is rejected,
  or a comment saying it is intentionally public.
- Put only placeholder values in `verify.env`. Never commit a real secret; this repository is public.
```

- [ ] **Step 5: Run** and see them pass. **Commit:** `feat: add init`

---

### Task 9: GitHub Actions

**Files:**

- Create: `actions/verify/action.yml`, `.github/workflows/test.yml`
- Modify: `templates/verify-nextjs.yml`
- Test: `test/workflow.test.mjs`

**Interfaces:**

- Produces: job names `verify-nextjs` and `dependency-review-nextjs`, which `bin/protect` requires (Task 10)

- [ ] **Step 1: Write the failing test** as text assertions on the template and action: triggers are `pull_request` and `push` to `main`, with no `paths` filter; `submodules: true` and `fetch-depth: 0`; `permissions: contents: read`; both job names; every third-party `uses:` is a 40-character commit SHA with a version comment.

- [ ] **Step 2: Implement.** Pins:
  - `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1`
  - `jdx/mise-action@c722c743dbd892aaee8cd40b27c07c71f159aa28 # v5.7.0`
  - `actions/dependency-review-action@bbc44d14a204704ccc493733616cd1e93a0321ec # v5.0.1`

  The composite action installs mise `2026.12.18` and the tools from `nextjs-guardrails/`, runs `pnpm install --frozen-lockfile` at the project root, runs `playwright install --with-deps chromium` only if the app has a Playwright config, then `bin/verify full`. `dependency-review-nextjs` runs only on pull requests. `test.yml` runs on pull requests and on `main`, with two jobs: `test` runs the test suite; `action` checks this repo out into `nextjs-guardrails/`, copies `test/fixtures/next/` to the workspace root, commits it, and runs `uses: ./nextjs-guardrails/actions/verify`.

- [ ] **Step 3: Run the test**, push the branch, open a PR, and confirm both `test.yml` jobs pass on GitHub. **Commit:** `feat: add GitHub Actions`

---

### Task 10: `protect`

**Files:**

- Create: `bin/protect`, `src/protect.mjs`
- Test: `test/protect.test.mjs`

**Interfaces:**

- Produces: `protect({ repo: string, gh: (method, path, body?) => Promise<object> }): Promise<void>`. The CLI takes the repo from `gh repo view` in the project root and calls `gh api`.

- [ ] **Step 1: Write the failing tests** with a fake `gh` that records calls:
  - No rulesets yet: it creates one named `guardrails`, targeting `~DEFAULT_BRANCH`, `enforcement: active`.
  - An existing `guardrails` ruleset requiring `verify-go`: it is updated, and requires `verify-go`, `verify-nextjs` and `dependency-review-nextjs`.
  - Running it twice against a stateful fake gives the same ruleset, and never a second one.
  - A user without admin rights: it throws before any write.
  - One failing setting is reported, the others are still applied, and the exit code is 1.

- [ ] **Step 2: Run** and see them fail.

- [ ] **Step 3: Implement.**
  - Ruleset rules: `deletion`; `non_fast_forward`; `pull_request` with 0 approvals and no code owner review; `required_status_checks` with `integration_id` 15368 (GitHub Actions), so another account cannot fake a result. `bypass_actors` is empty.
  - `PATCH /repos/{repo}`: `security_and_analysis` with `secret_scanning` and `secret_scanning_push_protection` enabled.
  - `PUT /repos/{repo}/vulnerability-alerts`.
  - `PATCH /repos/{repo}/code-scanning/default-setup` with `state: configured`. If GitHub finds no supported language yet, say to rerun after the app is pushed.

- [ ] **Step 4: Run** and see them pass. **Commit:** `feat: add protect`

---

### Task 11: Documentation and release

**Files:**

- Create: `README.md`, `LICENSE` (MIT), `CHANGELOG.md`, `CLAUDE.md`
- Modify: `docs/BRIEF.md`

- [ ] **Step 1: Write `README.md`** for someone adding this to a project: what it is, installing mise, adding the submodule, `init`, `protect`, what each check does, how to override a rule or write an inline escape, adding Playwright (1.66.1, tests in `e2e/`, mocked backend), upgrading (move the submodule to a tag, rerun `init`, `pnpm install`, open a PR), use beside other guardrails repos, and that private repos on GitHub Free get warnings only. Link to `docs/`.
- [ ] **Step 2: Write `CLAUDE.md`** for work on this repo: the test command, that the glossary is at `docs/GLOSSARY.md`, and the Global Constraints on secrets and built-ins.
- [ ] **Step 3: Update `docs/BRIEF.md`** with this plan's "Decisions this plan adds to the spec".
- [ ] **Step 4: Follow the README literally** in an empty temp repo, using the pushed branch as the submodule. Expected: `verify full` exits 0.
- [ ] **Step 5: Run the full test suite, commit** `docs: add README and release notes`, and leave the PR for the owner to merge. After the merge, tag `v0.1.0`.
