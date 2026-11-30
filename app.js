const endpoint = 'https://api.svenweb.cc/api/images/uploaded?link_id=RMT';
const paste = document.querySelector('#paste');
const receive = document.querySelector('#receive');
const status = document.querySelector('#status');
const home = document.querySelector('#home');
const received = document.querySelector('#received');
const readOptions = { cache: 'no-store', credentials: 'omit' };
let imageVersion;
let imageUrl;

function storedVersion(response) {
  return response.headers.get('etag') ?? [
    response.headers.get('last-modified'),
    response.headers.get('content-length'),
  ].join(':');
}

async function checkForImage() {
  try {
    const head = await fetch(endpoint, { ...readOptions, method: 'HEAD' });
    if (head.status === 404) {
      imageVersion = undefined;
      status.textContent = 'Waiting for an image…';
      return;
    }
    if (!head.ok) throw new Error(`HTTP ${head.status}`);

    const version = storedVersion(head);
    if (version !== ':' && version === imageVersion) {
      status.textContent = 'Ready to receive the next image.';
      return;
    }

    const response = await fetch(endpoint, readOptions);
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) {
      throw new Error('The endpoint did not return an image.');
    }
    const nextUrl = URL.createObjectURL(await response.blob());
    received.src = nextUrl;
    received.hidden = false;
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = nextUrl;
    imageVersion = storedVersion(response);
    status.textContent = 'Ready to receive the next image.';
  } catch {
    status.textContent = 'Could not check for images. Retrying…';
  } finally {
    setTimeout(checkForImage, 1500);
  }
}

receive.addEventListener('click', () => {
  if (paste.disabled || receive.hidden) return;
  paste.hidden = receive.hidden = true;
  status.textContent = 'Checking for images…';
  void checkForImage();
});

async function pasteImage(readImage) {
  if (paste.disabled || paste.hidden || !home.hidden) return;
  paste.disabled = receive.disabled = true;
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

    home.src = './homescreen.jpg';
    document.querySelector('#gate').hidden = true;
    home.hidden = false;
    home.focus();
  } catch (error) {
    status.textContent = error instanceof TypeError
      ? 'Could not reach the upload server. Paste again to retry.'
      : `Could not continue. ${error.message}`;
  } finally {
    paste.disabled = receive.disabled = false;
  }
}

paste.addEventListener('click', () => pasteImage(async () => {
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find(type => type.startsWith('image/'));
    if (type) return item.getType(type);
  }
}));

document.addEventListener('paste', event => {
  if (paste.hidden) return;
  const clipboard = event.clipboardData;
  const image = Array.from(clipboard?.files ?? []).find(file => file.type.startsWith('image/'))
    ?? Array.from(clipboard?.items ?? [])
      .find(item => item.kind === 'file' && item.type.startsWith('image/'))?.getAsFile();
  event.preventDefault();
  void pasteImage(() => image);
});
