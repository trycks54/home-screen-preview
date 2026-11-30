const endpoint = 'https://api.svenweb.cc/api/images/uploaded?link_id=RMT';
const upload = document.querySelector('#upload');
const photo = document.querySelector('#photo');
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

async function uploadPhoto() {
  const image = photo.files[0];
  photo.value = '';
  if (!image || upload.disabled || !home.hidden) return;
  if (!image.size || (image.type && !image.type.startsWith('image/'))) {
    status.textContent = 'Choose a photo or screenshot.';
    return;
  }

  upload.disabled = true;
  status.textContent = 'Sending image…';
  try {
    const body = new FormData();
    body.append('image', image);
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
      ? 'Could not reach the upload server. Choose the photo again to retry.'
      : `Could not continue. ${error.message}`;
  } finally {
    upload.disabled = false;
  }
}

async function start() {
  const role = new URLSearchParams(location.search).get('role');
  let isSpectator = role === 'spectator';
  if (!isSpectator && role !== 'magician' && window.Aura) {
    try {
      const capabilities = await window.Aura.capabilities();
      isSpectator = capabilities.appClip === true;
    } catch {
      // A normal web page can receive images even when the Aura bridge is unavailable.
    }
  }

  if (isSpectator) {
    upload.hidden = false;
    upload.addEventListener('click', () => photo.click());
    photo.addEventListener('change', uploadPhoto);
  } else {
    status.textContent = 'Waiting for an image…';
    void checkForImage();
  }
}

void start();
