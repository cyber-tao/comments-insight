// Lightweight, zero-dependency DOM sanitizer shared by the sandboxed dynamic
// report renderer and static HTML report exporter. Keep free of heavy runtime
// imports (i18next, zod, etc.) so the sandbox bundle stays minimal.

export const REPORT_BLOCKED_ELEMENT_NAMES = new Set([
  'applet',
  'audio',
  'base',
  'embed',
  'form',
  'frame',
  'frameset',
  'iframe',
  'link',
  'meta',
  'object',
  'portal',
  'script',
  'source',
  'track',
  'video',
]);

export const REPORT_BLOCKED_ATTRIBUTES = new Set([
  'action',
  'formaction',
  'formenctype',
  'formmethod',
  'formnovalidate',
  'formtarget',
  'srcdoc',
  'target',
]);

export const REPORT_URL_ATTRIBUTES = new Set([
  'archive',
  'background',
  'cite',
  'classid',
  'codebase',
  'data',
  'dynsrc',
  'href',
  'icon',
  'imagesrcset',
  'longdesc',
  'lowsrc',
  'manifest',
  'ping',
  'poster',
  'profile',
  'src',
  'srcset',
  'usemap',
  'xlink:href',
]);

export const STATIC_REPORT_CSP = [
  "default-src 'none'",
  "script-src 'none'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data: blob:',
  "connect-src 'none'",
  "form-action 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "object-src 'none'",
  "media-src 'none'",
  "worker-src 'none'",
  "base-uri 'none'",
].join('; ');

const SVG_NS = 'http://www.w3.org/2000/svg';
const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
const SAFE_DATA_IMAGE_PREFIX = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon);/i;

function isRefreshMeta(element: Element): boolean {
  return (
    element.localName.toLowerCase() === 'meta' &&
    element.getAttribute('http-equiv')?.trim().toLowerCase() === 'refresh'
  );
}

function isDangerousCspOrMeta(element: Element): boolean {
  if (element.localName.toLowerCase() !== 'meta') return false;
  if (isRefreshMeta(element)) return true;
  const httpEquiv = element.getAttribute('http-equiv')?.trim().toLowerCase();
  return httpEquiv === 'content-security-policy' || httpEquiv === 'set-cookie';
}

function isAllowedImageSource(value: string): boolean {
  const normalizedValue = value.trim();
  if (/^blob:/i.test(normalizedValue)) {
    return true;
  }
  // Explicitly disallow data:image/svg+xml and non-image data: URIs.
  return SAFE_DATA_IMAGE_PREFIX.test(normalizedValue);
}

function isForeignDangerousElement(element: Element, tagName: string): boolean {
  if (element.namespaceURI === SVG_NS) {
    return (
      tagName === 'foreignobject' ||
      tagName === 'script' ||
      tagName === 'animate' ||
      tagName === 'set' ||
      tagName === 'animatemotion' ||
      tagName === 'animatetransform' ||
      tagName === 'use' ||
      tagName === 'image' ||
      tagName === 'feimage'
    );
  }
  if (element.namespaceURI === MATHML_NS) {
    return tagName === 'annotation-xml';
  }
  return false;
}

function sanitizeStyleText(css: string): string {
  // Block external @import rules and url(...) fetches to remote origins, while
  // keeping inline static styling intact.
  return css
    .replace(/@import\b[^;]*(?:;|$)/gi, '')
    .replace(
      /url\(\s*(['"]?)\s*(?!data:image\/(?:png|jpe?g|gif|webp|avif);)([^)'"]*)\1\s*\)/gi,
      'none',
    );
}

function sanitizeElementAttributes(element: Element): void {
  const tagName = element.localName.toLowerCase();

  for (const attribute of Array.from(element.attributes)) {
    const attributeName = attribute.name.toLowerCase();

    if (attributeName.startsWith('on') || REPORT_BLOCKED_ATTRIBUTES.has(attributeName)) {
      element.removeAttribute(attribute.name);
      continue;
    }

    if (attributeName === 'style') {
      const sanitizedStyle = sanitizeStyleText(attribute.value);
      if (sanitizedStyle !== attribute.value) {
        element.setAttribute(attribute.name, sanitizedStyle);
      }
      continue;
    }

    if (tagName === 'img' && attributeName === 'src') {
      if (isAllowedImageSource(attribute.value)) {
        element.setAttribute(attribute.name, attribute.value.trim());
      } else {
        element.removeAttribute(attribute.name);
      }
      continue;
    }

    if (tagName === 'a' && attributeName === 'href') {
      const href = attribute.value.trim();
      if (href.startsWith('#')) {
        element.setAttribute(attribute.name, href);
      } else {
        element.removeAttribute(attribute.name);
      }
      continue;
    }

    if (REPORT_URL_ATTRIBUTES.has(attributeName)) {
      element.removeAttribute(attribute.name);
    }
  }
}

export function sanitizeReportDom(root: ParentNode): void {
  for (const element of Array.from(root.querySelectorAll('*'))) {
    const tagName = element.localName.toLowerCase();

    if (
      (REPORT_BLOCKED_ELEMENT_NAMES.has(tagName) && tagName !== 'meta') ||
      isDangerousCspOrMeta(element) ||
      isForeignDangerousElement(element, tagName)
    ) {
      element.remove();
      continue;
    }

    if (tagName === 'style' && element.textContent) {
      element.textContent = sanitizeStyleText(element.textContent);
    }

    sanitizeElementAttributes(element);

    if (tagName === 'template') {
      sanitizeReportDom((element as HTMLTemplateElement).content);
    }
  }
}
