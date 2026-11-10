const base = require('../../jest.config.base.js');

module.exports = {
  ...base,
  // The chat transport is written against browser APIs (`fetch` streams,
  // `TextEncoder`, `Response`); jsdom does not ship them, so the suite provides
  // them instead of the code growing a test-only branch.
  //
  // `setupFilesAfterEnv` rather than `setupFiles`: under the Node 24 runtime the
  // pre-framework hook is not applied to the test module, and every suite then
  // reports "must contain at least one test" without evaluating a line.
  setupFilesAfterEnv: ['<rootDir>/src/test/webPlatform.ts'],
  moduleNameMapper: {
    ...base.moduleNameMapper,
    '^@ohif/([^/]+)/src/(.*)$': '<rootDir>/../../platform/$1/src/$2',
    '@ohif/(.*)': '<rootDir>/../../platform/$1/src',
  },
};
