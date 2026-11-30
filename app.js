const endpoint = 'https://api.svenweb.cc/api/images/uploaded?link_id=RMT';
const paste = document.querySelector('#paste');
const status = document.querySelector('#status');
const home = document.querySelector('#home');

async function storedImageVersion() {
  const response = await fetch(endpoint, { method: 'HEAD', cache: 'no-store', credentials: 'omit' });
  if (response.status === 404) return 'missing';
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) return null;
  const modified = response.headers.get('last-modified');
  return modified ? `${modified}:${response.headers.get('content-length')}` : null;
}

async function pasteImage(readImage) {
  if (paste.disabled || !home.hidden) return;
  paste.disabled = true;
  status.textContent = '';
  try {
    let image;
    try {
      image = await readImage();
    } catch {
      status.textContent = 'Allow Safari to paste when prompted, then try again. With a keyboard, use Ctrl+V or ⌘+V.';
      return;
    }
    if (!image?.size) {
      status.textContent = 'Copy a photo or screenshot first, then try again.';
      return;
    }

    status.textContent = 'Sending image…';
    const previousVersion = await storedImageVersion().catch(() => null);
    const body = new FormData();
    const extension = image.type === 'image/jpeg' ? 'jpg' : image.type.slice(6).split('+')[0];
    body.append('image', image, image.name || `clipboard.${extension}`);
    const response = await fetch(endpoint, { method: 'POST', body, credentials: 'omit' });
    const result = response.headers.get('content-type')?.includes('application/json')
      ? await response.json().catch(() => null)
      : null;
    if (!response.ok || result?.success === false || result?.error) {
      const detail = typeof result?.error === 'string' ? result.error : result?.message;
      throw new Error(detail || `Server returned HTTP ${response.status}.`);
    }

    status.textContent = 'Checking saved image…';
    const savedVersion = await storedImageVersion().catch(() => null);
    if (!previousVersion || !savedVersion || savedVersion === 'missing') {
      throw new Error('The API accepted the upload, but the saved image could not be verified.');
    }
    if (savedVersion === previousVersion) {
      throw new Error('The API accepted the upload, but the stored image did not change.');
    }

    home.src = './homescreen.jpg';
    document.querySelector('#gate').hidden = true;
    home.hidden = false;
    home.focus();
  } catch (error) {
    status.textContent = error instanceof TypeError
      ? 'Could not reach the upload server. Paste again to retry.'
      : `Could not continue. ${error.message}`;
  } finally {
    paste.disabled = false;
  }
}

paste.addEventListener('click', () => pasteImage(async () => {
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find(type => type.startsWith('image/'));
    if (type) return item.getType(type);
  }
}));

document.addEventListener('paste', event => {
  const clipboard = event.clipboardData;
  const image = Array.from(clipboard?.files ?? []).find(file => file.type.startsWith('image/'))
    ?? Array.from(clipboard?.items ?? [])
      .find(item => item.kind === 'file' && item.type.startsWith('image/'))?.getAsFile();
  event.preventDefault();
  void pasteImage(() => image);
});
