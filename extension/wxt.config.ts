import process from 'node:process';
import { loadEnv } from 'vite';
import { defineConfig } from 'wxt';

const mode =
  process.env.NODE_ENV === 'production' ? 'production' : 'development';
const env = loadEnv(mode, process.cwd(), 'VITE_');
const backendUrl = env.VITE_SUPABASE_URL;
const backend = backendUrl ? new URL(backendUrl) : null;

if (backend && mode === 'production') {
  if (backend.protocol !== 'https:') {
    throw new Error('Production builds require an HTTPS Supabase URL.');
  }
  if (isLocalHostname(backend.hostname)) {
    throw new Error('Production builds cannot target a local Supabase URL.');
  }
}

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'ShopSift - AI shopping advisor for Amazon',
    description: 'Compare Amazon listings against your shopping criteria.',
    icons: {
      16: '/icons/shopsift-16.png',
      32: '/icons/shopsift-32.png',
      48: '/icons/shopsift-48.png',
      128: '/icons/shopsift-128.png',
    },
    // M6 adds 'alarms' and 'notifications' with the check-in flow.
    permissions: ['storage', 'sidePanel', 'scripting'],
    side_panel: {
      default_path: 'sidepanel.html',
    },
    host_permissions: [
      'https://www.amazon.co.uk/*',
      'https://www.amazon.com/*',
      'https://www.amazon.de/*',
      ...(backend ? [`${backend.origin}/*`] : []),
    ],
  },
});

function isLocalHostname(hostname: string): boolean {
  const normalized = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  return (
    normalized === 'localhost' ||
    normalized === 'host.docker.internal' ||
    normalized === '::1' ||
    normalized === '::' ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    /^127\./.test(normalized) ||
    /^169\.254\./.test(normalized) ||
    /^10\./.test(normalized) ||
    /^192\.168\./.test(normalized) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(normalized)
  );
}
