import assert from 'node:assert/strict';
import { test } from 'node:test';
import { protect } from '../src/protect.mjs';

const REPO = 'someone/project';

/** A small stand-in for the GitHub API that remembers rulesets. */
function fakeGitHub({ rulesets = [], admin = true, failOn } = {}) {
  const state = { rulesets: structuredClone(rulesets), calls: [] };
  const gh = async (method, path, body) => {
    state.calls.push({ method, path, body });
    if (failOn && path.includes(failOn)) throw new Error(`${failOn} is unavailable`);
    if (method === 'GET' && path === `repos/${REPO}`) return { permissions: { admin } };
    if (method === 'GET' && path.startsWith(`repos/${REPO}/rulesets?`)) {
      return state.rulesets.map(({ id, name }) => ({ id, name }));
    }
    const id = Number(path.match(/rulesets\/(\d+)$/)?.[1]);
    if (method === 'GET' && id) return state.rulesets.find((ruleset) => ruleset.id === id);
    if (method === 'PUT' && id) {
      state.rulesets = state.rulesets.map((ruleset) => (ruleset.id === id ? { id, ...body } : ruleset));
    }
    if (method === 'POST' && path.endsWith('/rulesets')) {
      state.rulesets.push({ id: state.rulesets.length + 1, ...body });
    }
    return {};
  };
  return { state, gh };
}

const rule = (ruleset, type) => ruleset.rules.find((candidate) => candidate.type === type);
const contexts = (ruleset) =>
  rule(ruleset, 'required_status_checks').parameters.required_status_checks.map((check) => check.context);
const writes = (state) => state.calls.filter((call) => call.method !== 'GET');

test('creates a ruleset nobody can bypass', async () => {
  const { state, gh } = fakeGitHub();
  assert.deepEqual(await protect({ repo: REPO, gh }), { failures: [] });
  assert.equal(state.rulesets.length, 1);
  const [ruleset] = state.rulesets;
  assert.equal(ruleset.name, 'guardrails');
  assert.equal(ruleset.enforcement, 'active');
  assert.deepEqual(ruleset.conditions.ref_name.include, ['~DEFAULT_BRANCH']);
  assert.deepEqual(ruleset.bypass_actors, []);
  assert.deepEqual(contexts(ruleset), ['dependency-review-nextjs', 'verify-nextjs']);
  assert.equal(rule(ruleset, 'pull_request').parameters.required_approving_review_count, 0);
  assert.ok(rule(ruleset, 'deletion') && rule(ruleset, 'non_fast_forward'));
  for (const check of rule(ruleset, 'required_status_checks').parameters.required_status_checks) {
    assert.equal(check.integration_id, 15368);
  }
});

test('turns on the security features', async () => {
  const { state, gh } = fakeGitHub();
  await protect({ repo: REPO, gh });
  const find = (path) => writes(state).find((call) => call.path === path);
  assert.deepEqual(find(`repos/${REPO}`).body.security_and_analysis, {
    secret_scanning: { status: 'enabled' },
    secret_scanning_push_protection: { status: 'enabled' },
  });
  assert.equal(find(`repos/${REPO}/vulnerability-alerts`).method, 'PUT');
  assert.deepEqual(find(`repos/${REPO}/code-scanning/default-setup`).body, { state: 'configured' });
});

test("keeps another guardrails repo's checks and the owner's extra rules", async () => {
  const go = { context: 'verify-go', integration_id: 15368 };
  const { state, gh } = fakeGitHub({
    rulesets: [
      { id: 1, name: 'mine', rules: [] },
      {
        id: 2,
        name: 'guardrails',
        rules: [
          { type: 'required_linear_history' },
          { type: 'required_status_checks', parameters: { required_status_checks: [go] } },
        ],
      },
    ],
  });
  await protect({ repo: REPO, gh });
  assert.deepEqual(state.rulesets[0], { id: 1, name: 'mine', rules: [] });
  assert.deepEqual(contexts(state.rulesets[1]), ['dependency-review-nextjs', 'verify-go', 'verify-nextjs']);
  assert.ok(rule(state.rulesets[1], 'required_linear_history'));
});

test('is safe to run twice', async () => {
  const { state, gh } = fakeGitHub();
  await protect({ repo: REPO, gh });
  const once = structuredClone(state.rulesets);
  await protect({ repo: REPO, gh });
  assert.deepEqual(state.rulesets, once);
});

test('stops before any change without admin rights', async () => {
  const { state, gh } = fakeGitHub({ admin: false });
  await assert.rejects(protect({ repo: REPO, gh }), /admin/);
  assert.deepEqual(writes(state), []);
});

test('reports a setting that fails and still applies the others', async () => {
  const { state, gh } = fakeGitHub({ failOn: 'code-scanning' });
  const { failures } = await protect({ repo: REPO, gh });
  assert.equal(failures.length, 1);
  assert.match(failures[0], /CodeQL.*code-scanning is unavailable/);
  assert.equal(state.rulesets.length, 1);
  assert.ok(writes(state).some((call) => call.path.endsWith('vulnerability-alerts')));
});
