/** @type {import('next').NextConfig} */
const nextConfig = {
  // Production landing routes (static HTML; the Studio tools keep their own route).
  async rewrites() {
    return {
      beforeFiles: [
          { source: "/", destination: "/evidence/home.html" },
          { source: "/tools", destination: "/evidence/catalog.html" },
          { source: "/bisik", destination: "/bisik-assets/index.html" },
          { source: "/articles", destination: "/evidence/articles.html" },
          { source: "/evidence/read/staking-rewards", destination: "/evidence/read/staking-rewards.html" },
          { source: "/evidence/read/follow-a-transfer", destination: "/evidence/read/follow-a-transfer.html" },
          { source: "/evidence/read/token-approvals", destination: "/evidence/read/token-approvals.html" },
          { source: "/evidence/read/check-a-domain", destination: "/evidence/read/check-a-domain.html" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  reactStrictMode: true,
  serverExternalPackages: ["puppeteer-core"],
  async redirects() {
    return ["0.3.0", "0.3.1"].map(version => ({
      source: `/downloads/solshield-browser-guard-v${version}.zip`,
      destination: "/downloads/solshield-browser-guard-v0.3.2.zip",
      permanent: false,
    }));
  },
  async headers() {
    return [
      {
        source: "/((?!actions\\.json|api/actions/).*)",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https: wss:; worker-src 'self' blob:; frame-ancestors 'self'; base-uri 'self'; object-src 'none';",
          },
        ],
      },
      {
        source: "/actions.json",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET,OPTIONS" },
          { key: "Access-Control-Allow-Headers", value: "Content-Type, Authorization, Accept-Encoding" },
        ],
      },
      {
        source: "/api/actions/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET,POST,PUT,OPTIONS" },
          {
            key: "Access-Control-Allow-Headers",
            value: "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids",
          },
          {
            key: "Access-Control-Expose-Headers",
            value: "X-Action-Version, X-Blockchain-Ids",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
