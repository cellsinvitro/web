const HTML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char]!);
}

/**
 * Shallow copy of an object with every string (and string array) HTML-escaped,
 * for interpolating user-controlled values into email templates.
 */
export function escapeFields<T extends object>(input: T): T {
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => {
      if (typeof value === "string") return [key, escapeHtml(value)];
      if (Array.isArray(value)) {
        return [key, value.map((item) => (typeof item === "string" ? escapeHtml(item) : item))];
      }
      return [key, value];
    })
  ) as T;
}
