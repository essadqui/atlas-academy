import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

const here = path.dirname(fileURLToPath(import.meta.url));
const demoFile = (f) => path.resolve(here, 'src/demo', f);

// `vite build --mode demo` swaps the Supabase-backed modules for in-memory ones and emits ONE html file.
export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  return {
    plugins: [react(), ...(demo ? [viteSingleFile()] : [])],
    resolve: {
      alias: demo
        ? [
            { find: /^.*\/lib\/db$/, replacement: demoFile('db.js') },
            { find: /^.*\/lib\/auth$/, replacement: demoFile('auth.jsx') },
            { find: /^.*\/lib\/useLive$/, replacement: demoFile('useLive.js') },
            { find: /^.*\/lib\/router$/, replacement: demoFile('router.js') },
            { find: /^.*\/lib\/supabase$/, replacement: demoFile('supabase.js') }
          ]
        : []
    },
    build: {
      assetsInlineLimit: demo ? 100000000 : 4096,
      rollupOptions: { output: demo ? {} : { manualChunks: { react: ['react', 'react-dom'], supabase: ['@supabase/supabase-js'] } } }
    }
  };
});
