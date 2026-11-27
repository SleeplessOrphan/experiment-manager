import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pages read data/ and locked/ at build time; Vercel rebuilds after every experiment commit.
  outputFileTracingIncludes: { "/*": ["./data/**/*", "./locked/experiments/**/*"] },
};

export default nextConfig;
