import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@agent-tollbooth/edge-sdk"],
  serverExternalPackages: ["linkedom", "@mozilla/readability", "turndown"],
};

export default nextConfig;
