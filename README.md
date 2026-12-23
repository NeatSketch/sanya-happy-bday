# Sanya scene viewer

The viewer is hosted on [GitHub Pages](https://neatsketch.github.io/sanya-happy-bday/).
GitHub Pages publishes the root of `main` when you push.

From this repository's directory, run `./serve.sh`, then open
[localhost:8000](http://127.0.0.1:8000/). The launcher takes an optional port,
for example `./serve.sh 8080`. The viewer runs locally with Python 3
and a modern WebGL 2 browser. Three.js 0.187.0 is bundled.

Play runs the exported animation once and holds the last pose. Drag horizontally
with a mouse or one finger to rotate the card. Scroll or pinch to zoom up to 4×.
Drag with the right mouse button or two fingers to pan within the viewport.
Replace `play.png` to change the
button artwork. A square PNG with transparency fits the provided button.
Play unlocks Web Audio and starts the chime, orchestral build, and the sound
of the falling box. Landing sounds follow the box's first impact and bounce.
On frame 54, the fanfare lands with the confetti burst between the lid and
walls. After the animation, the harp, strings, and bell theme keeps looping
while you can rotate the card. The cues use the exported frame rate and
default to 24 fps for older exports.

## Update the scene

The current GLB comes from `BoxFantasy.blend` in the local Blender project.
Open that file or another version of the scene in Blender. Switch an area to
the **Text Editor**, choose **Text → Open**, and select this repository's
`export_scene.py`. Choose
**Text → Run Script** (or press **Alt+P** with the pointer over the editor).
The script replaces `scene.glb` beside itself. Refresh the local viewer to
test it, then commit and push the GLB to update the hosted site.

Keep the active camera perspective and keep the interactive object named
`Card`, with its pivot and local Y axis where you want it to turn. The script
samples the scene's playback range, exports cameras and lights, and embeds
the active camera's render-frame vertical field of view and lens shift.
glTF carries supported materials and textures. The viewer adds ambient fill
and uses real-time shading.

The exported directional light supplies the direct lighting. The first
directional light also casts soft-filtered shadows, with bounds that follow
the animated casters even when they are outside the viewing camera's frame,
up to 50 meters from the camera,
using a 512 × 512 map on coarse-pointer devices and 1024 × 1024 elsewhere.
The map updates during playback and dragging. The `Floor` mesh receives
shadows and is excluded from the caster pass. Decorative objects with the
Blender custom property `viewerNoShadow` enabled, such as the embers, also
skip that pass.

The page suppresses in-page gestures. Browser and operating-system controls
such as menu zoom, edge navigation, and accessibility zoom remain under
browser or OS control.
