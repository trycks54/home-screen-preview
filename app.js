const aura = window.Aura;
const pair = document.querySelector('#pair');
const room = document.querySelector('#room');
const roomCode = document.querySelector('#room-code');
const paste = document.querySelector('#paste');
const status = document.querySelector('#status');
const received = document.querySelector('#received');
const chunkSize = 8192;
const maxImageSize = 10 * 1024 * 1024;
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

async function connect(nextRole, code) {
  pair.hidden = true;
  role = nextRole;
  status.textContent = 'Connecting…';
  try {
    const options = { room: `home-preview-${code.toLowerCase()}`, name: nextRole === 'receiver' ? 'Receiver' : 'Sender' };
    if (nextRole === 'receiver') {
      roomCode.textContent = code;
      roomCode.hidden = false;
      await aura.peer.host(options);
      if (!peerId) status.textContent = 'Enter this Aura code on the sending iPhone.';
    } else {
      const host = await aura.peer.join({ ...options, timeout: 20 });
      updateConnection(host.id);
    }
  } catch (error) {
    await aura.peer.leave().catch(() => {});
    role = peerId = undefined;
    roomCode.hidden = paste.hidden = true;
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

async function sendImage(readImage) {
  if (paste.disabled || role !== 'sender' || !peerId) return;
  paste.disabled = true;
  try {
    const image = await readImage();
    if (!image?.size) throw new Error('Copy a photo or screenshot first, then tap Paste and send.');
    if (!/^image\/(png|jpeg|webp|gif|avif|heic|heif)$/.test(image.type)) throw new Error('Copy a photo or screenshot in a supported image format.');
    if (image.size > maxImageSize) throw new Error('Choose an image smaller than 10 MB.');
    const id = crypto.randomUUID();
    const target = { to: peerId };
    status.textContent = 'Sending image…';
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

  document.querySelector('#receive').addEventListener('click', () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from(crypto.getRandomValues(new Uint8Array(8)), value => alphabet[value % alphabet.length]).join('');
    void connect('receiver', code);
  });
  pair.addEventListener('submit', event => {
    event.preventDefault();
    const code = room.value.trim().toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
      status.textContent = 'Enter the eight-character code from the receiving iPhone.';
      return;
    }
    void connect('sender', code);
  });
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
