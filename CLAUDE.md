# Working on nextjs-guardrails

- Run the tests with `mise exec -- node --test --test-concurrency=4 'test/**/*.test.mjs'`. They build real projects in a temporary folder.
- Check formatting and linting with `mise exec -- pnpm run check`. Run `mise exec -- pnpm install --ignore-scripts` once first.
- Terms are defined in `docs/GLOSSARY.md` (not at the root), the design in `docs/BRIEF.md`, and decisions in `docs/adr/`.
- `src/init.mjs`, `src/edit.mjs` and `src/protect.mjs` use only Node built-ins. `init` runs before any package is installed.
- This repo is public. Never commit a secret or a realistic fake one. Tests generate them at run time.
- A new or changed check needs a violation in `test/` that makes exactly that check fail.
- After changing a dependency, run `mise exec -- node test/update-fixture-locks.mjs`.
- `test/fixtures/` must match what `init` writes, and `test/init.test.mjs` checks that.
- Leave merging pull requests to the owner.
