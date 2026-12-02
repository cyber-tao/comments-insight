export function downloadTextFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;

  let attached = false;
  if (typeof document.body?.appendChild === 'function') {
    try {
      document.body.appendChild(a);
      attached = true;
    } catch {
      attached = false;
    }
  }

  try {
    a.click();
  } finally {
    if (attached && typeof document.body?.removeChild === 'function') {
      document.body.removeChild(a);
    }
    URL.revokeObjectURL(url);
  }
}
