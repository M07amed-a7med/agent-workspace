import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The workspace's live preview shows this dev server through port 8080.
// The sandbox keeps it running, so there is no need to start it yourself.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 8080,
    strictPort: true,
    // The preview reaches the server through a host-mapped port.
    allowedHosts: true,
  },
});
