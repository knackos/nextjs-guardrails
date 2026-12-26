# One guardrails repo per stack, side by side

A consuming project may pair a Next.js or React frontend with a Java (Quarkus) or Go backend. We keep this repo frontend-only and expect separate repos such as `java-guardrails` and `go-guardrails`, each added as its own submodule, so each stack's rules can change and be released independently.

## Considered Options

- **One general `guardrails` repo** with a `custom` app type whose commands the project supplies. Rejected because it ties unrelated stacks to one release and leaves backend rules up to each project.

## Consequences

- No guardrails repo may assume it is the only one. Each uses its own folder, required check and tool versions, and changes only its own entries in shared files.
- Repo-wide checks such as Gitleaks may run more than once in a mixed project. We accept that so each guardrails repo stays complete by itself.
