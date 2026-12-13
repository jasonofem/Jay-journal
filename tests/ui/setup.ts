import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});

// jsdom has no fetch; tests that need network stub it explicitly.
if (!globalThis.fetch) {
  globalThis.fetch = (() => {
    throw new Error('fetch was called but no test stub is installed.');
  }) as typeof fetch;
}
