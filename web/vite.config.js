import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({ plugins: [react()], server: { host: '127.0.0.1', allowedHosts: ['localhost', '127.0.0.1'], proxy: { '/api': 'http://127.0.0.1:7853' } }, build: { chunkSizeWarningLimit: 650 }, test: { environment: 'jsdom', globals: true, setupFiles: ['./src/testSetup.js'], exclude: ['node_modules/**', 'dist/**', '**/*.test.mjs'], css: true, pool: 'forks', testTimeout: 15000 } });
