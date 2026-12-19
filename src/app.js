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
let isTargetFound = false;

function getCameraVideo() {
  const videos = Array.from(document.querySelectorAll('video'));
  return (
    videos.find((v) => v.id !== 'anim-video' && (v.srcObject || v.videoWidth > 0)) || null
  );
}

function applyOverlayBlendMode() {
  const mesh = videoPlane?.getObject3D('mesh');
  if (!mesh?.material) return;
  // Jika video overlay berlatar hitam, 'normal' bisa menutupi label;
  // gunakan THREE.NormalBlending untuk transparan/alpha, atau AdditiveBlending untuk efek cahaya di atas latar hitam.
  mesh.material.transparent = true;
  mesh.material.depthWrite = false;
  mesh.material.needsUpdate = true;
  if (mesh.material.map) {
    mesh.material.map.needsUpdate = true;
  }
}

function syncPlaneAspectToVideo() {
  if (!animVideo || !videoPlane) return;
  const vw = animVideo.videoWidth;
  const vh = animVideo.videoHeight;
  if (!vw || !vh) return;
  const ratio = vw / vh;
  const baseWidth = 1;
  const height = Number((baseWidth / ratio).toFixed(4));
  videoPlane.setAttribute('width', baseWidth);
  videoPlane.setAttribute('height', height);
}

animVideo?.addEventListener('loadedmetadata', syncPlaneAspectToVideo);
animVideo?.addEventListener('playing', applyOverlayBlendMode);
animVideo?.addEventListener('loadeddata', applyOverlayBlendMode);

targetEl?.addEventListener('targetFound', async () => {
  isTargetFound = true;
  statusEl.textContent = 'Target terdeteksi — memuat video AR...';

  if (!animVideo) return;
  animVideo.muted = true;
  animVideo.playsInline = true;

  try {
    await animVideo.play();
    syncPlaneAspectToVideo();
    applyOverlayBlendMode();
    if (animVideo.readyState >= 2) {
      videoPlane?.setAttribute('visible', true);
    }
    statusEl.textContent = 'Target terdeteksi — video AR aktif';
  } catch (err) {
    console.warn('Autoplay diblokir:', err);
    statusEl.textContent = 'Ketuk layar untuk memutar video AR';
  }
});

targetEl?.addEventListener('targetLost', () => {
  isTargetFound = false;
  if (!isRecording) {
    statusEl.textContent = 'Target hilang — arahkan ulang ke label kemasan';
  }
  videoPlane?.setAttribute('visible', false);
  animVideo?.pause();
});

document.body.addEventListener(
  'touchstart',
  async () => {
    if (!isTargetFound || !animVideo) return;
    if (animVideo.paused) {
      try {
        await animVideo.play();
        syncPlaneAspectToVideo();
        applyOverlayBlendMode();
        videoPlane?.setAttribute('visible', true);
        statusEl.textContent = 'Target terdeteksi — video AR aktif';
      } catch (_) {}
    }
  },
  { passive: true }
);

function drawCover(ctx, source, sw, sh, dw, dh) {
  if (!sw || !sh) return;
  const srcRatio = sw / sh;
  const dstRatio = dw / dh;
  let sx = 0;
  let sy = 0;
  let sWidth = sw;
  let sHeight = sh;

  if (srcRatio > dstRatio) {
    sWidth = sh * dstRatio;
    sx = (sw - sWidth) / 2;
  } else {
    sHeight = sw / dstRatio;
    sy = (sh - sHeight) / 2;
  }
  ctx.drawImage(source, sx, sy, sWidth, sHeight, 0, 0, dw, dh);
}

function pickSupportedMimeType() {
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  return (
    candidates.find((type) => window.MediaRecorder && MediaRecorder.isTypeSupported(type)) || ''
  );
}

function startRecording() {
  const glCanvas = sceneEl?.canvas;
  const cameraVideo = getCameraVideo();
  if (!glCanvas) {
    statusEl.textContent = 'Canvas AR belum siap';
    return;
  }

  // Gunakan rasio viewport aktual agar hasil rekaman tidak gepeng/terlalu tinggi
  const rect = sceneEl.getBoundingClientRect();
  const viewW = Math.max(320, Math.round(rect.width || window.innerWidth));
  const viewH = Math.max(320, Math.round(rect.height || window.innerHeight));
  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(viewW, viewH));
  const width = Math.round(viewW * scale);
  const height = Math.round(viewH * scale);

  const compCanvas = document.createElement('canvas');
  compCanvas.width = width;
  compCanvas.height = height;
  const ctx = compCanvas.getContext('2d');

  const drawFrame = () => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);

    if (cameraVideo && cameraVideo.readyState >= 2) {
      drawCover(
        ctx,
        cameraVideo,
        cameraVideo.videoWidth,
        cameraVideo.videoHeight,
        width,
        height
      );
    }

    if (glCanvas.width && glCanvas.height) {
      drawCover(ctx, glCanvas, glCanvas.width, glCanvas.height, width, height);
    }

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
    mediaRecorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);
  } catch (err) {
    statusEl.textContent = 'Browser tidak mendukung perekaman AR';
    console.error(err);
    return;
  }

  mediaRecorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) recordedChunks.push(e.data);
  };

  mediaRecorder.onstop = () => {
    const type = mediaRecorder?.mimeType || mimeType || 'video/webm';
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
  const isMp4 = (mediaRecorder?.mimeType || '').includes('mp4');
  a.href = lastBlobUrl;
  a.download = `ar-scan-${Date.now()}.${isMp4 ? 'mp4' : 'webm'}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
});
