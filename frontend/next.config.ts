import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Docker image uses a small server with only the packages it needs.
  output: process.env.BUILD_STANDALONE ? "standalone" : undefined,
  // Always set, so that a normal build leaves the demo's code out.
  env: { NEXT_PUBLIC_DEMO_MODE: process.env.NEXT_PUBLIC_DEMO_MODE || "false" },
};

export default nextConfig;
