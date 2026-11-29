import * as THREE from 'three';
import { ParallaxBarrierEffect } from 'three/addons/effects/ParallaxBarrierEffect.js';

let camera;
let scene;
let renderer;
let effect;

const spheres = [];
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const baseSphereColor = new THREE.Color(0xffffff);

let mouseX = 0;
let mouseY = 0;
let windowHalfX = window.innerWidth / 2;
let windowHalfY = window.innerHeight / 2;

let audioContext = null;
let masterGain = null;
let reverb = null;
let reverbGain = null;
let echoDelay = null;
let echoFeedback = null;
let echoWet = null;
let audioReady = false;

let handLandmarker = null;
let imageSegmenter = null;
let cameraStream = null;
let handVideo = null;
let personLayer = null;
let personLayerContext = null;
let segmentationMaskCanvas = null;
let segmentationMaskContext = null;
let handTrackingActive = false;
let lastVideoTime = -1;
const fingertipContacts = new Map();

document.addEventListener('pointermove', onPointerMove, { passive: true });
document.addEventListener('pointerdown', onPointerDown);

init();

function init() {
  camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / window.innerHeight,
    0.01,
    100
  );
  camera.position.z = 3;

  const path = '../textures/cube/pisa/';
  const format = '.png';
  const textureUrls = [
    path + 'px' + format,
    path + 'nx' + format,
    path + 'py' + format,
    path + 'ny' + format,
    path + 'pz' + format,
    path + 'nz' + format
  ];

  scene = new THREE.Scene();
  // Fondo visible desde el primer fotograma, incluso si falla la textura externa.
  scene.background = new THREE.Color(0x080b14);

  const textureCube = new THREE.CubeTextureLoader().load(
    textureUrls,
    (texture) => {
      scene.background = texture;
      document.body.classList.add('environment-ready');
    },
    undefined,
    (error) => console.error('No se pudo cargar el entorno cúbico de Pisa:', error)
  );

  const geometry = new THREE.SphereGeometry(0.1, 32, 16);

  for (let i = 0; i < 500; i++) {
    // Material individual para que el cambio de color afecte solo a la esfera tocada.
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      envMap: textureCube
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.sphereIndex = i;
    mesh.userData.tint = new THREE.Color().setHSL(
      (0.08 + (i % 7) * 0.105) % 1,
      0.42,
      0.68
    );
    mesh.userData.flash = 0;

    mesh.position.x = Math.random() * 10 - 5;
    mesh.position.y = Math.random() * 10 - 5;
    mesh.position.z = Math.random() * 10 - 5;

    const scale = Math.random() * 3 + 1;
    mesh.scale.setScalar(scale);

    scene.add(mesh);
    spheres.push(mesh);
  }

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  document.body.appendChild(renderer.domElement);

  effect = new ParallaxBarrierEffect(renderer);
  effect.setSize(window.innerWidth || 2, window.innerHeight || 2);

  window.addEventListener('resize', onWindowResize);
  createCameraControls();
  renderer.setAnimationLoop(animate);
}

function onWindowResize() {
  windowHalfX = window.innerWidth / 2;
  windowHalfY = window.innerHeight / 2;

  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  effect.setSize(window.innerWidth, window.innerHeight);
  resizePersonLayer();
}

function onPointerMove(event) {
  mouseX = (event.clientX - windowHalfX) / 100;
  mouseY = (event.clientY - windowHalfY) / 100;
}

async function onPointerDown(event) {
  pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(event.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const intersections = raycaster.intersectObjects(spheres, false);
  if (intersections.length) activateSphere(intersections[0].object);
}

async function activateSphere(sphere) {
  if (!sphere) return;
  sphere.userData.flash = 1;
  if (!audioContext) initAudio();
  if (!audioContext) return;
  if (audioContext.state === 'suspended') await audioContext.resume();
  audioReady = true;
  playBowlTone(sphere);
  document.body.classList.add('audio-ready');
}

function onKeyDown(event) {
  if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
  const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, '5': 4, '6': 5, '7': 6, '8': 7, '9': 8, '0': 9 };
  if (Object.prototype.hasOwnProperty.call(keyMap, event.key)) {
    activateSphere(spheres[keyMap[event.key]]);
  }
}

function createCameraControls() {
  const controls = document.createElement('div');
  controls.id = 'interaction-controls';
  controls.innerHTML = '<button id="camera-toggle" type="button">Activar cámara</button><span id="camera-status">Mouse y teclado 1–0 disponibles</span>';
  document.body.appendChild(controls);
  handVideo = document.createElement('video');
  handVideo.id = 'hand-camera';
  handVideo.autoplay = true;
  handVideo.playsInline = true;
  handVideo.muted = true;
  handVideo.setAttribute('aria-label', 'Vista previa de la cámara');
  handVideo.setAttribute('webkit-playsinline', 'true');
  // El video queda oculto: la imagen visible será una capa con transparencia real.
  handVideo.style.display = 'none';
  document.body.appendChild(handVideo);

  personLayer = document.createElement('canvas');
  personLayer.id = 'person-layer';
  personLayer.setAttribute('aria-hidden', 'true');
  personLayerContext = personLayer.getContext('2d', { alpha: true });
  document.body.appendChild(personLayer);
  resizePersonLayer();

  segmentationMaskCanvas = document.createElement('canvas');
  segmentationMaskContext = segmentationMaskCanvas.getContext('2d', { alpha: true });
  document.getElementById('camera-toggle').addEventListener('click', toggleHandCamera);
  document.addEventListener('keydown', onKeyDown);
}

async function toggleHandCamera() {
  const button = document.getElementById('camera-toggle');
  const status = document.getElementById('camera-status');

  // Si hay un stream, el botón siempre permite apagarlo, aunque el detector haya fallado.
  if (cameraStream) {
    handTrackingActive = false;
    cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
    document.body.classList.remove('camera-active');
    handVideo.pause();
    handVideo.srcObject = null;
    personLayerContext?.clearRect(0, 0, personLayer.width, personLayer.height);
    fingertipContacts.clear();
    button.textContent = 'Activar cámara';
    status.textContent = 'Cámara apagada · Mouse y teclado activos';
    return;
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    status.textContent = 'Este navegador no permite cámara aquí. Abrí la dirección localhost.';
    return;
  }

  button.disabled = true;
  status.textContent = 'Solicitando acceso a la cámara…';

  try {
    // Pedimos video sin restricciones de resolución ni orientación para maximizar compatibilidad.
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    } catch (firstError) {
      console.warn('Primer intento de cámara fallido; probando configuración básica.', firstError);
      cameraStream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
    }

    handVideo.srcObject = cameraStream;
    await new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('La cámara no entregó imagen en 8 segundos')), 8000);
      handVideo.onloadedmetadata = () => {
        handVideo.play().then(() => {
          window.clearTimeout(timeout);
          resolve();
        }).catch(error => {
          window.clearTimeout(timeout);
          reject(error);
        });
      };
    });
    const videoTrack = cameraStream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.onended = () => { status.textContent = 'La cámara se desconectó.'; };
      videoTrack.onmute = () => { status.textContent = 'La cámara está activa pero Windows no entrega video.'; };
      videoTrack.onunmute = () => { status.textContent = 'Señal de cámara recibida · cargando detector…'; };
    }
    document.body.classList.add('camera-active');
    button.textContent = 'Apagar cámara';
    status.textContent = 'Video recibido (' + handVideo.videoWidth + ' × ' + handVideo.videoHeight + ') · cargando detector…';

    // La cámara permanece encendida aunque falle la descarga del detector.
    try {
      if (!handLandmarker || !imageSegmenter) {
        const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm');
        const files = await vision.FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
        );

        if (!handLandmarker) {
          const handModel = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
          const handOptions = {
            baseOptions: { modelAssetPath: handModel, delegate: 'GPU' },
            runningMode: 'VIDEO',
            numHands: 2
          };
          try {
            handLandmarker = await vision.HandLandmarker.createFromOptions(files, handOptions);
          } catch (gpuError) {
            console.warn('GPU no disponible para manos; se probará CPU.', gpuError);
            handOptions.baseOptions.delegate = 'CPU';
            handLandmarker = await vision.HandLandmarker.createFromOptions(files, handOptions);
          }
        }

        if (!imageSegmenter) {
          const personModel = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter_landscape/float16/latest/selfie_segmenter_landscape.tflite';
          const segmentOptions = {
            baseOptions: { modelAssetPath: personModel, delegate: 'GPU' },
            runningMode: 'VIDEO',
            outputCategoryMask: false,
            outputConfidenceMasks: true
          };
          try {
            imageSegmenter = await vision.ImageSegmenter.createFromOptions(files, segmentOptions);
          } catch (gpuError) {
            console.warn('GPU no disponible para segmentación; se probará CPU.', gpuError);
            segmentOptions.baseOptions.delegate = 'CPU';
            imageSegmenter = await vision.ImageSegmenter.createFromOptions(files, segmentOptions);
          }
        }
      }

      handTrackingActive = true;
      lastVideoTime = -1;
      status.textContent = 'Cámara integrada · silueta y manos activas';
      trackHands();
    } catch (detectorError) {
      console.error('La cámara funciona, pero no se pudo cargar el detector de manos:', detectorError);
      handTrackingActive = false;
      status.textContent = 'Cámara encendida; falló el detector de manos. Revisá Internet/CDN y la consola (F12).';
    }
  } catch (error) {
    console.error('No se pudo iniciar la cámara:', error);
    cameraStream?.getTracks().forEach(track => track.stop());
    cameraStream = null;
    document.body.classList.remove('camera-active');
    handVideo.srcObject = null;
    handVideo.onloadedmetadata = null;
    const detail = error?.name === 'NotAllowedError'
      ? 'Chrome bloqueó el permiso. Permití Cámara en Configuración del sitio.'
      : error?.name === 'NotFoundError'
        ? 'Windows no detecta una cámara conectada.'
        : error?.name === 'NotReadableError'
          ? 'La cámara está ocupada por otra aplicación.'
          : error?.name === 'OverconstrainedError'
            ? 'La cámara rechazó la configuración de video.'
            : 'Error al iniciar cámara: ' + (error?.message || error?.name || 'desconocido');
    status.textContent = detail;
  } finally {
    button.disabled = false;
  }
}

function resizePersonLayer() {
  if (!personLayer || !personLayerContext) return;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.25);
  personLayer.width = Math.max(1, Math.round(window.innerWidth * pixelRatio));
  personLayer.height = Math.max(1, Math.round(window.innerHeight * pixelRatio));
  personLayerContext.setTransform(1, 0, 0, 1, 0, 0);
}

function drawCover(context, source, sourceWidth, sourceHeight, targetWidth, targetHeight) {
  const scale = Math.max(targetWidth / sourceWidth, targetHeight / sourceHeight);
  const drawWidth = sourceWidth * scale;
  const drawHeight = sourceHeight * scale;
  context.drawImage(
    source,
    (targetWidth - drawWidth) / 2,
    (targetHeight - drawHeight) / 2,
    drawWidth,
    drawHeight
  );
}

function renderPersonLayer(timestamp) {
  if (!imageSegmenter || !personLayerContext || handVideo.readyState < 2) return;

  try {
    imageSegmenter.segmentForVideo(handVideo, timestamp, (result) => {
      const mask = result.confidenceMasks?.[1] || result.confidenceMasks?.[0];
      if (!mask) return;

      const maskWidth = mask.width;
      const maskHeight = mask.height;
      const values = mask.getAsFloat32Array();
      if (!segmentationMaskCanvas || segmentationMaskCanvas.width !== maskWidth || segmentationMaskCanvas.height !== maskHeight) {
        segmentationMaskCanvas.width = maskWidth;
        segmentationMaskCanvas.height = maskHeight;
      }

      const imageData = segmentationMaskContext.createImageData(maskWidth, maskHeight);
      for (let i = 0; i < values.length; i++) {
        // Umbral suave para conservar bordes de pelo y ropa sin mostrar el fondo.
        const confidence = Math.max(0, Math.min(1, (values[i] - 0.28) / 0.48));
        const alpha = confidence * confidence * (3 - 2 * confidence);
        const offset = i * 4;
        imageData.data[offset] = 255;
        imageData.data[offset + 1] = 255;
        imageData.data[offset + 2] = 255;
        imageData.data[offset + 3] = Math.round(alpha * 255);
      }
      segmentationMaskContext.putImageData(imageData, 0, 0);

      const ctx = personLayerContext;
      const width = personLayer.width;
      const height = personLayer.height;
      ctx.clearRect(0, 0, width, height);

      // Video y máscara usan exactamente el mismo recorte y espejo.
      ctx.save();
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
      drawCover(ctx, handVideo, handVideo.videoWidth, handVideo.videoHeight, width, height);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.filter = 'blur(1.4px)';
      drawCover(ctx, segmentationMaskCanvas, maskWidth, maskHeight, width, height);
      ctx.restore();
      ctx.filter = 'none';
      ctx.globalCompositeOperation = 'source-over';
    });
  } catch (error) {
    console.warn('No se pudo actualizar la silueta de cámara:', error);
  }
}

function trackHands() {
  if (!handTrackingActive || !handLandmarker || handVideo.readyState < 2) {
    if (handTrackingActive) requestAnimationFrame(trackHands);
    return;
  }

  if (handVideo.currentTime !== lastVideoTime) {
    lastVideoTime = handVideo.currentTime;
    const frameTimestamp = performance.now();
    const result = handLandmarker.detectForVideo(handVideo, frameTimestamp);
    renderPersonLayer(frameTimestamp);
    const tips = [4, 8, 12, 16, 20];
    const activeContacts = new Set();

    (result.landmarks || []).forEach((landmarks, handIndex) => {
      tips.forEach((landmarkIndex) => {
        const contactId = handIndex + '-' + landmarkIndex;
        activeContacts.add(contactId);
        const tip = landmarks[landmarkIndex];
        pointer.set(1 - tip.x * 2, 1 - tip.y * 2);
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(spheres, false);
        const sphere = hits.length ? hits[0].object : null;
        const previous = fingertipContacts.get(contactId);
        const currentId = sphere ? sphere.userData.sphereIndex : -1;
        if (sphere && currentId !== previous) activateSphere(sphere);
        fingertipContacts.set(contactId, currentId);
      });
    });

    for (const contactId of fingertipContacts.keys()) {
      if (!activeContacts.has(contactId)) fingertipContacts.delete(contactId);
    }
  }

  requestAnimationFrame(trackHands);
}

function initAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;

  audioContext = new AudioContextClass();

  masterGain = audioContext.createGain();
  masterGain.gain.value = 0.66;
  masterGain.connect(audioContext.destination);

  // Reverberación larga y cálida, generada en el navegador.
  reverb = audioContext.createConvolver();
  const reverbLength = Math.floor(audioContext.sampleRate * 9);
  const impulse = audioContext.createBuffer(2, reverbLength, audioContext.sampleRate);
  for (let channel = 0; channel < impulse.numberOfChannels; channel++) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < reverbLength; i++) {
      const fade = Math.pow(1 - i / reverbLength, 2.35);
      data[i] = (Math.random() * 2 - 1) * fade;
    }
  }
  reverb.buffer = impulse;
  reverbGain = audioContext.createGain();
  reverbGain.gain.value = 0.68;
  reverb.connect(reverbGain);
  reverbGain.connect(audioContext.destination);

  // Eco con repeticiones suaves y decrecientes.
  echoDelay = audioContext.createDelay(1.5);
  echoDelay.delayTime.value = 0.48;
  echoFeedback = audioContext.createGain();
  echoFeedback.gain.value = 0.34;
  echoWet = audioContext.createGain();
  echoWet.gain.value = 0.58;
  echoDelay.connect(echoFeedback);
  echoFeedback.connect(echoDelay);
  echoDelay.connect(echoWet);
  echoWet.connect(audioContext.destination);
}

function playBowlTone(sphere) {
  if (!audioContext) return;

  const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
  const index = sphere.userData.sphereIndex ?? 0;
  const semitones = scale[index % scale.length] + (Math.floor(index / scale.length) % 2) * 12;
  const fundamental = 110 * Math.pow(2, semitones / 12);
  const now = audioContext.currentTime;
  const instrument = index % 3;

  const voiceBus = audioContext.createGain();
  voiceBus.gain.setValueAtTime(0.0001, now);
  voiceBus.gain.exponentialRampToValueAtTime(instrument === 0 ? 0.19 : 0.14, now + 0.025);
  voiceBus.gain.exponentialRampToValueAtTime(0.0001, now + (instrument === 0 ? 8.5 : 5.8));
  voiceBus.connect(masterGain);
  voiceBus.connect(reverb);
  voiceBus.connect(echoDelay);

  if (instrument === 0) {
    // Cuenco tibetano: parciales metálicos y batimientos lentos.
    const partials = [
      { ratio: 1, level: 0.72 },
      { ratio: 2.01, level: 0.25 },
      { ratio: 3.96, level: 0.13 },
      { ratio: 5.43, level: 0.07 },
      { ratio: 6.8, level: 0.04 }
    ];
    partials.forEach(({ ratio, level }, partialIndex) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(fundamental * ratio, now);
      if (partialIndex > 0) {
        oscillator.frequency.linearRampToValueAtTime(fundamental * ratio * 0.997, now + 5);
      }
      gain.gain.value = level;
      oscillator.connect(gain);
      gain.connect(voiceBus);
      oscillator.start(now);
      oscillator.stop(now + 8.6);
      oscillator.addEventListener('ended', () => {
        oscillator.disconnect();
        gain.disconnect();
      }, { once: true });
    });
  } else if (instrument === 1) {
    // Sitar: ataque pulsado, cuerda brillante y leve zumbido armónico.
    [1, 2.02, 3.01, 4.08, 5.4].forEach((ratio, partialIndex) => {
      const oscillator = audioContext.createOscillator();
      const partialGain = audioContext.createGain();
      const filter = audioContext.createBiquadFilter();
      oscillator.type = partialIndex < 2 ? 'sawtooth' : 'triangle';
      oscillator.frequency.setValueAtTime(fundamental * ratio, now);
      oscillator.detune.setValueAtTime(partialIndex * 2.5, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(3600 - partialIndex * 420, now);
      filter.Q.value = 1.4;
      partialGain.gain.setValueAtTime(0.0001, now);
      partialGain.gain.exponentialRampToValueAtTime(0.18 / (partialIndex + 1), now + 0.012);
      partialGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.4 + partialIndex * 0.12);
      oscillator.connect(filter);
      filter.connect(partialGain);
      partialGain.connect(voiceBus);
      oscillator.start(now);
      oscillator.stop(now + 2.7 + partialIndex * 0.12);
      oscillator.addEventListener('ended', () => {
        oscillator.disconnect();
        filter.disconnect();
        partialGain.disconnect();
      }, { once: true });
    });
  } else {
    // Tanpura: pulsos graves y quintas abiertas, con una cola meditativa.
    [1, 1.5, 2, 3].forEach((ratio, partialIndex) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = partialIndex === 0 ? 'triangle' : 'sine';
      oscillator.frequency.setValueAtTime(fundamental * ratio, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.12 / (partialIndex + 1), now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 4.2);
      oscillator.connect(gain);
      gain.connect(voiceBus);
      oscillator.start(now);
      oscillator.stop(now + 4.3);
      oscillator.addEventListener('ended', () => {
        oscillator.disconnect();
        gain.disconnect();
      }, { once: true });
    });
  }

  window.setTimeout(() => voiceBus.disconnect(), 11000);
}

function animate() {
  const timer = 0.0001 * performance.now();

  camera.position.x += (mouseX - camera.position.x) * 0.05;
  camera.position.y += (-mouseY - camera.position.y) * 0.05;
  camera.lookAt(scene.position);

  for (let i = 0; i < spheres.length; i++) {
    const sphere = spheres[i];
    sphere.position.x = 5 * Math.cos(timer + i);
    sphere.position.y = 5 * Math.sin(timer + i * 1.1);

    // Destello cromático sutil y breve; vuelve suavemente al acabado original.
    sphere.userData.flash *= 0.94;
    sphere.material.color.lerpColors(
      baseSphereColor,
      sphere.userData.tint,
      sphere.userData.flash * 0.72
    );
  }

  effect.render(scene, camera);
}

window.addEventListener('beforeunload', () => {
  effect?.dispose();
  renderer?.dispose();
  handTrackingActive = false;
  cameraStream?.getTracks().forEach(track => track.stop());
  handLandmarker?.close();
  imageSegmenter?.close();
  audioContext?.close();
});
