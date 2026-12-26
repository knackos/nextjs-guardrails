import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import noUnsanitized from 'eslint-plugin-no-unsanitized';
import tseslint from 'typescript-eslint';

const TYPESCRIPT = ['**/*.{ts,tsx,mts,cts}'];
const SHELL_MESSAGE = 'Running shell commands is unsafe with user input. Use a library instead.';

/** Rules for every app type. `appDir` is the folder holding the app's tsconfig.json. */
export function shared(appDir) {
  return [
    { ignores: ['nextjs-guardrails/**', '*-guardrails/**'] },
    ...tseslint.configs.recommendedTypeCheckedOnly.map((config) => ({ ...config, files: TYPESCRIPT })),
    {
      files: TYPESCRIPT,
      languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: appDir } },
      rules: {
        '@typescript-eslint/no-implied-eval': 'error',
        '@typescript-eslint/ban-ts-comment': [
          'error',
          {
            'ts-expect-error': 'allow-with-description',
            'ts-ignore': true,
            'ts-nocheck': true,
            minimumDescriptionLength: 10,
          },
        ],
      },
    },
    comments.recommended,
    noUnsanitized.configs.recommended,
    {
      linterOptions: { reportUnusedDisableDirectives: 'error' },
      rules: {
        // An inline escape names a specific rule and gives a reason after `--`.
        '@eslint-community/eslint-comments/no-unlimited-disable': 'error',
        '@eslint-community/eslint-comments/require-description': 'error',
        '@eslint-community/eslint-comments/no-use': [
          'error',
          { allow: ['eslint-disable', 'eslint-disable-line', 'eslint-disable-next-line', 'eslint-enable'] },
        ],

        'no-eval': 'error',
        'no-new-func': 'error',
        'no-restricted-imports': [
          'error',
          {
            paths: [
              { name: 'child_process', message: SHELL_MESSAGE },
              { name: 'node:child_process', message: SHELL_MESSAGE },
            ],
          },
        ],
        'no-restricted-syntax': [
          'error',
          {
            selector:
              'MemberExpression[object.name=/^(test|it|describe|suite)$/][property.name=/^(skip|todo|fixme)$/], MemberExpression[object.property.name="describe"][property.name=/^(skip|fixme)$/]',
            message: 'Skipped tests check nothing. Fix the test, or disable this rule here with a reason.',
          },
          {
            selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
            message: 'Unsanitised HTML allows script injection.',
          },
          {
            selector: 'MemberExpression[property.name=/^\\$(query|execute)RawUnsafe$/]',
            message: 'Raw SQL allows injection. Use the tagged template version.',
          },
          {
            selector: "MemberExpression[object.name='sql'][property.name='raw']",
            message: 'Raw SQL allows injection. Use the tagged template version.',
          },
        ],
      },
    },
  ];
}
