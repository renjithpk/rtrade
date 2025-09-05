import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
declare const process: any;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd());
  const apiBase = env.VITE_API_BASE || 'http://localhost:8000';
  return {
    plugins: [react()],
    // Ensure Node polyfills used by some deps (e.g. plotly.js) resolve in the browser
    resolve: {
      alias: {
        // plotly.js references require('buffer/')
        'buffer/': 'buffer',
        buffer: 'buffer',
      },
    },
    optimizeDeps: {
      include: ['buffer'],
      esbuildOptions: {
        define: {
          // Some libraries assume a Node-like global
          global: 'globalThis',
        },
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            plotly: ['react-plotly.js', 'react-plotly.js/factory', 'plotly.js', 'plotly.js-dist-min'],
          }
        }
      }
    },
    server: {
      proxy: {
        '/api': {
          target: apiBase,
          changeOrigin: true,
          secure: false,
          rewrite: (path) => path,
        },
      },
    },
  };
});
