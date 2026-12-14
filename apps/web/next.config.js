const demoMode = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';
const apiUrl = process.env.NEXT_PUBLIC_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL;
const staticDemo = process.env.NEXT_PUBLIC_STATIC_DEMO === 'true';
const workspaceApiUrl = process.env.WORKSPACE_API_URL || 'http://localhost:3001';

if (demoMode && process.env.VERCEL === '1' && !apiUrl?.startsWith('https://')) {
  throw new Error('Set NEXT_PUBLIC_API_URL to the deployed HTTPS API origin.');
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: [],
  output: 'standalone',
  async rewrites() {
    return [
      {
        source: '/api/workspace/:path*',
        destination: workspaceApiUrl.replace(/\/$/, '') + '/api/workspace/:path*',
      },
      {
        source: '/api/:path*',
        destination: (apiUrl || 'http://localhost:3001').replace(/\/$/, '') + '/api/:path*',
      },
    ];
  },
};

module.exports = staticDemo
  ? { output: 'export', basePath: process.env.DEMO_BASE_PATH || '', trailingSlash: true }
  : nextConfig;
