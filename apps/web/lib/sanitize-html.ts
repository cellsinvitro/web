/**
 * Allow-list sanitiser for rich text typed into the lab notebook. Saved notes
 * are shown to other people (including administrators), so anything that could
 * run a script is removed before it reaches `innerHTML`.
 */

const ALLOWED_TAGS = new Set([
  "A", "B", "BLOCKQUOTE", "BR", "CODE", "DIV", "EM", "FONT", "H1", "H2", "H3",
  "H4", "I", "LI", "MARK", "OL", "P", "PRE", "S", "SPAN", "STRIKE", "STRONG",
  "SUB", "SUP", "TABLE", "TBODY", "TD", "TH", "THEAD", "TR", "U", "UL",
]);

/** Removed together with everything inside them; other unknown tags are unwrapped. */
const DROPPED_TAGS = new Set([
  "SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "TEMPLATE", "NOSCRIPT",
  "SVG", "MATH", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT", "META", "LINK", "BASE",
]);

const ALLOWED_STYLES = [
  "color", "background-color", "font-weight", "font-style", "font-size",
  "text-decoration", "text-decoration-line", "text-align",
];

function cleanElement(source: Element, target: Node, doc: Document) {
  const tag = source.tagName.toUpperCase();
  if (DROPPED_TAGS.has(tag)) return;

  if (!ALLOWED_TAGS.has(tag)) {
    cleanChildren(source, target, doc);
    return;
  }

  const element = doc.createElement(tag.toLowerCase());

  const style = (source as HTMLElement).style;
  if (style) {
    for (const property of ALLOWED_STYLES) {
      const value = style.getPropertyValue(property);
      if (value && !/url\(|expression/i.test(value)) element.style.setProperty(property, value);
    }
  }

  if (tag === "A") {
    const href = source.getAttribute("href")?.trim() || "";
    if (/^(https?:\/\/|mailto:)/i.test(href)) {
      element.setAttribute("href", href);
      element.setAttribute("target", "_blank");
      element.setAttribute("rel", "noopener noreferrer");
    }
  }
  if (tag === "FONT") {
    for (const name of ["color", "size", "face"]) {
      const value = source.getAttribute(name);
      if (value) element.setAttribute(name, value);
    }
  }

  cleanChildren(source, element, doc);
  target.appendChild(element);
}

function cleanChildren(source: Node, target: Node, doc: Document) {
  for (const child of Array.from(source.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      target.appendChild(doc.createTextNode(child.textContent || ""));
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      cleanElement(child as Element, target, doc);
    }
  }
}

function parseInert(html: string) {
  // DOMParser documents never run scripts or load images.
  return new DOMParser().parseFromString(String(html ?? ""), "text/html");
}

export function sanitizeHtml(html: string) {
  if (typeof window === "undefined") return "";
  const inert = parseInert(html);
  const output = document.implementation.createHTMLDocument("");
  const container = output.createElement("div");
  cleanChildren(inert.body, container, output);
  return container.innerHTML;
}

export function htmlToText(html: string) {
  if (typeof window === "undefined") return String(html ?? "").replace(/<[^>]+>/g, " ");
  const inert = parseInert(sanitizeHtml(html).replace(/<(br|\/div|\/p|\/li)[^>]*>/gi, "$&\n"));
  return inert.body.textContent || "";
}

export function escapeHtml(value: unknown) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!
  );
}
