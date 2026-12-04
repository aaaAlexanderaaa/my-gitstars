import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const backendTarget = process.env.VITE_API_URL || 'http://localhost:4000'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 3000,
    strictPort: false,
    proxy: {
      '/api': { target: backendTarget, changeOrigin: true },
      '/auth': { target: backendTarget, changeOrigin: true },
      '/mcp': { target: backendTarget, changeOrigin: true },
      '/llm.txt': { target: backendTarget, changeOrigin: true },
      '/llms.txt': { target: backendTarget, changeOrigin: true },
      '/.well-known/mcp.json': { target: backendTarget, changeOrigin: true },
    },
  },
  build: {
    outDir: 'build',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        dashboard: resolve(__dirname, 'dashboard/index.html'),
        notFound: resolve(__dirname, '404.html'),
      },
    },
  },
})
