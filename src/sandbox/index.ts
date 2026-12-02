// Manifest V3 Sandboxed Dynamic Report Renderer
import { sanitizeReportDom } from '@/utils/html-sanitizer';

function applySandboxTheme(theme: unknown): void {
  if (theme !== 'light' && theme !== 'dark') return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.style.colorScheme = theme;
}

function cleanPreviousReport(): void {
  const previousStyles = document.head.querySelectorAll('style[data-dynamic-report]');
  previousStyles.forEach((style) => style.remove());
  const reportRoot = document.getElementById('report-root');
  if (reportRoot) {
    reportRoot.replaceChildren();
  }
}

function findAnchorTarget(id: string): Element | undefined {
  return (
    document.getElementById(id) ||
    document.getElementsByName(id)[0] ||
    document.getElementsByClassName(id)[0] ||
    Array.from(document.querySelectorAll('section[id]')).find((section) => section.id.includes(id))
  );
}

function setupLinkInterceptors(): void {
  document.addEventListener(
    'click',
    (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const link = target?.closest('a');
      if (!link) return;

      const href = link.getAttribute('href');
      if (!href) return;

      event.preventDefault();
      event.stopPropagation();

      if (!href.startsWith('#')) return;

      const id = href.slice(1);
      if (!id) return;

      findAnchorTarget(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    true,
  );
}

function showRenderError(errorTitle: string, errorMessage: string): void {
  const reportRoot = document.getElementById('report-root');
  if (!reportRoot) return;

  const container = document.createElement('div');
  container.style.cssText = 'padding: 2rem; color: red; text-align: center;';

  const heading = document.createElement('h3');
  heading.textContent = errorTitle;

  const message = document.createElement('p');
  message.textContent = errorMessage;

  container.append(heading, message);
  reportRoot.replaceChildren(container);
}

function renderReport(rawHtml: string, errorTitle: string, errorMessage: string): void {
  if (!rawHtml || typeof rawHtml !== 'string') return;

  cleanPreviousReport();

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawHtml, 'text/html');
    sanitizeReportDom(doc);

    // 1. Extract and inject <style> tags
    const styleTags = Array.from(doc.querySelectorAll('style'));
    styleTags.forEach((styleTag) => {
      const newStyle = document.createElement('style');
      newStyle.setAttribute('data-dynamic-report', 'true');
      newStyle.textContent = styleTag.textContent || '';
      document.head.appendChild(newStyle);
      styleTag.remove();
    });

    // 2. Transfer sanitized DOM nodes directly into report-root (avoiding re-serialization mXSS)
    const reportRoot = document.getElementById('report-root');
    if (reportRoot) {
      const importedNodes = Array.from(doc.body.childNodes, (node) =>
        document.importNode(node, true),
      );
      reportRoot.replaceChildren(...importedNodes);
    }
  } catch (error) {
    console.error('[Sandbox] Failed to render report:', error);
    showRenderError(errorTitle, errorMessage);
  }
}

// Setup link click interceptor on page load
setupLinkInterceptors();

// Listen for messages from parent window
window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window.parent) return;

  if (event.data?.type === 'SET_THEME') {
    applySandboxTheme(event.data.theme);
    return;
  }

  if (event.data?.type === 'RENDER_REPORT' && typeof event.data.html === 'string') {
    const { html, locale, theme, errorTitle, errorMessage } = event.data;
    if (typeof locale === 'string') document.documentElement.lang = locale;
    applySandboxTheme(theme);
    renderReport(
      html,
      typeof errorTitle === 'string' ? errorTitle : 'Report could not be displayed',
      typeof errorMessage === 'string' ? errorMessage : 'Try reopening the report.',
    );
  }
});

// Signal ready to parent
try {
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'SANDBOX_READY' }, '*');
  }
} catch {
  // ignore
}
