const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

// Strips ASCII control characters (except optional tab/newline) and Unicode bidi spoofing characters
const CONTROL_CHARS_SINGLE_LINE = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;
const CONTROL_CHARS_MULTI_LINE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

export function decodeXmlEntities(input: string): string {
  if (!input || !input.includes("&")) return input;

  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const cp = parseInt(body.slice(2), 16);
      if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) {
        try {
          return String.fromCodePoint(cp);
        } catch {
          return "";
        }
      }
      return "";
    }
    if (body.startsWith("#")) {
      const cp = parseInt(body.slice(1), 10);
      if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) {
        try {
          return String.fromCodePoint(cp);
        } catch {
          return "";
        }
      }
      return "";
    }
    const mapped = NAMED_ENTITIES[body.toLowerCase()];
    return mapped !== undefined ? mapped : match;
  });
}

/**
 * Strips script/style elements, closed HTML tags, and unclosed trailing tag
 * fragments (e.g. `<script src=...` or `<img onerror=...`) from untrusted metadata.
 */
export function stripHtmlTags(input: string): string {
  return input
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<script\b[\s\S]*$/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<style\b[\s\S]*$/gi, "")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/<\/?[a-zA-Z][^>]*$/g, "");
}

/**
 * Sanitizes single-line untrusted metadata (titles, channel names, collection names).
 */
export function sanitizeText(input: string | undefined | null, maxLength = 300): string {
  if (!input) return "";
  const decoded = decodeXmlEntities(input);
  const stripped = stripHtmlTags(decoded)
    .replace(CONTROL_CHARS_SINGLE_LINE, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (maxLength > 0 && stripped.length > maxLength) {
    return `${stripped.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
  }
  return stripped;
}

/**
 * Sanitizes multi-line untrusted text (video descriptions).
 */
export function sanitizeMultilineText(
  input: string | undefined | null,
  maxLength = 4000,
): string {
  if (!input) return "";
  const decoded = decodeXmlEntities(input);
  const stripped = stripHtmlTags(decoded)
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL_CHARS_MULTI_LINE, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (maxLength > 0 && stripped.length > maxLength) {
    return `${stripped.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
  }
  return stripped;
}

/**
 * Produces a cross-platform safe vault filename (without extension).
 */
export function sanitizeFilename(input: string, maxLength = 100): string {
  const cleaned = sanitizeText(input, maxLength * 2)
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\.{2,}/g, ".")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "");

  const truncated = cleaned.slice(0, maxLength).replace(/[.\s]+$/, "");
  return truncated || "Untitled Video";
}

/**
 * Normalizes a relative vault folder or file path and prevents path traversal.
 */
export function normalizeVaultPath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== "." && segment !== "..")
    .join("/");
}

/**
 * Safely quotes a scalar string value for YAML frontmatter.
 */
export function yamlQuote(value: string): string {
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "");
  return `"${escaped}"`;
}

/**
 * Converts a label into a valid Obsidian tag segment.
 */
export function toObsidianTag(label: string): string {
  const slug = sanitizeText(label, 60)
    .toLowerCase()
    .replace(/[^a-z0-9/_-]+/g, "-")
    .replace(/\/+/g, "/")
    .replace(/^[-/]+|[-/]+$/g, "");
  return slug || "general";
}

// Feed text is content. Only locally written notes should introduce Markdown embeds.
export function markdownLiteral(text: string): string {
  return text.replace(/[\\`*_[\]<>!|~]/g, "\\$&");
}

export function checkedPath(path: string, extension?: ".md" | ".base"): string {
  const clean = normalizeVaultPath(path);
  if (!clean || clean !== path || /(^|\/)\.|[:\x00-\x1f]/.test(clean) ||
      (extension && !clean.endsWith(extension))) {
    throw new Error("Choose a vault-relative path outside hidden folders" + (extension ? " ending in "+extension : "") + ".");
  }
  return clean;
}
