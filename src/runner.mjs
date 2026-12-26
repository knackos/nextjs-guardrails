const LABELS = { passed: 'PASS', failed: 'FAIL', skipped: 'SKIP' };

export async function runChecks(checks, ctx) {
  const results = [];
  for (const { id, title, modes, run } of checks) {
    if (!modes.includes(ctx.mode)) continue;
    console.log(`\n== ${title}`);
    let result;
    try {
      result = await run(ctx);
    } catch (error) {
      result = { status: 'failed', detail: error.message };
    }
    results.push({ id, title, ...result });
  }
  return results;
}

export function formatSummary(results) {
  return results
    .map(({ id, status, detail }) => `${LABELS[status]}  ${id}${detail ? ` - ${detail}` : ''}`)
    .join('\n');
}
