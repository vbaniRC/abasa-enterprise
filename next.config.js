/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverActions: {
      allowedOrigins: ['*'],
      // Member photo uploads allow up to 5 MB of image payload; leave headroom
      // for multipart FormData overhead above the default 1 MB Server Action limit.
      bodySizeLimit: '6mb',
    },
  },
  images: {
    domains: ["grvomwpejsgokxcandkr.supabase.co"],
  },
};

module.exports = nextConfig;
