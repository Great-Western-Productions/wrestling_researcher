import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A self-contained server in .next/standalone, which the Docker image's
  // `web` target runs. `next dev` ignores it.
  output: "standalone",
};

export default nextConfig;
