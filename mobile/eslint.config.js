const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  globalIgnores(['dist-android/**', 'dist-ios/**', '.expo/**', 'node_modules/**']),
  expoConfig,
  { files: ['tests/**', '*.mts'], rules: { 'import/no-unresolved': 'off' } },
]);
