const aura = window.Aura;
const pair = document.querySelector('#pair');
const paste = document.querySelector('#paste');
const status = document.querySelector('#status');
const received = document.querySelector('#received');
const room = 'trycks54-home-screen-preview';
const chunkSize = 24 * 1024;
const maxImageSize = 10 * 1024 * 1024;
const targetImageSize = 96 * 1024;
let role;
let peerId;
let incoming;
let receipt;
let receivedUrl;

function updateConnection(id) {
  peerId = id;
  paste.hidden = role !== 'sender' || !id;
  status.textContent = id
    ? (role === 'receiver' ? 'Connected. Waiting for an image…' : '')
    : 'Disconnected. Keep both phones nearby and reload to pair again.';
}

async function connect(nextRole) {
  if (role) return;
  pair.hidden = true;
  role = nextRole;
  status.textContent = 'Connecting…';
  try {
    const options = { room, name: nextRole === 'receiver' ? 'Receiver' : 'Sender' };
    if (nextRole === 'receiver') {
      await aura.peer.host(options);
      if (!peerId) status.textContent = 'Waiting for a nearby sending iPhone…';
    } else {
      status.textContent = 'Looking for a nearby receiving iPhone…';
      const host = await aura.peer.join({ ...options, timeout: 20 });
      updateConnection(host.id);
    }
  } catch (error) {
    await aura.peer.leave().catch(() => {});
    role = peerId = undefined;
    paste.hidden = true;
    pair.hidden = false;
    status.textContent = error.message || 'Could not connect. Check Bluetooth and try again.';
  }
}

async function receiveMessage({ from, kind, data }) {
  if (from !== peerId) return;
  if (role === 'sender') {
    if (kind === 'json' && data?.type === 'image-received' && data.id === receipt?.id) receipt.resolve();
    return;
  }
  if (kind === 'json' && data?.type === 'image-start') {
    if (typeof data.id !== 'string' || typeof data.mime !== 'string' || !/^image\/(png|jpeg|webp|gif|avif|heic|heif)$/.test(data.mime)
      || !Number.isInteger(data.size) || data.size < 1 || data.size > maxImageSize) return;
    incoming = { id: data.id, mime: data.mime, bytes: new Uint8Array(data.size), offset: 0 };
    status.textContent = 'Receiving image…';
    return;
  }
  if (!incoming) return;
  if (kind === 'binary') {
    if (!ArrayBuffer.isView(data) || !data.byteLength || incoming.offset + data.byteLength > incoming.bytes.length) {
      incoming = undefined;
      status.textContent = 'The incoming image was incomplete.';
      return;
    }
    incoming.bytes.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), incoming.offset);
    incoming.offset += data.byteLength;
    return;
  }
  if (kind !== 'json' || data?.type !== 'image-end' || data.id !== incoming.id) return;
  const image = incoming;
  incoming = undefined;
  if (image.offset !== image.bytes.length) {
    status.textContent = 'The incoming image was incomplete.';
    return;
  }
  const nextUrl = URL.createObjectURL(new Blob([image.bytes], { type: image.mime }));
  const preview = new Image();
  preview.src = nextUrl;
  try {
    await preview.decode();
  } catch {
    URL.revokeObjectURL(nextUrl);
    status.textContent = 'This iPhone could not display the received image.';
    return;
  }
  if (receivedUrl) URL.revokeObjectURL(receivedUrl);
  receivedUrl = nextUrl;
  received.src = nextUrl;
  received.hidden = false;
  status.textContent = 'Image received.';
  await aura.peer.send({ type: 'image-received', id: image.id }, { to: from });
}

async function prepareImage(image) {
  if (image.size <= targetImageSize) return image;
  const sourceUrl = URL.createObjectURL(image);
  try {
    const source = new Image();
    source.src = sourceUrl;
    await source.decode();

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) return image;
    const longestEdge = Math.max(source.naturalWidth, source.naturalHeight);
    let smallest = image;
    for (const { edge, quality } of [
      { edge: 1440, quality: 0.82 },
      { edge: 1200, quality: 0.76 },
      { edge: 1000, quality: 0.7 },
    ]) {
      const scale = Math.min(1, edge / longestEdge);
      canvas.width = Math.max(1, Math.round(source.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(source.naturalHeight * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      const encoded = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (encoded?.size && encoded.size < smallest.size) smallest = encoded;
      if (smallest.size <= targetImageSize) break;
    }
    return smallest;
  } catch {
    return image;
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

async function sendImage(readImage) {
  if (paste.disabled || role !== 'sender' || !peerId) return;
  paste.disabled = true;
  try {
    const original = await readImage();
    if (!original?.size) throw new Error('Copy a photo or screenshot first, then tap Paste and send.');
    if (!/^image\/(png|jpeg|webp|gif|avif|heic|heif)$/.test(original.type)) throw new Error('Copy a photo or screenshot in a supported image format.');
    const target = { to: peerId };
    status.textContent = 'Preparing image…';
    const image = await prepareImage(original);
    if (image.size > maxImageSize) throw new Error('Choose an image smaller than 10 MB.');
    if (!target.to || peerId !== target.to) throw new Error('The receiving iPhone disconnected.');
    const id = crypto.randomUUID();
    status.textContent = `Sending image (${Math.ceil(image.size / 1024)} KB)…`;
    await aura.peer.send({ type: 'image-start', id, size: image.size, mime: image.type }, target);
    for (let offset = 0; offset < image.size; offset += chunkSize) {
      const bytes = new Uint8Array(await image.slice(offset, offset + chunkSize).arrayBuffer());
      await aura.peer.send(bytes, target);
      status.textContent = `Sending image… ${Math.min(100, Math.floor((offset + bytes.length) * 100 / image.size))}%`;
    }
    let timer;
    try {
      await new Promise((resolve, reject) => {
        receipt = { id, resolve, reject };
        timer = setTimeout(() => reject(new Error('The receiving iPhone did not confirm the image.')), 30000);
        aura.peer.send({ type: 'image-end', id }, target).catch(reject);
      });
    } finally {
      clearTimeout(timer);
      receipt = undefined;
    }
    const home = document.querySelector('#home');
    home.src = './homescreen.jpg';
    document.querySelector('#gate').hidden = true;
    home.hidden = false;
    home.focus();
  } catch (error) {
    status.textContent = error.message || 'Could not send the image.';
  } finally {
    paste.disabled = false;
  }
}

async function start() {
  try {
    if (!aura) throw new Error();
    await aura.capabilities();
  } catch {
    status.textContent = 'Open this page in Aura Browser, add it to Aura bookmarks, then reload.';
    return;
  }

  aura.on('peer.connected', ({ id }) => {
    if (role && !peerId) updateConnection(id);
  });
  aura.on('peer.disconnected', ({ id }) => {
    if (id !== peerId) return;
    incoming = undefined;
    receipt?.reject(new Error('The receiving iPhone disconnected.'));
    updateConnection(undefined);
  });
  aura.on('peer.message', message => {
    receiveMessage(message).catch(() => {
      status.textContent = 'Image received, but the sender could not be notified.';
    });
  });

  document.querySelector('#receive').addEventListener('click', () => connect('receiver'));
  document.querySelector('#send').addEventListener('click', () => connect('sender'));
  paste.addEventListener('click', () => sendImage(async () => {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find(type => type.startsWith('image/'));
        if (type) return item.getType(type);
      }
    } catch {
      throw new Error('Allow Aura Browser to paste when prompted, then try again.');
    }
  }));
  document.addEventListener('paste', event => {
    if (paste.hidden) return;
    const clipboard = event.clipboardData;
    const image = Array.from(clipboard?.files ?? []).find(file => file.type.startsWith('image/'))
      ?? Array.from(clipboard?.items ?? [])
        .find(item => item.kind === 'file' && item.type.startsWith('image/'))?.getAsFile();
    event.preventDefault();
    void sendImage(() => image);
  });
  pair.hidden = false;
}

void start();
