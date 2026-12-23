import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// jsdom has no layout and only prints "Not implemented" here.
window.scrollTo = () => {};

afterEach(cleanup);
