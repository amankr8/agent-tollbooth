import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: ["Googlebot", "Bingbot", "Applebot"],
        allow: "/",
      },
      {
        userAgent: [
          "ClaudeBot",
          "GPTBot",
          "PerplexityBot",
          "CCBot",
          "Bytespider",
          "Google-Extended",
          "Meta-ExternalAgent",
        ],
        disallow: "/blog/",
      },
    ],
  };
}
