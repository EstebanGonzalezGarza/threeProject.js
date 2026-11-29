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
let audioReady = false;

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

  const textureCube = new THREE.CubeTextureLoader().load(
    textureUrls,
    () => document.body.classList.add('environment-ready'),
    undefined,
    (error) => console.error('No se pudo cargar el entorno cúbico de Pisa:', error)
  );

  scene = new THREE.Scene();
  scene.background = textureCube;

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
  renderer.setAnimationLoop(animate);
}

function onWindowResize() {
  windowHalfX = window.innerWidth / 2;
  windowHalfY = window.innerHeight / 2;

  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  effect.setSize(window.innerWidth, window.innerHeight);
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
  if (intersections.length === 0) return;

  const selectedSphere = intersections[0].object;
  selectedSphere.userData.flash = 1;

  if (!audioContext) initAudio();
  if (!audioContext) return;

  if (audioContext.state === 'suspended') {
    await audioContext.resume();
  }

  audioReady = true;
  playBowlTone(selectedSphere);
  document.body.classList.add('audio-ready');
}

function initAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;

  audioContext = new AudioContextClass();

  masterGain = audioContext.createGain();
  masterGain.gain.value = 0.72;
  masterGain.connect(audioContext.destination);

  // Reverberación generada localmente: no requiere archivos de audio externos.
  reverb = audioContext.createConvolver();
  const reverbLength = Math.floor(audioContext.sampleRate * 5.5);
  const impulse = audioContext.createBuffer(2, reverbLength, audioContext.sampleRate);

  for (let channel = 0; channel < impulse.numberOfChannels; channel++) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < reverbLength; i++) {
      const fade = Math.pow(1 - i / reverbLength, 3.2);
      data[i] = (Math.random() * 2 - 1) * fade;
    }
  }

  reverb.buffer = impulse;
  reverbGain = audioContext.createGain();
  reverbGain.gain.value = 0.48;
  reverb.connect(reverbGain);
  reverbGain.connect(audioContext.destination);
}

function playBowlTone(sphere) {
  if (!audioReady && !audioContext) return;

  // Notas pentatónicas y parciales resonantes inspirados en un cuenco metálico.
  const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
  const index = sphere.userData.sphereIndex ?? 0;
  const semitones = scale[index % scale.length] + (Math.floor(index / scale.length) % 2) * 12;
  const fundamental = 110 * Math.pow(2, semitones / 12);
  const now = audioContext.currentTime;

  const voiceBus = audioContext.createGain();
  voiceBus.gain.setValueAtTime(0.0001, now);
  voiceBus.gain.exponentialRampToValueAtTime(0.22, now + 0.035);
  voiceBus.gain.exponentialRampToValueAtTime(0.0001, now + 5.2);
  voiceBus.connect(masterGain);
  voiceBus.connect(reverb);

  const partials = [
    { ratio: 1, level: 0.72 },
    { ratio: 2.01, level: 0.24 },
    { ratio: 3.96, level: 0.12 },
    { ratio: 5.43, level: 0.065 },
    { ratio: 6.8, level: 0.035 }
  ];

  partials.forEach(({ ratio, level }, partialIndex) => {
    const oscillator = audioContext.createOscillator();
    const partialGain = audioContext.createGain();

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(fundamental * ratio, now);
    // Un leve batimiento en los parciales superiores aporta vibración metálica.
    if (partialIndex > 0) {
      oscillator.frequency.linearRampToValueAtTime(
        fundamental * ratio * 0.998,
        now + 3.8
      );
    }

    partialGain.gain.value = level;
    oscillator.connect(partialGain);
    partialGain.connect(voiceBus);
    oscillator.start(now);
    oscillator.stop(now + 5.25);
    oscillator.addEventListener('ended', () => {
      oscillator.disconnect();
      partialGain.disconnect();
    }, { once: true });
  });

  voiceBus.addEventListener('ended', () => voiceBus.disconnect());
  window.setTimeout(() => voiceBus.disconnect(), 5800);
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
  audioContext?.close();
});
