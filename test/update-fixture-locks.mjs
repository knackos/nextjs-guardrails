// Regenerates each fixture's pnpm-lock.yaml. Run it after changing a dependency:
//   mise exec -- node test/update-fixture-locks.mjs
import { copyFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createProject } from './harness.mjs';

const fixtures = join(import.meta.dirname, 'fixtures');
for (const type of await readdir(fixtures)) {
  const project = await createProject(type, { install: ['--lockfile-only', '--no-frozen-lockfile'] });
  await copyFile(join(project.root, 'pnpm-lock.yaml'), join(fixtures, type, 'pnpm-lock.yaml'));
  await project.remove();
  console.log(`updated ${type}`);
}
