module.exports = {
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: ['<rootDir>/src/setupTests.ts'],
  moduleNameMapper: {
    '\\.(css|less|scss)$': 'identity-obj-proxy',
    '\\.(svg|png|jpg|jpeg|gif|webp)$': '<rootDir>/src/__mocks__/fileMock.js',
    // src/services/env.ts reads import.meta.env, which Jest (CommonJS) cannot parse.
    // Any relative import of services/env (e.g. './env', '../../services/env') gets the mock.
    '^(\\.{1,2}/)+(services/)?env$': '<rootDir>/src/__mocks__/envMock.ts',
  },
  testPathIgnorePatterns: ['/node_modules/', '/cypress/'],
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/main.tsx',
    '!src/services/env.ts',
    '!src/vite-env.d.ts',
    '!src/mocks/**',
    // Generated from contracts/openapi by `npm run gen:api` (types only, no code to cover).
    '!src/api/types/**',
    '!src/**/*.d.ts',
  ],
  coverageThreshold: {
    global: { lines: 95, statements: 95, functions: 95, branches: 90 },
  },
};
