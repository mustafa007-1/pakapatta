import { defineConfig } from 'vite';
// Relative paths, so the site works at any address: user.github.io/repo, a custom domain or a local folder.
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 1200 } });
