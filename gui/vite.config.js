import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// base: './' is what makes the build work behind any path prefix: every asset reference in the
// emitted index.html is relative, so Home Assistant ingress or a reverse proxy can mount the app
// at /anything/ without a rebuild.
export default defineConfig({
  base: './',
  plugins: [vue()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
