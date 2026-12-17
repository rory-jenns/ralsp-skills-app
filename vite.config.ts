import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
    plugins: [react()],
    server: {
        // Docker on macOS doesn't pass file-change events into bind mounts, so poll instead.
        // Set VITE_USE_POLLING=true (docker-compose.yml does); local runs keep native watching.
        watch: process.env.VITE_USE_POLLING === 'true' ? { usePolling: true, interval: 300 } : undefined,
        proxy: {
            '/api': {
                target: process.env.API_PROXY_TARGET ?? 'http://localhost:4000',
                changeOrigin: true,
                // Only needed if the server routes don't already include /api:
                // rewrite: (path) => path.replace(/^\/api/, ''),
            },
        },
    },
})