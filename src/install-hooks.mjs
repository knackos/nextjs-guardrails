// Runs after every `pnpm install` in a consuming project, through this package's `prepare` script.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const guardrailsRoot = join(import.meta.dirname, '..');
const projectRoot = join(guardrailsRoot, '..');
const isProject = ['.git', 'lefthook.yml'].every((name) => existsSync(join(projectRoot, name)));

if (isProject && !process.env.CI) {
  const lefthook = join(guardrailsRoot, 'node_modules/.bin/lefthook');
  const { status } = spawnSync(lefthook, ['install'], { cwd: projectRoot, stdio: 'inherit' });
  process.exitCode = status ?? 1;
}
