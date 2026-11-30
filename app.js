const endpoint = 'https://api.svenweb.cc/api/images/uploaded?link_id=RMT';
const paste = document.querySelector('#paste');
const pasteArea = document.querySelector('#paste-area');
const status = document.querySelector('#status');
const home = document.querySelector('#home');

async function pasteImage(readImage) {
  if (paste.disabled || !home.hidden) return;
  paste.disabled = true;
  status.textContent = '';

  try {
    let image;
    try {
      image = await readImage();
    } catch {
      status.textContent = 'Touch and hold the paste area, then tap Paste. With a keyboard, use Ctrl+V or ⌘+V.';
      return;
    }
    if (!image?.size) {
      status.textContent = 'Copy an image to your clipboard, then paste it here.';
      return;
    }

    status.textContent = 'Sending image…';
    const screen = new Image();
    screen.src = './homescreen.jpg';
    await screen.decode();

    const body = new FormData();
    const extension = image.type === 'image/jpeg' ? 'jpg' : image.type.slice(6).split('+')[0];
    body.append('image', image, image.name || `clipboard.${extension}`);
    const response = await fetch(endpoint, { method: 'POST', body, credentials: 'omit' });
    if (!response.ok) throw new Error(`Server returned HTTP ${response.status}.`);

    home.src = screen.src;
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

pasteArea.addEventListener('beforeinput', event => event.preventDefault());
