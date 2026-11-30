const endpoint = 'https://api.svenweb.cc/api/images/uploaded?link_id=RMT';
const choosePhoto = document.querySelector('#choose-photo');
const photo = document.querySelector('#photo');
const status = document.querySelector('#status');
const home = document.querySelector('#home');

choosePhoto.addEventListener('click', () => photo.click());

photo.addEventListener('change', async () => {
  const image = photo.files[0];
  photo.value = '';
  if (!image || choosePhoto.disabled || !home.hidden) return;
  if (!image.size || (image.type && !image.type.startsWith('image/'))) {
    status.textContent = 'Choose a photo or screenshot.';
    return;
  }

  choosePhoto.disabled = true;
  status.textContent = 'Sending image…';
  try {
    const screen = new Image();
    screen.src = './homescreen.jpg';
    await screen.decode();

    const body = new FormData();
    body.append('image', image);
    const response = await fetch(endpoint, { method: 'POST', body, credentials: 'omit' });
    if (!response.ok) throw new Error(`Server returned HTTP ${response.status}.`);

    home.src = screen.src;
    document.querySelector('#gate').hidden = true;
    home.hidden = false;
    home.focus();
  } catch (error) {
    status.textContent = error instanceof TypeError
      ? 'Could not reach the upload server. Choose your image again to retry.'
      : `Could not continue. ${error.message}`;
  } finally {
    choosePhoto.disabled = false;
  }
});
