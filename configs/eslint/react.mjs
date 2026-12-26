import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { shared } from './shared.mjs';

export default function guardrails(appDir) {
  return [
    { ignores: ['dist/**'] },
    js.configs.recommended,
    // ESLint skips .jsx files unless a config names them.
    { files: ['**/*.{js,jsx,mjs,cjs}'], languageOptions: { globals: { ...globals.browser, ...globals.node } } },
    ...tseslint.configs.recommended,
    reactHooks.configs.flat.recommended,
    reactRefresh.configs.vite,
    ...shared(appDir),
  ];
}
