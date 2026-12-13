import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['pg', 'node:sqlite'],
  images: {
    unoptimized: true,
  },
  // Frames/dev previews are proxied by Arena under a *.e2b.app host and by
  // Vercel under its own domain. Do not hard-code an origin allow-list.
  allowedDevOrigins: ['*'],
};

export default nextConfig;
