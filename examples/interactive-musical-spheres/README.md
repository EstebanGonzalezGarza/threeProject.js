# Musical Spheres

An experimental audiovisual Three.js scene with iridescent physical spheres, an optional camera background, microphone-reactive motion, and pointer interaction.

## Run inside this repository

From the repository root:

```bash
npm install
npm run dev
```

Then open:

`http://localhost:8080/examples/interactive-musical-spheres/`

The example imports the repository's local Three.js build through the import map.

## Interaction

- Select **Activar experiencia** to request camera and microphone access.
- If permissions are declined or unavailable, the visual scene still runs.
- Move the pointer to gently repel nearby spheres.
- Click/tap the scene to create a new sphere.
- Microphone input makes the spheres pulse in response to ambient sound.

Camera and microphone streams are processed locally by the browser and are not uploaded by this example.

## Notes

This is an initial experimental implementation. It does not yet include hand/face landmark tracking, physical sphere-to-sphere collisions, or a production audio synthesis engine.