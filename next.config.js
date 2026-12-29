/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverActions: {
      allowedOrigins: ['*'],
      // Member photo uploads allow up to 5 MB. License documents allow up to 10 MB.
      // Leave headroom for multipart FormData overhead above the default 1 MB limit.
      bodySizeLimit: '12mb',
    },
  },
  images: {
    domains: ["grvomwpejsgokxcandkr.supabase.co"],
  },
};

module.exports = nextConfig;
