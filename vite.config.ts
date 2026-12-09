/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function normalizeBasePath(rawBase: string | undefined): string {
  if (!rawBase) return '/';
  const collapsed = rawBase.trim().replace(/\/+/g, '/');
  if (!collapsed || collapsed === '/') return '/';
  const withLeading = collapsed.startsWith('/') ? collapsed : `/${collapsed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export default defineConfig({
  base: normalizeBasePath(process.env.VITE_BASE_PATH),
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('@tiptap') || id.includes('prosemirror')) {
            return 'tiptap-vendor';
          }
          if (
            id.includes('marked') ||
            id.includes('turndown') ||
            id.includes('dompurify')
          ) {
            return 'markdown-vendor';
          }
          if (id.includes('@dnd-kit')) {
            return 'dnd-vendor';
          }
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/scheduler/') ||
            id.includes('node_modules\\react\\') ||
            id.includes('node_modules\\react-dom\\') ||
            id.includes('node_modules\\scheduler\\')
          ) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
