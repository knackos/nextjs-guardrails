# nextjs-guardrails

Shared checks for Next.js and React (Vite) projects built by coding agents. You add this repo to a project as a Git submodule. The pre-commit hook, CI and the agents then all run the same command:

```bash
./nextjs-guardrails/bin/verify [fast|full]
```

`fast` takes a few seconds and runs before every commit. `full` is the default, and a pull request must pass it before it can be merged.

## Requirements

- A **public** GitHub repository. On GitHub Free, private repositories cannot block a merge, so there the checks only warn.
- A new Next.js 16 (App Router) or Vite React app that uses pnpm. One frontend app per repository, in any folder.
- [mise](https://mise.jdx.dev), which installs the right versions of Node, pnpm and Gitleaks:

  ```bash
  curl https://mise.run | sh
  echo 'eval "$(~/.local/bin/mise activate bash)"' >> ~/.bashrc
  ```

- pnpm, for your own commands such as `pnpm install`. If you have none: `mise use -g pnpm@12.31.0`

## Add it to a project

Run these from the root of the project's Git repository. This example uses an app in `frontend/`:

```bash
git submodule add https://github.com/knackos/nextjs-guardrails.git nextjs-guardrails
./nextjs-guardrails/bin/init --app frontend
./nextjs-guardrails/bin/verify
```

`init` writes the configuration, the Git hook, the GitHub workflow and a section in `CLAUDE.md`. If you have customised a file it needs to replace, it shows the difference and changes nothing. Use `--force` to replace those files anyway.

Commit and push to `main`. Then turn on the GitHub settings, once per project. This needs the [GitHub CLI](https://cli.github.com) and admin rights:

```bash
./nextjs-guardrails/bin/protect
```

From then on, changes reach `main` only through a pull request with passing checks. That applies to admins too. `protect` also turns on CodeQL, secret scanning, push protection and Dependabot alerts.

After cloning a project, run `git submodule update --init nextjs-guardrails`, then `pnpm install`, which also installs the Git hook.

## What it checks

| Check     | What fails                                                                   | fast | full |
| --------- | ---------------------------------------------------------------------------- | :--: | :--: |
| `format`  | Code that Prettier would change                                              | yes  | yes  |
| `lint`    | Any ESLint error or warning, including the security rules                    | yes  | yes  |
| `secrets` | A secret in any file that could be committed. In CI, also in the Git history | yes  | yes  |
| `types`   | A type error, or TypeScript outside 6.0.x                                    |      | yes  |
| `unit`    | A failing Vitest test, or no tests at all                                    |      | yes  |
| `build`   | A failing `next build` or `vite build`                                       |      | yes  |
| `e2e`     | A failing Playwright test. Skipped if Playwright is not configured           |      | yes  |

Every check runs even if an earlier one fails, and a summary follows. Nothing is rewritten. The hook adds `--staged`, which limits `fast` to staged files.

## Common tasks

**Allow one exception.** Name the rule and give a reason:

```tsx
// eslint-disable-next-line no-restricted-syntax -- sanitised on the server
```

**Change a rule for the whole project.** Add it after the shared rules in the app's `eslint.config.mjs`:

```js
import guardrails from '../nextjs-guardrails/configs/eslint/next.mjs';

const config = [...guardrails(import.meta.dirname), { rules: { 'no-restricted-syntax': 'off' } }];

export default config;
```

**Allow a false alarm in the secret scan.** Add a `.gitleaks.toml` to the project root that starts with `[extend]` and `useDefault = true`, then an `[[allowlists]]` entry. `gitleaks:allow` comments are ignored on purpose.

**Give the build an environment variable.** Add a placeholder to `verify.env` in the app folder. Never put a real secret there.

**Add end-to-end tests.** Install `@playwright/test` 1.66.1, add a `playwright.config.ts` with `testDir: "e2e"`, and mock the backend. Run `pnpm exec playwright install chromium` once on your machine.

**Upgrade.** Move the submodule to a newer tag, run `init` again, and open a pull request:

```bash
git -C nextjs-guardrails fetch --tags
git -C nextjs-guardrails checkout <tag>
./nextjs-guardrails/bin/init
```

## Projects with a Java or Go backend

This repo checks only the frontend, apart from the secret scan, which covers everything. Checks for a backend belong in a separate repo, such as `go-guardrails`, added as another submodule. The two share `lefthook.yml`, `CLAUDE.md` and the merge rules without overwriting each other.

## What is enforced

Only passing checks are enforced. Asking the owner before changing a config and leaving merges to the owner are instructions to the agents, not technical limits. Look for changes to configuration files when you review a pull request.

## More

- [Design](docs/BRIEF.md), [terms](docs/GLOSSARY.md) and [decisions](docs/adr)
- [Changelog](CHANGELOG.md)
- [MIT licence](LICENSE)
