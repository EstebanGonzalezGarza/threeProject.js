import * as THREE from 'three';

const mount = document.querySelector('#stage');
const video = document.querySelector('#camera');
const startButton = document.querySelector('#start');
const intro = document.querySelector('#intro');
const status = document.querySelector('#status');

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
mount.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 100);
camera.position.set(0, 0, 12);
scene.add(new THREE.AmbientLight(0xffffff, 1.1));
const key = new THREE.PointLight(0xb5a0ff, 90, 30); key.position.set(-5, 5, 8); scene.add(key);
const rim = new THREE.PointLight(0x67e8f9, 65, 30); rim.position.set(5, -3, 5); scene.add(rim);

const sphereGeometry = new THREE.SphereGeometry(1, 64, 48);
const spheres = [];
const palette = [0x9e83ff, 0x75e2ee, 0xf0a6df, 0xb4f0d0, 0xffd18c];
function addSphere(x, y, scale = .35 + Math.random() * .55) {
  const material = new THREE.MeshPhysicalMaterial({
    color: palette[Math.floor(Math.random() * palette.length)],
    metalness: .22, roughness: .08, transmission: .72, thickness: 1.1,
    ior: 1.35, clearcoat: 1, clearcoatRoughness: .08,
    iridescence: 1, iridescenceIOR: 1.8, iridescenceThicknessRange: [100, 700],
    transparent: true, opacity: .94
  });
  const mesh = new THREE.Mesh(sphereGeometry, material);
  mesh.position.set(x, y, (Math.random() - .5) * 2);
  mesh.scale.setScalar(scale);
  scene.add(mesh);
  spheres.push({ mesh, base: scale, phase: Math.random() * Math.PI * 2, velocity: new THREE.Vector3((Math.random()-.5)*.012,(Math.random()-.5)*.012,0) });
  return mesh;
}
for (let i=0;i<24;i++) addSphere((Math.random()-.5)*9,(Math.random()-.5)*5,.18+Math.random()*.48);

const pointer = new THREE.Vector2(0,0);
const raycaster = new THREE.Raycaster();
const plane = new THREE.Plane(new THREE.Vector3(0,0,1),0);
const hit = new THREE.Vector3();
let audioContext = null, analyser = null, audioData = null, micStream = null;
let active = false, elapsed = 0;

function onPointerMove(e) {
  pointer.x = (e.clientX / innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / innerHeight) * 2 + 1;
}
addEventListener('pointermove', onPointerMove);
addEventListener('pointerdown', e => {
  if (!active || e.target.closest('.intro')) return;
  raycaster.setFromCamera(pointer, camera);
  raycaster.ray.intersectPlane(plane, hit);
  if (hit) addSphere(hit.x, hit.y, .25 + Math.random()*.35);
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

async function enableCamera() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador no permite acceder a la cámara.');
  micStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: true });
  video.srcObject = micStream;
  await video.play();
  audioContext = new AudioContext();
  const source = audioContext.createMediaStreamSource(micStream);
  analyser = audioContext.createAnalyser(); analyser.fftSize = 512;
  source.connect(analyser); audioData = new Uint8Array(analyser.frequencyBinCount);
}
startButton.addEventListener('click', async () => {
  startButton.disabled = true; status.textContent = 'Solicitando permisos…';
  try {
    await enableCamera();
    status.textContent = 'Universo activo · cámara y audio';
  } catch (error) {
    console.warn(error);
    status.textContent = 'Activo · sin cámara/micrófono';
    // Camera and microphone are optional: the visual scene remains usable.
  }
  active = true; intro.hidden = true;
});

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .04); elapsed += dt;
  let level = 0;
  if (analyser && audioData) {
    analyser.getByteTimeDomainData(audioData);
    let sum = 0;
    for (const v of audioData) { const n = (v - 128) / 128; sum += n*n; }
    level = Math.sqrt(sum / audioData.length);
  }
  spheres.forEach((item, i) => {
    const { mesh, base, phase, velocity } = item;
    const pulse = 1 + Math.sin(elapsed * 1.2 + phase) * .055 + Math.min(level * 2.8, .35);
    mesh.scale.setScalar(base * pulse);
    mesh.position.addScaledVector(velocity, 60 * dt);
    mesh.position.y += Math.sin(elapsed * .45 + phase) * dt * .07;
    const dx = mesh.position.x - pointer.x * 5;
    const dy = mesh.position.y - pointer.y * 3;
    const d2 = dx*dx + dy*dy;
    if (d2 < 2.4) {
      const force = (2.4 - d2) * .0009;
      velocity.x += dx * force; velocity.y += dy * force;
    }
    velocity.multiplyScalar(.995);
    const limitX = 5.8, limitY = 3.3;
    if (Math.abs(mesh.position.x) > limitX) velocity.x *= -1;
    if (Math.abs(mesh.position.y) > limitY) velocity.y *= -1;
    mesh.position.x = THREE.MathUtils.clamp(mesh.position.x,-limitX,limitX);
    mesh.position.y = THREE.MathUtils.clamp(mesh.position.y,-limitY,limitY);
    mesh.rotation.x += dt * (.12 + i*.001);
    mesh.rotation.y += dt * (.18 + i*.0015);
  });
  renderer.render(scene,camera);
}
animate();

addEventListener('beforeunload', () => {
  micStream?.getTracks().forEach(track => track.stop());
  audioContext?.close();
});