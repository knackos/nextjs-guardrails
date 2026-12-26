<!-- BEGIN:nextjs-guardrails -->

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

<!-- END:nextjs-guardrails -->
