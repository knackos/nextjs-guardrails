// Regenerates the untouched starter apps, and the config files init recognises as unmodified:
//   mise exec -- node test/update-scaffolds.mjs
import { execFileSync } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const NEXT_FLAGS =
  '--ts --app --eslint --no-tailwind --no-src-dir --import-alias @/* --use-pnpm --skip-install --disable-git --yes';
const SCAFFOLDS = {
  next: {
    command: ['create-next-app@16.5.3', 'frontend', ...NEXT_FLAGS.split(' ')],
    defaults: ['eslint.config.mjs', 'tsconfig.json'],
  },
  react: {
    command: ['create-vite@9.4.2', 'frontend', '--template', 'react-ts', '--no-interactive'],
    defaults: ['tsconfig.json', 'tsconfig.app.json', 'tsconfig.node.json', '.oxlintrc.json'],
  },
};

for (const [type, { command, defaults }] of Object.entries(SCAFFOLDS)) {
  const work = await mkdtemp(join(tmpdir(), 'guardrails-scaffold-'));
  execFileSync('npx', ['-y', ...command], { cwd: work, stdio: 'inherit' });
  const scaffold = join(import.meta.dirname, 'scaffolds', type);
  await rm(scaffold, { recursive: true, force: true });
  await cp(join(work, 'frontend'), scaffold, { recursive: true });

  const target = join(import.meta.dirname, '../templates/defaults', type);
  await mkdir(target, { recursive: true });
  for (const file of defaults) await copyFile(join(scaffold, file), join(target, file));
  await rm(work, { recursive: true, force: true });
}
