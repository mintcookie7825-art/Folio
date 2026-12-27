import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cpSync } from 'node:fs'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'pdf-resources',
      writeBundle() {
        for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
          cpSync('node_modules/pdfjs-dist/' + dir, 'dist/' + dir, { recursive: true })
        }
      },
    },
  ],
  build: { target: 'es2023', assetsInlineLimit: 0 },
})
