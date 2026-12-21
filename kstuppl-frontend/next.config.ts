import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const isDev = process.env.NODE_ENV !== 'production';
const r2 = 'https://*.r2.cloudflarestorage.com';

/**
 * The browser opens live updates straight to the API, so its public address must be allowed.
 * LIVE_URL is only needed when BACKEND_URL is a private address that browsers cannot reach.
 * Read when the site is built.
 */
function liveSources() {
  const { origin } = new URL(process.env.LIVE_URL || process.env.BACKEND_URL || 'http://127.0.0.1:4000');
  return `${origin} ${origin.replace(/^http/, 'ws')}`;
}

/** Content Security Policy: YouTube is the only third-party frame; uploads may go directly to R2. */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://www.youtube.com https://s.ytimg.com${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https://i.ytimg.com ${r2}`,
  "font-src 'self' data:",
  `connect-src 'self' ${r2} ${liveSources()}${isDev ? ' ws:' : ''}`,
  'frame-src https://www.youtube-nocookie.com https://www.youtube.com',
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ');

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  images: { remotePatterns: [{ protocol: 'https', hostname: 'i.ytimg.com' }] },
  async redirects() {
    // Paths used in notification links sent by the API.
    return [
      { source: '/learning/payments', destination: '/learning/orders', permanent: false },
      { source: '/learning/assignments', destination: '/learning/assessments', permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ];
  },
};

export default createNextIntlPlugin('./src/i18n/request.ts')(nextConfig);
