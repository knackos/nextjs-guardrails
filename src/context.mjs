import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { parseEnv } from 'node:util';

export const SETTINGS_FILE = 'nextjs-guardrails.json';
export const APP_TYPES = ['next', 'react'];

export class SettingsError extends Error {}

export class MissingToolError extends Error {
  constructor(tool) {
    super(`${tool} is not installed; run pnpm install`);
  }
}

export function parseSettings(text, projectRoot) {
  let settings;
  try {
    settings = JSON.parse(text);
  } catch (error) {
    throw new SettingsError(`${SETTINGS_FILE} is not valid JSON: ${error.message}`);
  }
  const { app, type } = settings ?? {};
  if (!APP_TYPES.includes(type)) {
    throw new SettingsError(`${SETTINGS_FILE}: "type" must be next or react`);
  }
  if (typeof app !== 'string' || relative(projectRoot, resolve(projectRoot, app)).startsWith('..')) {
    throw new SettingsError(`${SETTINGS_FILE}: "app" must be a folder inside the project`);
  }
  return { app, type };
}

function run(bin, args, { cwd, env, capture }) {
  return new Promise((done, fail) => {
    const child = spawn(bin, args, { cwd, env, stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'] });
    let stdout = '';
    child.stdout?.setEncoding('utf8').on('data', (chunk) => (stdout += chunk));
    child.on('error', (error) => fail(error.code === 'ENOENT' ? new MissingToolError(basename(bin)) : error));
    child.on('close', (code) => done({ code: code ?? 1, stdout }));
  });
}

export function loadContext({ guardrailsRoot, mode, staged }) {
  const projectRoot = dirname(guardrailsRoot);
  const settingsPath = join(projectRoot, SETTINGS_FILE);
  if (!existsSync(settingsPath)) {
    throw new SettingsError(`${SETTINGS_FILE} not found in ${projectRoot}. Run nextjs-guardrails/bin/init first.`);
  }
  const { app, type } = parseSettings(readFileSync(settingsPath, 'utf8'), projectRoot);
  const appDir = resolve(projectRoot, app);
  if (!existsSync(appDir)) {
    throw new SettingsError(`${SETTINGS_FILE}: the app folder "${app}" does not exist`);
  }

  // Placeholders win over the shell, so the result does not depend on the machine.
  const envFile = join(appDir, 'verify.env');
  const placeholders = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
  const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', ...placeholders };

  return {
    projectRoot,
    guardrailsRoot,
    appDir,
    type,
    mode,
    staged,
    env,
    ci: process.env.CI === 'true',
    guardrailsBin: (name) => join(guardrailsRoot, 'node_modules/.bin', name),
    appBin: (name) => join(appDir, 'node_modules/.bin', name),
    exec: (bin, args, { cwd = appDir, capture = false } = {}) => run(bin, args, { cwd, env, capture }),
  };
}
