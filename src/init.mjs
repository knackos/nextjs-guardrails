// Sets up a consuming project. Safe to run again: it works out every change first,
// stops if one would overwrite something customised, and only then writes.
// Uses only Node built-ins, because it runs before `pnpm install`.
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { APP_TYPES, parseSettings, SETTINGS_FILE, SettingsError } from './context.mjs';
import { addToYamlList, addToYamlMap, EditError, replaceSection } from './edit.mjs';

const USAGE = 'Usage: init [--app <folder>] [--type next|react] [--force]';
const TYPESCRIPT = '6.0.3';
const VITEST = '5.1.2';
const NODE_TYPES = '^24';
const REPLACED_TOOLS = ['eslint', 'eslint-config-next', 'oxlint'];
const NO_BUILD_SCRIPTS = ['sharp', 'unrs-resolver', 'lefthook'];
const LEFTHOOK_ENTRY = 'nextjs-guardrails/hooks/lefthook.yml';

const guardrailsRoot = join(import.meta.dirname, '..');
const projectRoot = dirname(guardrailsRoot);

const readIfPresent = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : undefined);
const template = (name) => readFileSync(join(guardrailsRoot, 'templates', name), 'utf8');
const toJson = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** Planned changes, keyed by path relative to the project root. `null` means delete. */
class Plan {
  changes = new Map();
  conflicts = [];

  constructor(force) {
    this.force = force;
  }

  read(path) {
    return this.changes.has(path) ? (this.changes.get(path) ?? undefined) : readIfPresent(join(projectRoot, path));
  }

  set(path, text) {
    if (this.read(path) !== (text ?? undefined)) this.changes.set(path, text);
  }

  /** Replaces a file only if it is missing, untouched, or `--force` was given. */
  replace(path, text, isUntouched) {
    const current = this.read(path);
    if (current === undefined || current === text || isUntouched(current) || this.force) this.set(path, text);
    else this.conflicts.push({ path, text });
  }

  apply() {
    for (const [path, text] of this.changes) {
      const target = join(projectRoot, path);
      if (text === null) {
        rmSync(target);
        console.log(`deleted ${path}`);
      } else {
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, text);
        console.log(`wrote ${path}`);
      }
    }
  }
}

async function ask(question) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await terminal.question(question)).trim();
  } finally {
    terminal.close();
  }
}

async function chooseSettings(options) {
  const saved = readIfPresent(join(projectRoot, SETTINGS_FILE));
  const previous = saved ? parseSettings(saved, projectRoot) : {};
  const interactive = process.stdin.isTTY;

  let app = options.app ?? previous.app;
  if (!app && interactive) app = await ask('Folder of the frontend app (for example "frontend", or "."): ');
  if (!app) throw new SettingsError(`Missing --app, the folder of the frontend app.\n${USAGE}`);
  app = posix.normalize(app.replaceAll('\\', '/')).replace(/(.)\/$/, '$1');

  const manifest = readIfPresent(join(projectRoot, app, 'package.json'));
  if (!manifest) throw new SettingsError(`${app}/package.json not found. Create the app first.`);

  let type = options.type ?? previous.type ?? detectType(JSON.parse(manifest));
  if (!type && interactive) type = await ask(`App type (${APP_TYPES.join(' or ')}): `);
  if (!type) throw new SettingsError(`Missing --type, because it cannot be detected.\n${USAGE}`);

  const settings = parseSettings(JSON.stringify({ app, type }), projectRoot);
  return { ...settings, isFirstRun: !saved };
}

function detectType({ dependencies = {}, devDependencies = {} }) {
  const all = { ...dependencies, ...devDependencies };
  if (all.next) return 'next';
  if (all.vite) return 'react';
  return undefined;
}

function planWorkspace(plan, app, inApp) {
  let text = plan.read('pnpm-workspace.yaml') ?? '';
  if (app !== '.') {
    text = addToYamlList(text, 'packages', app);

    // A nested workspace file would cut the app off from the project's workspace.
    const nested = plan.read(inApp('pnpm-workspace.yaml'));
    if (nested !== undefined) {
      const lines = nested.split(/\r?\n/).filter((line) => line.trim() && !line.trim().startsWith('#'));
      const entries = lines.slice(1).map((line) => line.match(/^\s+["']?([^"':]+)["']?:\s*(true|false)\s*$/));
      if (lines[0] !== 'allowBuilds:' || entries.includes(null)) {
        throw new EditError(`move the settings in ${inApp('pnpm-workspace.yaml')} to the root one, then delete it`);
      }
      for (const [, name, value] of entries) text = addToYamlMap(text, 'allowBuilds', name, value);
      plan.set(inApp('pnpm-workspace.yaml'), null);
    }
    if (plan.read(inApp('pnpm-lock.yaml')) !== undefined) plan.set(inApp('pnpm-lock.yaml'), null);
  }
  text = addToYamlList(text, 'packages', 'nextjs-guardrails');
  for (const name of NO_BUILD_SCRIPTS) text = addToYamlMap(text, 'allowBuilds', name, 'false');
  plan.set('pnpm-workspace.yaml', text);
}

function planManifest(plan, path, guardrails) {
  const original = JSON.parse(plan.read(path));
  const manifest = structuredClone(original);
  manifest.scripts = { ...manifest.scripts, lint: `${guardrails}/bin/verify fast` };

  const dev = (manifest.devDependencies ??= {});
  for (const name of REPLACED_TOOLS) {
    delete dev[name];
    delete manifest.dependencies?.[name];
  }
  if (!/^~?6\.0\./.test(dev.typescript ?? '')) dev.typescript = TYPESCRIPT;
  dev['@types/node'] = NODE_TYPES;
  dev.vitest ??= VITEST;

  if (isDeepStrictEqual(manifest, original)) return;
  manifest.devDependencies = Object.fromEntries(Object.entries(dev).sort(([a], [b]) => (a < b ? -1 : 1)));
  plan.set(path, toJson(manifest));
}

function planConfigs(plan, type, inApp, guardrails) {
  const fill = (name) => template(name).replaceAll('{{guardrails}}', guardrails);
  // A config that builds on ours is a local override, so it stays.
  const buildsOnOurs = (path) => plan.read(path)?.includes('nextjs-guardrails/configs/') ?? false;
  const isDefault = (name) => (text) => text === readIfPresent(join(guardrailsRoot, 'templates/defaults', type, name));

  if (!buildsOnOurs(inApp('eslint.config.mjs'))) {
    plan.replace(inApp('eslint.config.mjs'), fill(`${type}/eslint.config.mjs`), isDefault('eslint.config.mjs'));
  }
  if (!buildsOnOurs(inApp('prettier.config.mjs'))) {
    plan.replace(inApp('prettier.config.mjs'), fill('prettier.config.mjs'), () => false);
  }
  if (!buildsOnOurs(inApp('tsconfig.json'))) {
    planTsconfig(plan, type, inApp('tsconfig.json'), fill(`${type}/tsconfig.json`), isDefault('tsconfig.json'));
  }
  const unused = type === 'react' ? ['tsconfig.app.json', 'tsconfig.node.json', '.oxlintrc.json'] : [];
  for (const name of unused) {
    if (plan.read(inApp(name)) !== undefined) plan.replace(inApp(name), null, isDefault(name));
  }
}

function planTsconfig(plan, type, path, text, isDefault) {
  if (type === 'react') return plan.replace(path, text, isDefault);

  // Next.js writes the chosen import alias here, so it does not count as a customisation.
  const withoutPaths = (json) => {
    const { paths, ...compilerOptions } = json.compilerOptions ?? {};
    return { ...json, compilerOptions };
  };
  const parse = (json) => {
    try {
      return JSON.parse(json);
    } catch {
      return undefined; // it has comments, so someone edited it
    }
  };
  const current = parse(plan.read(path) ?? '');
  const untouched = parse(template('defaults/next/tsconfig.json'));
  const isUntouched = () => current && isDeepStrictEqual(withoutPaths(current), withoutPaths(untouched));

  const paths = current?.compilerOptions?.paths;
  if (!current || isDeepStrictEqual(paths, untouched.compilerOptions.paths))
    return plan.replace(path, text, isUntouched);
  const wanted = JSON.parse(text);
  if (paths) wanted.compilerOptions.paths = paths;
  else delete wanted.compilerOptions.paths;
  plan.replace(path, toJson(wanted), isUntouched);
}

function hasTests(appDir) {
  const ignored = /^(node_modules|\.next|dist|e2e|[^/]*-guardrails)$/;
  return globSync('**/*.{test,spec}.{ts,tsx,js,jsx,mts,mjs}', {
    cwd: appDir,
    exclude: (path) => ignored.test(path),
  }).length;
}

function planProject(plan, { app, type }) {
  const appDir = resolve(projectRoot, app);
  const inApp = (name) => posix.join(app, name);
  const up = relative(appDir, projectRoot).replaceAll('\\', '/');
  const guardrails = `${up || '.'}/nextjs-guardrails`;

  planWorkspace(plan, app, inApp);
  planManifest(plan, inApp('package.json'), guardrails);
  planConfigs(plan, type, inApp, guardrails);

  if (plan.read(inApp('verify.env')) === undefined) plan.set(inApp('verify.env'), template('verify.env'));
  if (!hasTests(appDir)) plan.set(inApp('tests/starter.test.ts'), template('starter.test.ts'));

  const gitignore = plan.read('.gitignore') ?? '';
  if (!/^\/?node_modules\/?\s*$/m.test(gitignore)) {
    plan.set('.gitignore', `${gitignore}${gitignore && !gitignore.endsWith('\n') ? '\n' : ''}node_modules/\n`);
  }
  const lefthook = plan.read('lefthook.yml') ?? 'assert_lefthook_installed: true\n';
  plan.set('lefthook.yml', addToYamlList(lefthook, 'extends', LEFTHOOK_ENTRY));
  plan.set('.github/workflows/verify-nextjs.yml', template('verify-nextjs.yml'));
  plan.set('CLAUDE.md', replaceSection(plan.read('CLAUDE.md') ?? '', 'nextjs-guardrails', template('CLAUDE.md')));
  if (!plan.read(SETTINGS_FILE)) plan.set(SETTINGS_FILE, toJson({ app, type }));
  else if (!isDeepStrictEqual(JSON.parse(plan.read(SETTINGS_FILE)), { app, type })) {
    plan.set(SETTINGS_FILE, toJson({ app, type }));
  }
}

function showConflicts(conflicts) {
  const folder = mkdtempSync(join(tmpdir(), 'guardrails-diff-'));
  for (const { path, text } of conflicts) {
    if (text === null) {
      console.error(`\n${path} has been customised, and init would delete it.`);
      continue;
    }
    console.error(`\n${path} has been customised. init would change it like this:`);
    const wanted = join(folder, 'wanted');
    writeFileSync(wanted, text);
    const args = ['diff', '--no-index', '--no-color', '--', join(projectRoot, path), wanted];
    console.error(spawnSync('git', args, { encoding: 'utf8' }).stdout.split('\n').slice(4).join('\n'));
  }
  rmSync(folder, { recursive: true });
  console.error(
    '\nNothing was changed. Move your changes aside, or run init again with --force to replace these files.',
  );
}

function mustRun(command, args, cwd) {
  const { status, error } = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (error || status !== 0) throw new SettingsError(`${command} ${args.join(' ')} failed`);
}

async function main() {
  const { values: options } = parseArgs({
    options: { app: { type: 'string' }, type: { type: 'string' }, force: { type: 'boolean', default: false } },
  });
  if (!existsSync(join(projectRoot, '.git'))) {
    throw new SettingsError(`${projectRoot} is not a Git repository. Run git init first.`);
  }

  const settings = await chooseSettings(options);
  const plan = new Plan(options.force);
  planProject(plan, settings);
  if (plan.conflicts.length > 0) {
    showConflicts(plan.conflicts);
    process.exitCode = 1;
    return;
  }
  plan.apply();

  mustRun('pnpm', ['install', '--no-frozen-lockfile'], projectRoot); // also installs the Git hooks
  if (settings.isFirstRun) {
    const prettier = join(guardrailsRoot, 'node_modules/.bin/prettier');
    const files = ['--config', 'prettier.config.mjs', '.', '!*-guardrails/**', '!pnpm-lock.yaml'];
    mustRun(prettier, ['--write', '--log-level', 'warn', ...files], resolve(projectRoot, settings.app));
  }
  console.log('\nDone. Check the changes, then run ./nextjs-guardrails/bin/verify');
}

try {
  await main();
} catch (error) {
  const isUsage = error.code?.startsWith?.('ERR_PARSE_ARGS');
  if (!isUsage && !(error instanceof SettingsError) && !(error instanceof EditError)) throw error;
  console.error(isUsage ? `${error.message}\n${USAGE}` : error.message);
  process.exitCode = isUsage ? 2 : 1;
}
