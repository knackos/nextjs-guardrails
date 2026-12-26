import { execFile, spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
export const repo = join(import.meta.dirname, '..');

const { CI, NODE_TEST_CONTEXT, ...cleanEnv } = process.env;
const env = {
  ...cleanEnv,
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

/** Runs a command and resolves with its exit code and combined output. */
export function run(cwd, command, args, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: { ...env, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, output }));
  });
}

async function mustRun(cwd, command, args) {
  const { code, output } = await run(cwd, command, args);
  if (code !== 0) throw new Error(`${command} ${args.join(' ')} exited with ${code}\n${output}`);
  return output;
}

/** Copies the files a consuming project would get from the submodule. */
export async function copyGuardrails(root) {
  const { stdout } = await execFileAsync('git', ['ls-files', '-z', '-co', '--exclude-standard'], { cwd: repo });
  const files = stdout.split('\0').filter((file) => file && !/^(test|docs|\.agent-skills|\.claude)(\/|$)/.test(file));
  for (const file of files) {
    const target = join(root, 'nextjs-guardrails', file);
    await mkdir(dirname(target), { recursive: true });
    await cp(join(repo, file), target);
  }
}

/** A temporary project holding this repo's files and nothing else. */
export async function createEmptyProject() {
  const root = await mkdtemp(join(tmpdir(), 'guardrails-'));
  await copyGuardrails(root);
  return {
    root,
    app: join(root, 'frontend'),
    git: async (...args) => (await mustRun(root, 'git', args)).trim(),
    async write(path, text) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    },
    async commitAll(message = 'test') {
      await mustRun(root, 'git', ['add', '-A']);
      await mustRun(root, 'git', ['commit', '-q', '--no-verify', '-m', message]);
    },
    async reset() {
      await mustRun(root, 'git', ['reset', '-q', '--hard']);
      await mustRun(root, 'git', ['clean', '-qfd']);
    },
    remove: () => rm(root, { recursive: true, force: true }),
  };
}

/** A complete, installed and committed consuming project built from a fixture. */
export async function createProject(type, { install = ['--frozen-lockfile', '--prefer-offline'] } = {}) {
  const project = await createEmptyProject();
  await cp(join(import.meta.dirname, 'fixtures', type), project.root, { recursive: true });
  await mustRun(project.root, 'git', ['init', '-q', '-b', 'main']);
  await project.commitAll('initial');
  await mustRun(project.root, 'pnpm', ['install', ...install]);
  return project;
}

const STATUS = { PASS: 'passed', FAIL: 'failed', SKIP: 'skipped' };

export async function verify(project, ...args) {
  return verifyWith(project, {}, ...args);
}

export async function verifyWith(project, extraEnv, ...args) {
  const { code, output } = await run(project.root, join(project.root, 'nextjs-guardrails/bin/verify'), args, extraEnv);
  const summary = output.split('== Summary')[1] ?? '';
  const results = {};
  for (const [, label, id] of summary.matchAll(/^(PASS|FAIL|SKIP)\s+(\S+)/gm)) results[id] = STATUS[label];
  return { code, output, results };
}

export const failed = (results) => Object.keys(results).filter((id) => results[id] === 'failed');

/** A few identical projects, so independent cases can run in parallel without sharing files. */
export async function createPool(type, size = 3) {
  const projects = await Promise.all(Array.from({ length: size }, () => createProject(type)));
  const free = [...projects];
  const waiting = [];
  return {
    size,
    /** Lends a clean project to `use`, and resets it afterwards. */
    async with(use) {
      const project = free.pop() ?? (await new Promise((resolve) => waiting.push(resolve)));
      try {
        return await use(project);
      } finally {
        await project.reset();
        const next = waiting.shift();
        if (next) next(project);
        else free.push(project);
      }
    },
    remove: () => Promise.all(projects.map((project) => project.remove())),
  };
}
