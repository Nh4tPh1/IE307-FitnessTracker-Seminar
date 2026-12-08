// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    // Test runner executes under plain Node, not React Native
    files: ['tests/**/*.js'],
    languageOptions: { globals: { __dirname: 'readonly' } },
  },
]);
