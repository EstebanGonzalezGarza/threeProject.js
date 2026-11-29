# Musical Spheres

A musical adaptation of the official Three.js **Parallax Barrier** example.

## Visual and technical reference

The scene preserves the original example's core implementation:

- 500 spheres using the original shared sphere geometry and environment-mapped material.
- The original Pisa cubemap as both the scene background and sphere reflection.
- The official `ParallaxBarrierEffect` stereo rendering pipeline.
- The original mouse-driven camera movement and orbital sphere motion.

Official reference: https://threejs.org/examples/webgl_effects_parallaxbarrier.html

## Audio interaction

Click anywhere in the scene to enable browser audio and play a short synthesized note. Horizontal position selects a note from a pentatonic scale; vertical position selects its register. Audio is generated locally with the Web Audio API. No microphone or camera permission is requested.

## Run inside this repository

From the repository root:

```bash
npm install
npm run dev
```

Open:

`http://localhost:8080/examples/interactive-musical-spheres/`

The example imports the repository's local Three.js build, addon, and Pisa cubemap assets.
