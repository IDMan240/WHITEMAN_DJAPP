import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,   // expose on LAN (0.0.0.0) so any device can open it
    port: 5173,
    open: true,   // auto-open the browser tab
  },
});
