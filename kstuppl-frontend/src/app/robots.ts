import type { MetadataRoute } from 'next';

const origin = (process.env.APP_ORIGIN ?? 'http://localhost:3000').replace(/\/$/, '');

/** Public catalogue pages are indexed; signed-in areas and the API gateway are not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/api/', '/learn/', '/learning', '/account', '/admin', '/instructor', '/notifications', '/onboarding', '/checkout'],
    },
    sitemap: `${origin}/sitemap.xml`,
  };
}
