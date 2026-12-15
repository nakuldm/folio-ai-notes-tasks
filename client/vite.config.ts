import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));

function resolveBackendPort(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535
    ? parsed
    : 3002;
}

export function createViteConfig(mode: string, envDir = projectRoot) {
  const env = loadEnv(mode, envDir, '');
  const backendPort = resolveBackendPort(env.PORT || process.env.PORT);

  return {
    envDir,
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${backendPort}`,
          changeOrigin: true,
        },
      },
    },
  };
}

export default defineConfig(({ mode }) => createViteConfig(mode));
