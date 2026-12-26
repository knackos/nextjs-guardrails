# Next.js Guardrails

Shared verification for Next.js and React frontends built by coding agents. It exists to stop agents that cut corners, not agents that actively attack the checks.

## Language

### Projects

**Guardrails**:
A shared set of **Checks** and rules for one technology stack, which a **Consuming Project** includes at a pinned version. A project can include several side by side, such as one for its frontend and one for its Go backend.
_Avoid_: Toolkit, template, boilerplate

**Consuming Project**:
A repository that includes one or more **Guardrails**.
_Avoid_: Client, host project, downstream

**Frontend App**:
The one Next.js or React application in a **Consuming Project** that these **Guardrails** verify.
_Avoid_: Client, web app, package

### Verification

**Check**:
One named verification with a single result: passed, failed or **Skipped**.
_Avoid_: Step, job, task

**Fast Verification**:
The subset of **Checks** quick enough to run before every commit.
_Avoid_: Pre-commit checks, quick mode

**Full Verification**:
Every **Check**, and the standard a change must meet before it is merged.
_Avoid_: CI checks

**Skipped**:
The result of an optional **Check** that does not apply to a **Consuming Project**. A **Check** that should have run but could not is failed, not skipped.
_Avoid_: Ignored, not run

### Exceptions

**Local Override**:
A **Consuming Project**'s project-wide relaxation of a shared rule, recorded in a **Protected File**.
_Avoid_: Exemption, custom config

**Inline Escape**:
A suppression of one specific rule at one place in the source, with a written reason.
_Avoid_: Disable comment, ignore

**Protected File**:
A file in a **Consuming Project** that can weaken verification, so an agent asks the owner before changing it.
_Avoid_: Locked file, owned file
