import { isTauriRuntime } from '../../infrastructure/database/client';

export type SaveTextFileResult = { status: 'saved'; path: string | null } | { status: 'cancelled' };

export interface PickedTextFile {
  name: string;
  content: string;
}

export interface TextFileDialogOptions {
  /** Extension used for the native dialog filter and browser accept attribute. */
  extension: string;
  /** Filter label shown by the native dialog. */
  filterName: string;
  /** Fallback file name when the platform only exposes an opaque content URI. */
  fallbackName: string;
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot + 1) : '';
}

function fileNameFromPath(path: string, fallbackName: string): string {
  const withoutQuery = path.split(/[?#]/)[0] ?? path;
  const segment = withoutQuery.split(/[\\/]/).filter(Boolean).pop() ?? '';
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // Keep the raw segment; some providers return '%' literally.
  }
  // Android SAF content URIs expose document ids rather than display names.
  if (!decoded || !decoded.includes('.') || decoded.startsWith('msf:')) {
    return fallbackName;
  }
  return decoded;
}

function downloadInBrowser(fileName: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // Revoking synchronously can cancel the download in some WebViews.
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/**
 * Saves generated text content using the native save dialog + fs plugin in
 * Tauri (desktop and Android SAF) and an anchor download in browsers.
 *
 * Never reports success when the user cancels the native dialog or the write
 * fails: callers get an explicit `cancelled` result or a rejected promise so
 * the UI cannot show a false confirmation.
 */
export async function saveTextFile(
  fileName: string,
  content: string,
  mimeType: string,
): Promise<SaveTextFileResult> {
  if (!isTauriRuntime()) {
    downloadInBrowser(fileName, content, mimeType);
    return { status: 'saved', path: null };
  }

  // Lazy imports keep the Tauri plugin modules out of the web startup path.
  const [{ save }, { writeTextFile }] = await Promise.all([
    import('@tauri-apps/plugin-dialog'),
    import('@tauri-apps/plugin-fs'),
  ]);
  const extension = extensionOf(fileName);
  const path = await save({
    defaultPath: fileName,
    filters: extension
      ? [{ name: `${extension.toUpperCase()} (${extension})`, extensions: [extension] }]
      : undefined,
  });
  if (path === null) {
    return { status: 'cancelled' };
  }

  await writeTextFile(path, content);
  return { status: 'saved', path };
}

/**
 * Picks a text file with the native open dialog in Tauri or the browser file
 * input. Returns null when the user cancels.
 */
export async function pickTextFile(options: TextFileDialogOptions): Promise<PickedTextFile | null> {
  if (isTauriRuntime()) {
    const [{ open }, { readTextFile }] = await Promise.all([
      import('@tauri-apps/plugin-dialog'),
      import('@tauri-apps/plugin-fs'),
    ]);
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: options.filterName, extensions: [options.extension] }],
    });
    if (path === null || Array.isArray(path)) {
      return null;
    }
    const content = await readTextFile(path);
    return { name: fileNameFromPath(path, options.fallbackName), content };
  }

  return new Promise<PickedTextFile | null>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = `.${options.extension},application/json`;
    input.style.display = 'none';
    let settled = false;
    const finish = (result: PickedTextFile | null) => {
      if (settled) {
        return;
      }
      settled = true;
      input.remove();
      resolve(result);
    };
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        finish(null);
        return;
      }
      file
        .text()
        .then((content) => finish({ name: file.name, content }))
        .catch(() => finish(null));
    });
    input.addEventListener('cancel', () => finish(null));
    document.body.append(input);
    input.click();
  });
}
