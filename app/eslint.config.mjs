import { FlatCompat } from '@eslint/eslintrc'
import js from '@eslint/js'
import svelte from 'eslint-plugin-svelte'
import tsParser from '@typescript-eslint/parser'
import { fileURLToPath } from 'node:url'
const compat = new FlatCompat({ baseDirectory: fileURLToPath(new URL('.', import.meta.url)), recommendedConfig: js.configs.recommended, allConfig: js.configs.all })
export default [
  { ignores: ['node_modules/**', 'out/**', 'dist/**', 'coverage/**', '.vite/**', '.svelte-kit/**', 'src/main/vendor/defuddle.full.js'] },
  ...compat.extends('eslint:recommended', '@electron-toolkit/eslint-config-ts/recommended'),
  ...svelte.configs.recommended,
  { files: ['**/*.svelte', '**/*.svelte.ts'], languageOptions: { parserOptions: { parser: tsParser, extraFileExtensions: ['.svelte'] } } },
  ...compat.extends('@electron-toolkit/eslint-config-prettier'),
  // Approved: infer private implementation returns; require typed exported TS API boundaries.
  { rules: { '@typescript-eslint/explicit-function-return-type': 'off' } },
  { files: ['**/*.ts', '**/*.tsx', '**/*.cts', '**/*.mts'], rules: { '@typescript-eslint/explicit-module-boundary-types': ['error', { allowTypedFunctionExpressions: true }] } },
  // Svelte auto-subscription references are missed by the installed parser in these files.
  // Exact per-file names only. verify-lint-baseline.py rejects stale exceptions.
  { files: ["src/renderer/Core/Core.svelte"], rules: { '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^(?:routingActiveUrlStore)$' }] } },
  { files: ["src/renderer/Core/components/NavigationBar/NavigationBar.svelte"], rules: { '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^(?:feedcrumbSidebarUrl|feedcrumbSidebarTitle|githubSidebarUrl)$' }] } },
  { files: ["src/renderer/Core/components/NavigationBar/ResourceMenu.svelte"], rules: { '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^(?:appearanceSettings)$' }] } },
  { files: ["src/renderer/Core/components/NavigationBar/ShortcutsModal.svelte"], rules: { '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^(?:settingsStore)$' }] } },
  { files: ["src/renderer/Core/components/NavigationBar/SiteCustomizationModal.svelte"], rules: { '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^(?:settings)$' }] } },
  { files: ["src/renderer/Core/components/Tabs/VerticalTabsList.svelte"], rules: { '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^(?:tabGroupsStore|tabArchiveStore)$' }] } },
]
