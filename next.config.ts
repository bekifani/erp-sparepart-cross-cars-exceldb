import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Increase the body size limit for API routes
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
  // Disable strict mode for better performance during development
  reactStrictMode: false,
};

export default nextConfig;
