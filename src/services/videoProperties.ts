// The Markdown renderer and parseYaml both expose untyped frontmatter.
export function videoProperties(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  return value as Record<string, unknown>;
}
