import * as THREE from 'three';
import { ParallaxBarrierEffect } from 'three/addons/effects/ParallaxBarrierEffect.js';

let camera;
let scene;
let renderer;
let effect;

const spheres = [];
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

let mouseX = 0;
let mouseY = 0;
let windowHalfX = window.innerWidth / 2;
let windowHalfY = window.innerHeight / 2;

let audioContext = null;
let masterGain = null;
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
  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    envMap: textureCube
  });

  for (let i = 0; i < 500; i++) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.sphereIndex = i;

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
  // Solo una esfera seleccionada puede disparar una nota.
  pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(event.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  const intersections = raycaster.intersectObjects(spheres, false);
  if (intersections.length === 0) return;

  const selectedSphere = intersections[0].object;

  // El navegador permite iniciar audio después de una interacción real.
  if (!audioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;

    audioContext = new AudioContextClass();
    masterGain = audioContext.createGain();
    masterGain.gain.value = 0.18;
    masterGain.connect(audioContext.destination);
  }

  if (audioContext.state === 'suspended') {
    await audioContext.resume();
  }

  audioReady = true;
  playSphereTone(selectedSphere);
  document.body.classList.add('audio-ready');
}

function playSphereTone(sphere) {
  if (!audioReady || !audioContext || !masterGain) return;

  // Cada esfera tiene una nota estable dentro de una escala pentatónica.
  const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
  const index = sphere.userData.sphereIndex ?? 0;
  const semitones = scale[index % scale.length] + (Math.floor(index / scale.length) % 3) * 12;
  const frequency = 130.81 * Math.pow(2, semitones / 12);

  const now = audioContext.currentTime;
  const oscillator = audioContext.createOscillator();
  const voiceGain = audioContext.createGain();

  // Retardo con realimentación: produce ecos suaves que se apagan gradualmente.
  const delay = audioContext.createDelay(1);
  const feedback = audioContext.createGain();
  const echoLevel = audioContext.createGain();

  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(frequency, now);

  voiceGain.gain.setValueAtTime(0.0001, now);
  voiceGain.gain.exponentialRampToValueAtTime(0.38, now + 0.025);
  voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);

  delay.delayTime.value = 0.27;
  feedback.gain.value = 0.34;
  echoLevel.gain.value = 0.42;

  oscillator.connect(voiceGain);
  voiceGain.connect(masterGain);
  voiceGain.connect(delay);
  delay.connect(echoLevel);
  echoLevel.connect(masterGain);
  delay.connect(feedback);
  feedback.connect(delay);

  oscillator.start(now);
  oscillator.stop(now + 1);

  oscillator.addEventListener('ended', () => {
    oscillator.disconnect();
    voiceGain.disconnect();
    // Dejar que la cola de eco termine antes de liberar sus nodos.
    window.setTimeout(() => {
      delay.disconnect();
      feedback.disconnect();
      echoLevel.disconnect();
    }, 2600);
  }, { once: true });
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
  }

  effect.render(scene, camera);
}

window.addEventListener('beforeunload', () => {
  effect?.dispose();
  renderer?.dispose();
  audioContext?.close();
});
