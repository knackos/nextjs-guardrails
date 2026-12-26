// For this repo's own code. The rules for consuming projects are in configs/eslint/.
import js from '@eslint/js';

const NODE_GLOBALS = ['console', 'process', 'structuredClone'];

export default [
  { ignores: ['templates/**', 'test/fixtures/**', 'test/scaffolds/**', '.agent-skills/**', '.claude/**'] },
  js.configs.recommended,
  {
    languageOptions: { globals: Object.fromEntries(NODE_GLOBALS.map((name) => [name, 'readonly'])) },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    // `const { unwanted, ...rest } = object` is how we leave a key out.
    rules: { 'no-unused-vars': ['error', { ignoreRestSiblings: true }] },
  },
];
