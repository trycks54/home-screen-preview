const endpoint = 'https://api.svenweb.cc/api/images/uploaded?link_id=RMT';
const form = document.querySelector('#upload');
const input = document.querySelector('#file');
const filename = document.querySelector('#filename');
const preview = document.querySelector('#preview');
const submit = document.querySelector('#submit');
const status = document.querySelector('#status');
const home = document.querySelector('#home');
let selected;
let previewUrl;
let uploading = false;

function selectPhoto(file) {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = undefined;
  preview.removeAttribute('src');
  selected = file?.type.startsWith('image/') && file.size > 0 ? file : undefined;
  preview.hidden = filename.hidden = !selected;
  submit.disabled = !selected;
  status.textContent = file && !selected ? 'Choose a nonempty image file.' : '';
  if (selected) {
    previewUrl = URL.createObjectURL(selected);
    preview.src = previewUrl;
    filename.textContent = selected.name;
  }
}

input.addEventListener('change', () => selectPhoto(input.files[0]));
document.addEventListener('paste', event => {
  if (uploading || !home.hidden) return;
  const image = Array.from(event.clipboardData?.files ?? []).find(file => file.type.startsWith('image/'));
  if (!image) return;
  event.preventDefault();
  input.value = '';
  selectPhoto(image);
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!selected || uploading) return;
  uploading = input.disabled = submit.disabled = true;
  status.textContent = 'Uploading photo…';
  const body = new FormData();
  body.append('image', selected, selected.name);
  const screen = new Image();
  screen.src = './homescreen.jpg';
  try {
    await screen.decode();
    const response = await fetch(endpoint, { method: 'POST', body, credentials: 'omit' });
    if (!response.ok) throw new Error(`Server returned HTTP ${response.status}.`);
    selectPhoto();
    input.value = '';
    home.src = screen.src;
    document.querySelector('#gate').hidden = true;
    home.hidden = false;
    home.focus();
  } catch (error) {
    status.textContent = error instanceof TypeError
      ? 'Could not reach the upload server. Check your connection and try again.'
      : `Could not continue. ${error.message}`;
  } finally {
    uploading = input.disabled = false;
    submit.disabled = !selected;
  }
});
