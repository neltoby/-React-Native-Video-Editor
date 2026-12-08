const { createRequire } = require('node:module');
const rendererRequire = createRequire(require.resolve('react-test-renderer'));

module.exports = {
  testEnvironment: 'node',
  watchman: false,
  testMatch: ['<rootDir>/src/embedded/studio/**/__tests__/*.test.{ts,tsx}'],
  moduleNameMapper: {
    '^react$': rendererRequire.resolve('react'),
    '^react/(.*)$': require('node:path').dirname(rendererRequire.resolve('react/package.json')) + '/$1',
  },
  transform: { '^.+\\.tsx?$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.studio.json' }] },
};
