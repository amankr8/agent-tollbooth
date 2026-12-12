import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import type { MarkdownResult } from "./types";

export async function hashUrl(url: string): Promise<string> {
  const bytes = new TextEncoder().encode(url);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 24);
}

function createTurndownService(): TurndownService {
  const turndown = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
    emDelimiter: "_",
  });
  turndown.use(gfm);
  turndown.remove(["script", "style", "noscript", "iframe", "nav", "footer", "aside"]);
  turndown.addRule("stripSvg", {
    filter: (node) => node.nodeName.toLowerCase() === "svg",
    replacement: () => "",
  });
  return turndown;
}

/**
 * Strips HTML navigation, ads, and boilerplate using Mozilla Readability + LinkeDOM
 * and converts the core article DOM into token-efficient GitHub-Flavored Markdown.
 */
export function htmlToCleanMarkdown(html: string, url: string): MarkdownResult {
  const { document } = parseHTML(html);

  // Set base URI so Readability resolves relative links cleanly
  const base = document.createElement("base");
  base.setAttribute("href", url);
  document.head?.appendChild(base);

  const clonedDoc = document.cloneNode(true) as unknown as Document;
  const reader = new Readability(clonedDoc);
  const parsed = reader.parse();

  const turndown = createTurndownService();

  const title = parsed?.title?.trim() || document.title?.trim() || "Untitled";
  const byline = parsed?.byline?.trim() || undefined;
  const excerpt = parsed?.excerpt?.trim() || undefined;

  let rawBodyHtml = parsed?.content ?? "";
  if (!rawBodyHtml) {
    const mainEl =
      document.querySelector("article") ??
      document.querySelector("main") ??
      document.body;
    rawBodyHtml = mainEl?.innerHTML ?? html;
  }

  let bodyMarkdown = turndown.turndown(rawBodyHtml).trim();
  // Collapse excessive blank lines while preserving code blocks and structure
  bodyMarkdown = bodyMarkdown.replace(/\n{3,}/g, "\n\n");

  const headerLines = [`# ${title}`];
  if (byline) {
    headerLines.push(`> By ${byline}`);
  }
  headerLines.push(`> Source: ${url}`);

  const fullMarkdown = `${headerLines.join("\n")}\n\n${bodyMarkdown}\n`;
  const wordCount = fullMarkdown.split(/\s+/).filter(Boolean).length;
  const estimatedTokens = Math.ceil(fullMarkdown.length / 4);

  return {
    title,
    byline,
    excerpt,
    markdown: fullMarkdown,
    wordCount,
    estimatedTokens,
  };
}
