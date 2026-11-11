// WHY: tests assert local-date logic (streaks, "today"); pinning the TZ makes them
// deterministic on any machine. Workers inherit process.env.
process.env.TZ = 'Europe/Istanbul';

import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
