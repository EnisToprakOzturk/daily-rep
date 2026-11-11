import { afterAll, afterEach, beforeAll } from 'vitest';
import { setupServer } from 'msw/node';

// Absolute base: Node's fetch cannot resolve the app's relative '/api'.
export const API = 'http://localhost/api';

export const server = setupServer();

// WHY: 'error' makes an unexpected request fail the test instead of silently hitting nothing.
export function setupMswServer(): void {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());
}
