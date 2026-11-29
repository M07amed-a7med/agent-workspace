import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Forward API calls to NestJS (keep in sync with PORT in .env),
    // so the browser talks to a single origin.
    proxy: { '/api': 'http://localhost:4000' },
  },
});
