// Applies the GitHub settings that enforce verification. Run by a repository admin; safe to run again.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const RULESET = 'guardrails'; // shared by every guardrails repo in the project
const CHECKS = ['verify-nextjs', 'dependency-review-nextjs'];
const GITHUB_ACTIONS = 15368; // only GitHub Actions may report these checks

function buildRuleset(existing) {
  const requiredBefore = existing?.rules.find((rule) => rule.type === 'required_status_checks')?.parameters;
  const required = new Map(requiredBefore?.required_status_checks.map((check) => [check.context, check]));
  for (const context of CHECKS) required.set(context, { context, integration_id: GITHUB_ACTIONS });

  const rules = [
    { type: 'deletion' },
    { type: 'non_fast_forward' },
    {
      type: 'pull_request',
      parameters: {
        // Agents use the owner's account, and GitHub does not let authors approve their own PRs.
        required_approving_review_count: 0,
        require_code_owner_review: false,
        dismiss_stale_reviews_on_push: false,
        require_last_push_approval: false,
        required_review_thread_resolution: false,
      },
    },
    {
      type: 'required_status_checks',
      parameters: {
        strict_required_status_checks_policy: false,
        required_status_checks: [...required.values()].sort((a, b) => (a.context < b.context ? -1 : 1)),
      },
    },
  ];
  const ours = new Set(rules.map((rule) => rule.type));
  const extra = existing?.rules.filter((rule) => !ours.has(rule.type)) ?? [];
  return {
    name: RULESET,
    target: 'branch',
    enforcement: 'active',
    bypass_actors: [],
    conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
    rules: [...rules, ...extra],
  };
}

async function applyRuleset(repo, gh) {
  const rulesets = await gh('GET', `repos/${repo}/rulesets?includes_parents=false&per_page=100`);
  const id = rulesets.find((ruleset) => ruleset.name === RULESET)?.id;
  if (!id) return gh('POST', `repos/${repo}/rulesets`, buildRuleset());
  const existing = await gh('GET', `repos/${repo}/rulesets/${id}`);
  return gh('PUT', `repos/${repo}/rulesets/${id}`, buildRuleset(existing));
}

export async function protect({ repo, gh }) {
  const { permissions } = await gh('GET', `repos/${repo}`);
  if (!permissions?.admin) throw new Error(`You need admin rights on ${repo} to change its settings.`);

  const steps = {
    'Merge rules': () => applyRuleset(repo, gh),
    'Secret scanning and push protection': () =>
      gh('PATCH', `repos/${repo}`, {
        security_and_analysis: {
          secret_scanning: { status: 'enabled' },
          secret_scanning_push_protection: { status: 'enabled' },
        },
      }),
    'Dependabot alerts': () => gh('PUT', `repos/${repo}/vulnerability-alerts`),
    'CodeQL (needs code on the default branch; push the app, then run this again)': () =>
      gh('PATCH', `repos/${repo}/code-scanning/default-setup`, { state: 'configured' }),
  };
  const failures = [];
  for (const [name, apply] of Object.entries(steps)) {
    try {
      await apply();
    } catch (error) {
      failures.push(`${name}: ${error.message}`);
    }
  }
  return { failures };
}

function runGh(args, input) {
  const { status, stdout, stderr, error } = spawnSync('gh', args, {
    cwd: join(import.meta.dirname, '../..'),
    encoding: 'utf8',
    input,
  });
  if (error?.code === 'ENOENT') throw new Error('The GitHub CLI is not installed. See https://cli.github.com');
  if (status !== 0) throw new Error(stderr.trim() || `gh ${args.join(' ')} failed`);
  return stdout;
}

async function callApi(method, path, body) {
  const input = body && JSON.stringify(body);
  const stdout = runGh(['api', '--method', method, path, ...(input ? ['--input', '-'] : [])], input);
  return stdout ? JSON.parse(stdout) : {};
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const repo = runGh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']).trim();
    const { failures } = await protect({ repo, gh: callApi });
    for (const failure of failures) console.error(`FAILED  ${failure}`);
    if (failures.length === 0) console.log(`${repo} is protected.`);
    process.exitCode = failures.length ? 1 : 0;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
