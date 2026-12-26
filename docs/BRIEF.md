# Project brief: nextjs-guardrails

## Goal
Shared verification and guardrails for Next.js and React frontends built by an agentic
software factory. Each project includes this repo as a git submodule at
`nextjs-guardrails/`. Terms are defined in [GLOSSARY.md](GLOSSARY.md).

The guardrails target agents that cut corners, not agents that actively attack the checks.

## Principle
Pre-commit hooks, CI and agents all run the same entry point:
`nextjs-guardrails/bin/verify [fast|full]`. It runs every check, prints a summary
(passed, failed, skipped) and exits non-zero if anything failed. Without an argument it runs
`full`.

## Scope of v1
- One frontend app per repo, in any folder: `next` (Next.js 16, App Router) or `react` (Vite).
- New projects only, using pnpm.
- TypeScript 6.0.3, until `typescript-eslint` supports 7.
- Public repos. GitHub Free does not enforce branch protection on private ones, so there CI
  can only warn.
- Works beside other guardrails submodules, such as `java-guardrails` or `go-guardrails`.
  See [ADR 0001](adr/0001-one-guardrails-repo-per-stack.md).

Out of scope: backend checks, several frontend apps in one repo, npm or yarn, coverage
thresholds, automated submodule update PRs, and end-to-end tests against a real backend.

## Checks
| Check       | Tool                                       | fast | full |
|-------------|--------------------------------------------|:----:|:----:|
| Formatting  | Prettier                                   | yes  | yes  |
| Linting     | ESLint (flat config, security rules)       | yes  | yes  |
| Secrets     | Gitleaks (whole repo)                      | yes  | yes  |
| Types       | `tsc --noEmit`                             | no   | yes  |
| Unit tests  | Vitest                                     | no   | yes  |
| Build       | `next build` or `vite build`               | no   | yes  |
| End-to-end  | Playwright, mocked backend (if configured) | no   | yes  |

- `fast` checks the whole app. The pre-commit hook passes `--staged` to check only staged
  files. No mode rewrites files.
- `full` in CI also scans the Git history for secrets.
- All checks except Gitleaks touch only the frontend folder.
- A missing tool or no unit tests is a failure. Only Playwright can be skipped, when it is
  not configured. If it is configured but has no tests, it fails.
- The build must pass using only committed placeholder values, kept in `<app>/verify.env`
  because Next.js projects gitignore `.env*`.
- The secret scan covers every file that could be committed, so gitignored files such as
  `.env.local` are left out. `gitleaks:allow` comments are ignored, because they give no reason.

GitHub adds these on each project, separately from `verify`:

| Risk                       | GitHub feature                                 |
|----------------------------|------------------------------------------------|
| Insecure source code       | CodeQL                                         |
| Newly added vulnerable packages | Dependency review on PRs                  |
| Vulnerabilities found later | Dependabot alerts                             |
| Leaked secrets             | Secret scanning and push protection            |

Semgrep and OSV-Scanner were considered and left out, because CodeQL and dependency review
cover the same risks with nothing to install.

## Strictness
- Lint warnings fail. Type-aware lint rules are on.
- TypeScript uses `strict` and `noUncheckedIndexedAccess`, and avoids options deprecated in 6.0.
- A project can relax a shared rule only in its own protected config.
- An inline escape must name a specific rule and give a reason. Bare ones fail linting.

## Layout
    bin/verify            entry point
    bin/init              sets up a consuming project (safe to re-run)
    bin/protect           applies GitHub settings, run once per project by an admin
    configs/              eslint, prettier, tsconfig, gitleaks
    hooks/lefthook.yml    pre-commit, calls `verify fast --staged`
    actions/verify/       composite GitHub Action, calls `verify full`
    templates/            caller workflow, CLAUDE.md section
    test/                 clean `next` and `react` apps, plus one violation per check
    mise.toml, mise.lock  pin Node, pnpm and Gitleaks
    package.json          pins Prettier, ESLint and its plugins, Lefthook
    README.md             what this is, how to install and use it
    LICENSE               MIT

## Tools and versions
- mise must be installed first on every machine. It supplies Node, pnpm and Gitleaks.
- This repo owns the versions of Prettier, ESLint, its plugins and Lefthook.
- The app owns TypeScript, Vitest and Playwright. `init` adds the recommended versions, and
  `verify` fails if TypeScript is outside the supported range.

## Consuming project
    git submodule add https://github.com/knackos/nextjs-guardrails.git nextjs-guardrails
    ./nextjs-guardrails/bin/init

`init`:
- asks for the frontend folder and type, and saves them in `nextjs-guardrails.json`
- adds the app and `nextjs-guardrails` to the pnpm workspace at the repo root
- writes thin config files that extend `nextjs-guardrails/configs`
- adds a starter unit test if there are none
- adds its own entry to `lefthook.yml` and installs the hooks
- adds the workflow, and its own marked section in CLAUDE.md

It replaces untouched framework defaults. If a file has been customised, it stops and shows
the difference unless run with `--force`. A config that builds on the shared one is left alone. It never changes another guardrails repo's entries.

**Updates:** this repo publishes tagged releases with a changelog. Projects stay on their
pinned commit and upgrade through a PR that moves the submodule.

## CI
Workflow files inside a submodule are not picked up by GitHub, so each project gets
`.github/workflows/verify-nextjs.yml`. It checks out with `submodules: true` and full
history, and runs `uses: ./nextjs-guardrails/actions/verify`. On PRs it also runs dependency
review. It runs on every PR, including backend-only ones, so the required check always reports.

Do not use `submodules: recursive`: projects do not need this repo's nested `agent-skills`.

## Protection against bypass
- `bin/protect` turns on branch protection, CodeQL, secret scanning, push protection and
  Dependabot alerts. It adds the `verify-nextjs` and dependency review checks as required
  without removing others.
- A PR with a failing required check cannot be merged. Nobody can bypass this, admins included.
- Agents use the owner's GitHub account, and GitHub does not let authors approve their own PRs.
  Required approvals and CODEOWNERS therefore cannot be used.
- Protected files are the ones that can weaken verification: `nextjs-guardrails` (the submodule
  pointer), `.gitmodules`, `.github/`, the saved frontend settings, and the lint, format,
  TypeScript, test, secret-scanning and hook config.
- CLAUDE.md tells agents to run `verify full` before finishing, to leave merging to the owner, to
  ask before changing a protected file, never to disable rules or use `--no-verify`, and to give
  every Server Action and route handler an authorisation test or a comment saying it is
  intentionally public. This is guidance. Only the required checks are enforced.

## Done when
- `verify full` passes on the clean `next` and `react` apps.
- For each deliberate violation, the expected check fails, not just any check.
- `init` works on a freshly created Next.js app and a fresh Vite React app, and running it
  again changes nothing.
- `init` leaves another guardrails repo's hook and CLAUDE.md entries intact.
- This repo's own CI runs the composite action on a sample project on GitHub, and it passes.

`bin/protect` is tested against a simulated GitHub. Its first real run is in the first
consuming project.
