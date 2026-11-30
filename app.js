const endpoint = 'https://api.svenweb.cc/api/images/uploaded?link_id=RMT';
const upload = document.querySelector('#upload');
const photo = document.querySelector('#photo');
const status = document.querySelector('#status');
const home = document.querySelector('#home');
const received = document.querySelector('#received');
const enableSound = document.querySelector('#enable-sound');
const AudioContext = window.AudioContext || window.webkitAudioContext;
const readOptions = { cache: 'no-store', credentials: 'omit' };
const aura = window.Aura;
const cueRoom = 'hsp-rmt-cue';
let imageVersion;
let imageUrl;
let isSpectator = false;
let uploaded = false;
let uploadedPhotoUrl;
let spectatorFinished = false;
let peerId;
let cuePending = false;
let cueTimer;
let magicianCueReady = false;
let magicianGlitchStarted = false;
let audioContext;

async function prepareSound() {
  if (!AudioContext) return;
  try {
    audioContext ??= new AudioContext();
    await audioContext.resume();
    if (audioContext.state === 'running') enableSound.hidden = true;
  } catch {
    // The visual effect remains available if audio cannot be enabled.
  }
}

function playStatic() {
  if (audioContext?.state !== 'running') return;
  const duration = 0.45;
  const buffer = audioContext.createBuffer(1, Math.round(audioContext.sampleRate * duration), audioContext.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = (Math.random() * 2 - 1) * (i < samples.length / 3 ? 1 : 0.55);
  }
  const source = audioContext.createBufferSource();
  const gain = audioContext.createGain();
  const now = audioContext.currentTime;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.12, now + 0.02);
  gain.gain.linearRampToValueAtTime(0, now + duration);
  source.buffer = buffer;
  source.connect(gain);
  gain.connect(audioContext.destination);
  source.start(now);
}

async function playGlitch(image) {
  image.classList.add('glitch');
  try {
    playStatic();
  } catch {
    // A device audio interruption should not block the image switch.
  }
  await new Promise(resolve => setTimeout(resolve, 620));
  image.classList.remove('glitch');
}

function showHomeScreen() {
  if (!home.hidden) return;
  home.src = './homescreen.jpg';
  document.querySelector('#gate').hidden = true;
  home.hidden = false;
  home.focus();
}

async function finishMagician() {
  cuePending = true;
  magicianCueReady = true;
  if (received.hidden || magicianGlitchStarted || !home.hidden) return;
  clearTimeout(cueTimer);
  magicianGlitchStarted = true;
  await playGlitch(received);
  enableSound.hidden = true;
  showHomeScreen();
}

async function finishSpectator() {
  if (!uploaded || spectatorFinished || cuePending) return;
  cuePending = true;
  try {
    if (peerId) await aura.peer.send({ type: 'spectator-finished' }, { to: peerId });
    await playGlitch(home);
    home.src = uploadedPhotoUrl;
    home.alt = 'Photo uploaded from this iPhone';
    spectatorFinished = true;
  } finally {
    cuePending = false;
  }
}

async function volumePressed() {
  if (cuePending) return;
  if (isSpectator) {
    await finishSpectator().catch(() => {});
    return;
  }
  if (!home.hidden || received.hidden) return;
  if (!peerId) {
    await finishMagician();
    return;
  }
  cuePending = true;
  try {
    await aura.peer.send({ type: 'finish-spectator' }, { to: peerId });
    if (!magicianGlitchStarted) cueTimer = setTimeout(finishMagician, 1500);
  } catch {
    await finishMagician();
  }
}

async function startVolumeCue(capabilities) {
  if (!capabilities?.volumeButtons || !aura?.volumeButtons?.start) return;
  try {
    await aura.volumeButtons.start({ keepVolume: !capabilities.appClip });
  } catch {
    return;
  }
  aura.on('volumeButton', ({ button }) => {
    if (button === 'up' || button === 'down') void volumePressed();
  });
  if (!capabilities.peer) return;

  aura.on('peer.connected', ({ id }) => { peerId ??= id; });
  aura.on('peer.disconnected', ({ id }) => {
    if (id === peerId) peerId = undefined;
  });
  aura.on('peer.message', ({ from, kind, data }) => {
    if (!peerId || from !== peerId || kind !== 'json') return;
    if (isSpectator && data?.type === 'finish-spectator') {
      void finishSpectator().catch(() => {});
    } else if (!isSpectator && data?.type === 'spectator-finished') {
      clearTimeout(cueTimer);
      void finishMagician();
    }
  });

  const options = { room: cueRoom, name: isSpectator ? 'Spectator' : 'Magician' };
  if (!isSpectator) {
    await aura.peer.host(options);
    return;
  }
  while (!spectatorFinished) {
    if (!peerId) {
      try {
        const host = await aura.peer.join({ ...options, timeout: 15 });
        peerId ??= host.id;
      } catch {
        // The magician may open the page later.
      }
    }
    await new Promise(resolve => setTimeout(resolve, 1500));
  }
}

function storedVersion(response) {
  return response.headers.get('etag') ?? [
    response.headers.get('last-modified'),
    response.headers.get('content-length'),
  ].join(':');
}

async function checkForImage() {
  if (!home.hidden || magicianGlitchStarted) return;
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
    const image = await response.blob();
    if (magicianGlitchStarted) return;
    const nextUrl = URL.createObjectURL(image);
    received.src = nextUrl;
    received.hidden = false;
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = nextUrl;
    imageVersion = storedVersion(response);
    if (magicianCueReady) void finishMagician();
    status.textContent = 'Ready to receive the next image.';
  } catch {
    status.textContent = 'Could not check for images. Retrying…';
  } finally {
    if (home.hidden && !magicianGlitchStarted) setTimeout(checkForImage, 1500);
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

    uploadedPhotoUrl = URL.createObjectURL(image);
    uploaded = true;
    showHomeScreen();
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
  let capabilities;
  try {
    capabilities = await aura?.capabilities();
  } catch {
    // Uploading and polling also work outside the Aura bridge.
  }
  isSpectator = role === 'spectator' || (role !== 'magician' && capabilities?.appClip === true);
  void startVolumeCue(capabilities).catch(() => {});

  if (isSpectator) {
    upload.hidden = false;
    upload.addEventListener('click', () => {
      void prepareSound();
      photo.click();
    });
    photo.addEventListener('change', uploadPhoto);
  } else {
    enableSound.hidden = !AudioContext;
    enableSound.addEventListener('click', prepareSound);
    status.textContent = 'Waiting for an image…';
    void checkForImage();
  }
}

void start();
