// @ts-check
import eslint from '@eslint/js';
import queryPlugin from '@tanstack/eslint-plugin-query';
import routerPlugin from '@tanstack/eslint-plugin-router';
import reactPlugin from 'eslint-plugin-react';
import hooksPlugin from 'eslint-plugin-react-hooks';
import unusedImportsPlugin from 'eslint-plugin-unused-imports';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.output/**',
      '**/.nitro/**',
      '**/.cache/**',
      '**/.local/**',
      '**/routeTree.gen.ts',
      '**/*.generated.ts',
      '**/drizzle/**',
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.node, ...globals.browser },
    },
    plugins: { 'unused-imports': unusedImportsPlugin },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      // Monorepo convention: object shapes are `type` aliases.
      '@typescript-eslint/consistent-type-definitions': ['error', 'type'],
      // TanStack Router signals a 404 by throwing `notFound()`, a plain object.
      '@typescript-eslint/only-throw-error': [
        'error',
        { allow: [{ from: 'package', package: '@tanstack/router-core', name: 'NotFoundError' }] },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'separate-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      '@typescript-eslint/no-unnecessary-condition': ['error', { allowConstantLoopConditions: true }],
      'unused-imports/no-unused-imports': 'error',
      'unused-imports/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': 'error',
      eqeqeq: ['error', 'always'],
    },
  },
  {
    files: ['web/**/*.{ts,tsx}'],
    plugins: {
      react: reactPlugin,
      'react-hooks': hooksPlugin,
      '@tanstack/query': queryPlugin,
      '@tanstack/router': routerPlugin,
    },
    settings: { react: { version: 'detect' } },
    rules: {
      ...reactPlugin.configs.flat.recommended.rules,
      ...reactPlugin.configs.flat['jsx-runtime'].rules,
      ...hooksPlugin.configs['recommended-latest'].rules,
      ...queryPlugin.configs['flat/recommended'][0]?.rules,
      ...routerPlugin.configs['flat/recommended'][0]?.rules,
      'react/prop-types': 'off',
    },
  },
  {
    // Root JS configs are not part of any tsconfig: lint them without type information.
    files: ['*.js'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: ['*.js', '**/*.config.ts', 'scripts/**/*.ts'],
    rules: { 'no-console': 'off' },
  },
);
