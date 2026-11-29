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
let personLayerTexture = null;
let personLayerPlane = null;
let lastSegmentationTime = -Infinity;
let segmentationMaskCanvas = null;
let segmentationMaskContext = null;
let handTrackingActive = false;
let lastVideoTime = -1;
const fingertipContacts = new Map();
const handInteractionPoints = [];
const interactionPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const handWorldPoint = new THREE.Vector3();
const interactionRaycaster = new THREE.Raycaster();
const interactionDepthPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
let previousAnimationTime = 0;
let controlsHideTimer = null;
const personLayerDirection = new THREE.Vector3();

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
  // Restaurar el entorno cúbico original de Three.js (Pisa).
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
    mesh.userData.offsetX = 0;
    mesh.userData.offsetY = 0;
    mesh.userData.velocityX = 0;
    mesh.userData.velocityY = 0;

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
  controls.innerHTML = '<button id="camera-toggle" type="button">Activar cámara</button><label id="person-opacity-control" for="person-opacity"><span>Transparencia</span><input id="person-opacity" type="range" min="40" max="85" value="68" step="1" aria-label="Transparencia de la silueta"></label><span id="camera-status" aria-live="polite" hidden></span>';
  document.body.appendChild(controls);
  handVideo = document.createElement('video');
  handVideo.id = 'hand-camera';
  handVideo.autoplay = true;
  handVideo.playsInline = true;
  handVideo.muted = true;
  handVideo.setAttribute('aria-label', 'Vista previa de la cámara');
  handVideo.setAttribute('webkit-playsinline', 'true');
  // Video solo como fuente de análisis: nunca se dibuja como rectángulo en pantalla.
  handVideo.style.display = 'none';
  document.body.appendChild(handVideo);

  personLayer = document.createElement('canvas');
  personLayer.id = 'person-layer';
  personLayer.setAttribute('aria-hidden', 'true');
  personLayerContext = personLayer.getContext('2d', { alpha: true });
  document.body.appendChild(personLayer);
  resizePersonLayer();

  // Textura 3D: la silueta queda detrás de las esferas cercanas.
  personLayerTexture = new THREE.CanvasTexture(personLayer);
  personLayerTexture.colorSpace = THREE.SRGBColorSpace;
  const personLayerMaterial = new THREE.MeshBasicMaterial({
    map: personLayerTexture, transparent: true, opacity: 0.32,
    depthTest: true, depthWrite: false, side: THREE.DoubleSide
  });
  personLayerPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), personLayerMaterial);
  personLayerPlane.frustumCulled = false;
  scene.add(personLayerPlane);
  updatePersonLayerPlane();

  segmentationMaskCanvas = document.createElement('canvas');
  segmentationMaskContext = segmentationMaskCanvas.getContext('2d', { alpha: true });
  document.getElementById('camera-toggle').addEventListener('click', toggleHandCamera);
  document.addEventListener('pointermove', revealInteractionControls, { passive: true });
  document.addEventListener('pointerdown', revealInteractionControls, { passive: true });
  const opacityControl = document.getElementById('person-opacity');
  opacityControl.addEventListener('input', () => {
    if (personLayerPlane) personLayerPlane.material.opacity = 1 - Number(opacityControl.value) / 100;
  });
  document.addEventListener('keydown', onKeyDown);
}

async function toggleHandCamera() {
  const button = document.getElementById('camera-toggle');
  const status = document.getElementById('camera-status');

  // Crear y habilitar Web Audio directamente desde el clic del usuario.
  // Así Chrome no bloquea los sonidos que luego disparan las manos.
  if (!audioContext) initAudio();
  if (audioContext && audioContext.state === 'suspended') {
    try { await audioContext.resume(); } catch (audioError) {
      console.warn('El navegador todavía no habilitó el audio:', audioError);
    }
  }

  // Si hay un stream, el botón siempre permite apagarlo, aunque el detector haya fallado.
  if (cameraStream) {
    handTrackingActive = false;
    handInteractionPoints.length = 0;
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
    // Reanudar el contexto de audio si el navegador lo suspendió al activar la cámara.
    if (audioContext && audioContext.state === 'suspended') {
      try { await audioContext.resume(); } catch (audioError) { console.warn('No se pudo reanudar el audio:', audioError); }
    }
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
      status.textContent = 'Cámara conectada · preparando silueta…';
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

function revealInteractionControls() {
  const controls = document.getElementById('interaction-controls');
  if (!controls) return;
  controls.classList.add('controls-visible');
  window.clearTimeout(controlsHideTimer);
  const hideWhenIdle = () => {
    if (controls.matches(':hover')) {
      controlsHideTimer = window.setTimeout(hideWhenIdle, 450);
      return;
    }
    controls.classList.remove('controls-visible');
  };
  controlsHideTimer = window.setTimeout(hideWhenIdle, 2600);
}

function resizePersonLayer() {
  if (!personLayer || !personLayerContext) return;
  // Textura de menor resolución: reduce el aspecto de recorte digital demasiado nítido.
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 0.85);
  personLayer.width = Math.max(1, Math.round(window.innerWidth * pixelRatio));
  personLayer.height = Math.max(1, Math.round(window.innerHeight * pixelRatio));
  personLayerContext.setTransform(1, 0, 0, 1, 0, 0);
  updatePersonLayerPlane();
}

function updatePersonLayerPlane() {
  if (!personLayerPlane || !camera) return;
  // Más lejos, más pequeña y semitransparente: se integra con la escena
  // y reduce la separación estereoscópica que podía hacerla verse duplicada.
  // Profundidad intermedia: el plano queda dentro del volumen de las 500 esferas.
  // Con z de esferas entre -5 y 5, esta distancia permite oclusión desde ambos lados.
  const distance = 6.5;
  const height = 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const width = height * camera.aspect;
  camera.getWorldDirection(personLayerDirection);
  personLayerPlane.position.copy(camera.position).addScaledVector(personLayerDirection, distance);
  personLayerPlane.quaternion.copy(camera.quaternion);
  personLayerPlane.scale.set(width, height, 1);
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
  // Limitar segmentación a 8 fps para no saturar el procesamiento de audio y manos.
  if (timestamp - lastSegmentationTime < 125) return;
  lastSegmentationTime = timestamp;

  try {
    imageSegmenter.segmentForVideo(handVideo, timestamp, (result) => {
      // Selfie Segmenter: canal 0 = fondo, canal 1 = persona.
      const confidenceMasks = result.confidenceMasks || [];
      // Algunos modelos entregan dos canales (fondo/persona) y otros solo uno.
      const mask = (confidenceMasks.length > 1 ? confidenceMasks[1] : confidenceMasks[0]) || result.categoryMask;
      if (!mask) {
        document.getElementById('camera-status').textContent = 'MediaPipe no entregó una máscara de persona';
        result.close?.();
        return;
      }

      const maskWidth = mask.width;
      const maskHeight = mask.height;
      const floatValues = mask.getAsFloat32Array?.();
      const byteValues = mask.getAsUint8Array?.();
      const values = floatValues || byteValues;
      if (!maskWidth || !maskHeight || !values?.length) {
        console.warn('La máscara de persona llegó vacía o sin dimensiones.', mask);
        return;
      }
      if (!segmentationMaskCanvas || segmentationMaskCanvas.width !== maskWidth || segmentationMaskCanvas.height !== maskHeight) {
        segmentationMaskCanvas.width = maskWidth;
        segmentationMaskCanvas.height = maskHeight;
      }

      const imageData = segmentationMaskContext.createImageData(maskWidth, maskHeight);
      for (let i = 0; i < values.length; i++) {
        // Umbral suave para conservar bordes de pelo y ropa sin mostrar el fondo.
        const rawValue = floatValues ? values[i] : (values[i] > 0 ? 1 : 0);
        const confidence = Math.max(0, Math.min(1, (rawValue - 0.08) / 0.48));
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

      // Recuperar el encuadre completo: el zoom se controla por el tamaño del plano 3D,
      // no reduciendo el cuerpo dentro de la textura de cámara.
      const subjectScale = 1.0;
      const subjectWidth = width * subjectScale;
      const subjectHeight = height * subjectScale;
      const insetX = (width - subjectWidth) / 2;
      const insetY = (height - subjectHeight) / 2;

      ctx.save();
      ctx.translate(width - insetX, insetY);
      ctx.scale(-1, 1);
      // Calcular UN solo recorte normalizado desde el video y reutilizarlo
      // para la máscara. Nunca recortar video y máscara por separado:
      // si sus proporciones difieren, la silueta queda desplazada y aparece un borde rectangular.
      const videoAspect = handVideo.videoWidth / handVideo.videoHeight;
      const targetAspect = subjectWidth / subjectHeight;
      let cropX = 0;
      let cropY = 0;
      let cropWidth = 1;
      let cropHeight = 1;

      if (videoAspect > targetAspect) {
        cropWidth = targetAspect / videoAspect;
      } else {
        cropHeight = videoAspect / targetAspect;
      }

      // Zoom moderado de la persona, manteniendo el plano transparente a pantalla completa.
      const subjectZoom = 1.12;
      cropWidth /= subjectZoom;
      cropHeight /= subjectZoom;
      cropX = (1 - cropWidth) / 2;
      cropY = (1 - cropHeight) / 2;

      ctx.save();
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
      ctx.filter = 'blur(1.1px)';
      ctx.drawImage(
        handVideo,
        cropX * handVideo.videoWidth,
        cropY * handVideo.videoHeight,
        cropWidth * handVideo.videoWidth,
        cropHeight * handVideo.videoHeight,
        0, 0, subjectWidth, subjectHeight
      );
      ctx.globalCompositeOperation = 'destination-in';
      ctx.filter = 'blur(1.2px)';
      ctx.drawImage(
        segmentationMaskCanvas,
        cropX * maskWidth,
        cropY * maskHeight,
        cropWidth * maskWidth,
        cropHeight * maskHeight,
        0, 0, subjectWidth, subjectHeight
      );
      ctx.restore();
      ctx.filter = 'none';
      ctx.globalCompositeOperation = 'source-over';
      if (personLayerTexture) personLayerTexture.needsUpdate = true;
      document.getElementById('camera-status').textContent = 'Silueta integrada · detección activa';
      mask.close?.();
      result.close?.();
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
    handInteractionPoints.length = 0;

    (result.landmarks || []).forEach((landmarks, handIndex) => {
      tips.forEach((landmarkIndex) => {
        const contactId = handIndex + '-' + landmarkIndex;
        activeContacts.add(contactId);
        const tip = landmarks[landmarkIndex];
        pointer.set(1 - tip.x * 2, 1 - tip.y * 2);
        raycaster.setFromCamera(pointer, camera);
        handInteractionPoints.push(pointer.clone());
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
  masterGain.gain.value = 0.52;
  masterGain.connect(audioContext.destination);

  // Reverberación larga y cálida, generada en el navegador.
  reverb = audioContext.createConvolver();
  const reverbLength = Math.floor(audioContext.sampleRate * 12);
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
  reverbGain.gain.value = 0.76;
  reverb.connect(reverbGain);
  reverbGain.connect(audioContext.destination);

  // Eco con repeticiones suaves y decrecientes.
  echoDelay = audioContext.createDelay(1.5);
  echoDelay.delayTime.value = 0.66;
  echoFeedback = audioContext.createGain();
  echoFeedback.gain.value = 0.42;
  echoWet = audioContext.createGain();
  echoWet.gain.value = 0.38;
  echoDelay.connect(echoFeedback);
  echoFeedback.connect(echoDelay);
  echoDelay.connect(echoWet);
  echoWet.connect(audioContext.destination);
}

function playBowlTone(sphere) {
  if (!audioContext) return;

  // Una única familia tímbrica: cuenco metálico, con parciales inarmónicos.
  const scale = [0, 2, 3, 5, 7, 10, 12, 14, 15, 17];
  const index = sphere.userData.sphereIndex ?? 0;
  const semitones = scale[index % scale.length] + (Math.floor(index / scale.length) % 2) * 12;
  const fundamental = 110 * Math.pow(2, semitones / 12);
  const now = audioContext.currentTime;

  const voiceBus = audioContext.createGain();
  voiceBus.gain.setValueAtTime(0.0001, now);
  voiceBus.gain.exponentialRampToValueAtTime(0.16, now + 0.075);
  voiceBus.gain.exponentialRampToValueAtTime(0.0001, now + 10.2);
  voiceBus.connect(masterGain);
  voiceBus.connect(reverb);
  voiceBus.connect(echoDelay);

  const partials = [
    { ratio: 1, level: 0.72, detune: 0 },
    { ratio: 2.71, level: 0.22, detune: -2.5 },
    { ratio: 5.16, level: 0.105, detune: 1.8 },
    { ratio: 8.4, level: 0.045, detune: -1.2 }
  ];

  partials.forEach((partial, partialIndex) => {
    const oscillator = audioContext.createOscillator();
    const partialGain = audioContext.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(fundamental * partial.ratio, now);
    oscillator.detune.setValueAtTime(partial.detune, now);
    oscillator.detune.linearRampToValueAtTime(partial.detune + (partialIndex % 2 ? 1.2 : -0.8), now + 8.5);
    partialGain.gain.value = partial.level;
    oscillator.connect(partialGain);
    partialGain.connect(voiceBus);
    oscillator.start(now);
    oscillator.stop(now + 10.3);
    oscillator.addEventListener('ended', () => {
      oscillator.disconnect();
      partialGain.disconnect();
    }, { once: true });
  });

  window.setTimeout(() => voiceBus.disconnect(), 13500);
}

function animate() {
  const now = performance.now();
  const timer = 0.0001 * now;
  const delta = Math.min((now - (previousAnimationTime || now)) / 1000, 0.033);
  previousAnimationTime = now;

  camera.position.x += (mouseX - camera.position.x) * 0.05;
  camera.position.y += (-mouseY - camera.position.y) * 0.05;
  camera.lookAt(scene.position);
  updatePersonLayerPlane();

  for (let i = 0; i < spheres.length; i++) {
    const sphere = spheres[i];
    // Órbita original conservada; la interacción se suma como desplazamiento elástico.
    const orbitX = 5 * Math.cos(timer + i);
    const orbitY = 5 * Math.sin(timer + i * 1.1);

    let forceX = 0;
    let forceY = 0;
    let strongestInfluence = 0;

    // Proyectamos cada dedo al mismo plano de profundidad de esta esfera.
    // Así la interacción no queda limitada al plano z=0 ni a una zona fuera de alcance.
    for (const handNdc of handInteractionPoints) {
      interactionRaycaster.setFromCamera(handNdc, camera);
      interactionDepthPlane.constant = -sphere.position.z;
      if (!interactionRaycaster.ray.intersectPlane(interactionDepthPlane, handWorldPoint)) continue;
      const dx = sphere.position.x - handWorldPoint.x;
      const dy = sphere.position.y - handWorldPoint.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      const depth = Math.max(0.1, camera.position.z - sphere.position.z);
      const radius = THREE.MathUtils.clamp(depth * 0.62, 0.65, 3.8);
      if (distance > 0.001 && distance < radius) {
        const influence = 1 - distance / radius;
        if (influence > strongestInfluence) {
          strongestInfluence = influence;
          forceX = (dx / distance) * influence * 30;
          forceY = (dy / distance) * influence * 30;
        }
      }
    }

    // Resorte y amortiguación: las esferas se apartan de los dedos y recuperan su órbita.
    sphere.userData.velocityX += (forceX - sphere.userData.offsetX * 7.5) * delta;
    sphere.userData.velocityY += (forceY - sphere.userData.offsetY * 7.5) * delta;
    const damping = Math.pow(0.84, delta * 60);
    sphere.userData.velocityX *= damping;
    sphere.userData.velocityY *= damping;
    sphere.userData.offsetX += sphere.userData.velocityX * delta;
    sphere.userData.offsetY += sphere.userData.velocityY * delta;
    sphere.userData.offsetX = THREE.MathUtils.clamp(sphere.userData.offsetX, -2.8, 2.8);
    sphere.userData.offsetY = THREE.MathUtils.clamp(sphere.userData.offsetY, -2.8, 2.8);

    sphere.position.x = orbitX + sphere.userData.offsetX;
    sphere.position.y = orbitY + sphere.userData.offsetY;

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
