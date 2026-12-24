import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {ignores: ['**/node_modules/**', '**/dist/**', '**/recordings/drafts/**', '**/test-results/**', '**/seed.spec.ts']},
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {rules: {'no-undef': 'off'}}
);
