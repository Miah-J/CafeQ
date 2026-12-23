import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Docker image uses a small server with only the packages it needs.
  output: process.env.BUILD_STANDALONE ? "standalone" : undefined,
};

export default nextConfig;
