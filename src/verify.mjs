import { join } from 'node:path';
import { checks } from './checks/index.mjs';
import { loadContext, SettingsError } from './context.mjs';
import { formatSummary, runChecks } from './runner.mjs';

const args = process.argv.slice(2);
const staged = args.includes('--staged');
const [mode = 'full', ...extra] = args.filter((arg) => arg !== '--staged');

if (!['fast', 'full'].includes(mode) || extra.length > 0 || (staged && mode === 'full')) {
  console.error('Usage: verify [fast|full] [--staged]\n--staged works only with fast');
  process.exit(2);
}

try {
  const ctx = loadContext({ guardrailsRoot: join(import.meta.dirname, '..'), mode, staged });
  const results = await runChecks(checks, ctx);
  console.log(`\n== Summary\n${formatSummary(results)}`);
  process.exitCode = results.some((result) => result.status === 'failed') ? 1 : 0;
} catch (error) {
  if (!(error instanceof SettingsError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
