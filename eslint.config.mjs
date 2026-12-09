import typescript from '@typescript-eslint/parser';

export default [
  { ignores: ['.angular/**', 'dist/**', 'node_modules/**', 'src/assets/**'] },
  {
    files: ['src/**/*.ts'],
    languageOptions: { parser: typescript },
  },
  {
    files: ['src/**/*.ts', 'scripts/**/*.cjs', 'eslint.config.mjs'],
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-debugger': 'error',
      'no-dupe-args': 'error',
      'no-duplicate-case': 'error',
      'no-empty-pattern': 'error',
      'no-fallthrough': 'error',
      'no-sparse-arrays': 'error',
      'no-unreachable': 'error',
      'no-unsafe-finally': 'error',
    },
  },
];
