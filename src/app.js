const targetEl = document.querySelector('#ar-target');
const sceneEl = document.querySelector('#ar-scene');
const videoPlane = document.querySelector('#video-plane');
const animVideo = document.querySelector('#anim-video');
const statusEl = document.querySelector('#status-text');
const btnRecord = document.querySelector('#btn-record');
const btnDownload = document.querySelector('#btn-download');

let mediaRecorder = null;
let recordedChunks = [];
let lastBlobUrl = null;
let compositeRaf = null;
let isRecording = false;

function refreshVideoTexture() {
  const mesh = videoPlane?.getObject3D('mesh');
  if (mesh?.material?.map) {
    mesh.material.map.needsUpdate = true;
  }
}

animVideo?.addEventListener('playing', refreshVideoTexture);
animVideo?.addEventListener('loadeddata', refreshVideoTexture);

targetEl?.addEventListener('targetFound', async () => {
  statusEl.textContent = 'Target terdeteksi — video AR aktif';
  videoPlane.setAttribute('visible', true);
  if (animVideo) {
    animVideo.muted = true;
    animVideo.playsInline = true;
    try {
      await animVideo.play();
      refreshVideoTexture();
    } catch (err) {
      console.warn('Autoplay diblokir:', err);
      statusEl.textContent = 'Target terdeteksi — ketuk layar untuk putar video';
    }
  }
});

targetEl?.addEventListener('targetLost', () => {
  if (!isRecording) {
    statusEl.textContent = 'Target hilang — arahkan ulang ke label kemasan';
  }
  videoPlane.setAttribute('visible', false);
  animVideo?.pause();
});

// Fallback ketuk layar untuk browser mobile yang ketat soal autoplay
document.body.addEventListener('touchstart', () => {
  if (animVideo && animVideo.paused && videoPlane.getAttribute('visible')) {
    animVideo.play().catch(() => {});
  }
}, { passive: true });

function pickSupportedMimeType() {
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  return candidates.find((type) => window.MediaRecorder && MediaRecorder.isTypeSupported(type)) || '';
}

function startRecording() {
  const glCanvas = sceneEl?.canvas;
  const cameraVideo = document.querySelector('video[autoplay], video:not(#anim-video)');
  if (!glCanvas) {
    statusEl.textContent = 'Canvas AR belum siap';
    return;
  }

  const width = glCanvas.width || window.innerWidth;
  const height = glCanvas.height || window.innerHeight;
  const compCanvas = document.createElement('canvas');
  compCanvas.width = width;
  compCanvas.height = height;
  const ctx = compCanvas.getContext('2d');

  const drawFrame = () => {
    ctx.clearRect(0, 0, width, height);
    if (cameraVideo && cameraVideo.readyState >= 2) {
      ctx.drawImage(cameraVideo, 0, 0, width, height);
    }
    ctx.drawImage(glCanvas, 0, 0, width, height);
    if (isRecording) {
      compositeRaf = requestAnimationFrame(drawFrame);
    }
  };

  recordedChunks = [];
  if (lastBlobUrl) {
    URL.revokeObjectURL(lastBlobUrl);
    lastBlobUrl = null;
  }
  btnDownload.disabled = true;

  const stream = compCanvas.captureStream(30);
  const mimeType = pickSupportedMimeType();
  try {
    mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  } catch (err) {
    statusEl.textContent = 'Browser tidak mendukung perekaman AR';
    console.error(err);
    return;
  }

  mediaRecorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) recordedChunks.push(e.data);
  };

  mediaRecorder.onstop = () => {
    const type = mimeType || 'video/webm';
    const blob = new Blob(recordedChunks, { type });
    lastBlobUrl = URL.createObjectURL(blob);
    btnDownload.disabled = false;
    statusEl.textContent = 'Rekaman selesai — siap diunduh';
  };

  isRecording = true;
  btnRecord.textContent = 'Stop';
  btnRecord.classList.add('recording');
  statusEl.textContent = 'Merekam AR...';
  drawFrame();
  mediaRecorder.start();
}

function stopRecording() {
  isRecording = false;
  cancelAnimationFrame(compositeRaf);
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop();
  }
  btnRecord.textContent = 'Rekam';
  btnRecord.classList.remove('recording');
}

btnRecord?.addEventListener('click', () => {
  if (!isRecording) {
    startRecording();
  } else {
    stopRecording();
  }
});

btnDownload?.addEventListener('click', () => {
  if (!lastBlobUrl) return;
  const a = document.createElement('a');
  const isMp4 = mediaRecorder?.mimeType?.includes('mp4');
  a.href = lastBlobUrl;
  a.download = `ar-scan-${Date.now()}.${isMp4 ? 'mp4' : 'webm'}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
});