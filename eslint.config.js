import globals from 'globals';

export default [
  { ignores: ['node_modules/**'] },
  {
    files: ['js/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.browser } },
    rules: {
      'no-undef': 'error',
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      // أمان: لا innerHTML إطلاقًا (النصوص عبر textContent في h()).
      'no-restricted-syntax': ['error',
        { selector: "AssignmentExpression[left.property.name='innerHTML']", message: 'ممنوع innerHTML' },
        { selector: "AssignmentExpression[left.property.name='outerHTML']", message: 'ممنوع outerHTML' },
        { selector: "CallExpression[callee.property.name='insertAdjacentHTML']", message: 'ممنوع insertAdjacentHTML' }],
    },
  },
  { files: ['sw.js'], languageOptions: { ecmaVersion: 2023, sourceType: 'script', globals: { ...globals.serviceworker } }, rules: { 'no-undef': 'error' } },
  { files: ['tests/**/*.mjs', 'eslint.config.js'], languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.node } } },
];
