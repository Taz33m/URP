import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    port: 3000,
    proxy: { '/api/cgns': 'http://127.0.0.1:8001' },
  },
  build: { target: 'es2022' },
})
