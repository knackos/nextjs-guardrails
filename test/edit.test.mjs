import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { addToYamlList, addToYamlMap, EditError, replaceSection } from '../src/edit.mjs';

const HOOK = 'nextjs-guardrails/hooks/lefthook.yml';

describe('addToYamlList', () => {
  const yaml = '# keep me\nextends:\n    - go-guardrails/hooks/lefthook.yml\n\npre-push:\n  parallel: true\n';
  const added =
    '# keep me\nextends:\n    - go-guardrails/hooks/lefthook.yml\n    - nextjs-guardrails/hooks/lefthook.yml\n\npre-push:\n  parallel: true\n';

  test('appends with the existing indentation and leaves the rest alone', () => {
    assert.equal(addToYamlList(yaml, 'extends', HOOK), added);
  });
  test('is idempotent', () => {
    assert.equal(addToYamlList(added, 'extends', HOOK), added);
  });
  test('creates the list in an empty file', () => {
    assert.equal(addToYamlList('', 'packages', 'frontend'), 'packages:\n  - frontend\n');
  });
  test('creates the list after other content, even without a final newline', () => {
    assert.equal(addToYamlList('a: 1', 'packages', 'frontend'), 'a: 1\npackages:\n  - frontend\n');
  });
  test('recognises quoted and commented items', () => {
    for (const item of ['"frontend"', "'frontend'", 'frontend # the app']) {
      const text = `packages:\n  - ${item}\n`;
      assert.equal(addToYamlList(text, 'packages', 'frontend'), text);
    }
  });
  test('supports items without indentation', () => {
    assert.equal(addToYamlList('packages:\n- a\nb: 1\n', 'packages', 'c'), 'packages:\n- a\n- c\nb: 1\n');
  });
  test('ignores a nested key with the same name', () => {
    assert.equal(
      addToYamlList('x:\n  packages:\n    - a\n', 'packages', 'b'),
      'x:\n  packages:\n    - a\npackages:\n  - b\n',
    );
  });
  test('keeps CRLF line endings', () => {
    assert.equal(addToYamlList('packages:\r\n  - a\r\n', 'packages', 'b'), 'packages:\r\n  - a\r\n  - b\r\n');
  });
  test('refuses an inline list', () => {
    assert.throws(() => addToYamlList('extends: [a.yml]\n', 'extends', 'b.yml'), EditError);
  });
});

describe('addToYamlMap', () => {
  test('keeps an existing entry', () => {
    const text = 'allowBuilds:\n  sharp: true\n';
    assert.equal(addToYamlMap(text, 'allowBuilds', 'sharp', 'false'), text);
  });
  test('adds a new entry after the others', () => {
    assert.equal(
      addToYamlMap('allowBuilds:\n  sharp: true\nb: 1\n', 'allowBuilds', 'lefthook', 'false'),
      'allowBuilds:\n  sharp: true\n  lefthook: false\nb: 1\n',
    );
  });
  test('recognises a quoted name', () => {
    const text = "allowBuilds:\n  '@swc/core': true\n";
    assert.equal(addToYamlMap(text, 'allowBuilds', '@swc/core', 'false'), text);
  });
  test('refuses an inline map', () => {
    assert.throws(() => addToYamlMap('allowBuilds: {}\n', 'allowBuilds', 'a', 'false'), EditError);
  });
});

describe('replaceSection', () => {
  const section = '<!-- BEGIN:nextjs-guardrails -->\n\nnew\n\n<!-- END:nextjs-guardrails -->\n';

  test('creates, appends and replaces', () => {
    assert.equal(replaceSection('', 'nextjs-guardrails', 'new'), section);
    assert.equal(replaceSection('# Title\n', 'nextjs-guardrails', 'new'), `# Title\n\n${section}`);
    const before = '# Title  \n\n<!-- BEGIN:nextjs-guardrails -->\nold\n<!-- END:nextjs-guardrails -->\n\n  after';
    assert.equal(replaceSection(before, 'nextjs-guardrails', 'new'), `# Title  \n\n${section}\n  after`);
  });
  test('is idempotent and leaves other sections alone', () => {
    const other = '<!-- BEGIN:go-guardrails -->\ngo\n<!-- END:go-guardrails -->\n';
    const once = replaceSection(other, 'nextjs-guardrails', 'new');
    assert.ok(once.startsWith(other));
    assert.equal(replaceSection(once, 'nextjs-guardrails', 'new'), once);
  });
  test('refuses a section that never ends', () => {
    assert.throws(() => replaceSection('<!-- BEGIN:nextjs-guardrails -->\n', 'nextjs-guardrails', 'new'), EditError);
  });
});
