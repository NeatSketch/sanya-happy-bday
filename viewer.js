import * as THREE from 'three';
import { GLTFLoader } from './vendor/examples/jsm/loaders/GLTFLoader.js';
import { createOpeningEffects } from './effects.js';
import { createOpeningAudio } from './opening-audio.js';
import { enableCardControls } from './card-controls.js';

const viewer = document.querySelector('#viewer');
const canvas = document.querySelector('#scene');
const play = document.querySelector('#play');
const status = document.querySelector('#status');

// CSS handles ordinary touch gestures. These listeners also cover browser
// defaults that can fire independently, such as Safari's gesture events.
const blockedEvents = [
  'contextmenu', 'selectstart', 'dragstart', 'wheel', 'dblclick', 'auxclick',
  'touchmove', 'gesturestart', 'gesturechange', 'gestureend',
];
for (const type of blockedEvents) {
  viewer.addEventListener(type, event => event.preventDefault(), { passive: false });
}
window.addEventListener('keydown', event => {
  const zoomKey = ['+', '=', '-', '_', '0', 'Add', 'Subtract'].includes(event.key);
  if ((event.ctrlKey || event.metaKey) && zoomKey) event.preventDefault();
});

function shadowBoundsForMesh(mesh) {
  const geometry = mesh.geometry;
  if (!mesh.isSkinnedMesh) {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    return [{ box: geometry.boundingBox, object: mesh }];
  }

  // A blended vertex stays inside the union of its influencing bone bounds.
  // Cache these in bind space to avoid skinning every vertex again on the CPU.
  const { position, skinIndex, skinWeight } = geometry.attributes;
  const { bones, boneInverses } = mesh.skeleton;
  const boxes = bones.map(() => new THREE.Box3());
  const vertex = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix);
    for (let component = 0; component < 4; component++) {
      if (skinWeight.getComponent(i, component) > 0) {
        boxes[skinIndex.getComponent(i, component)].expandByPoint(vertex);
      }
    }
  }
  // Three.js otherwise caches the skin's culling sphere from its first pose.
  mesh.frustumCulled = false;
  return boxes.flatMap((box, i) => box.isEmpty() ? [] : [{
    box, object: bones[i], inverseBind: boneInverses[i], mesh,
  }]);
}

const shadowFitRadius = 50;

function clipShadowBounds(box, center, offset) {
  if (box.isEmpty()) return false;
  box.clampPoint(center, offset).sub(center);
  const remaining = shadowFitRadius ** 2 - offset.lengthSq();
  if (remaining < 0) return false;

  // Clip each axis to the sphere's reach at the closest point on the other axes.
  for (const axis of ['x', 'y', 'z']) {
    const reach = Math.sqrt(remaining + offset[axis] ** 2);
    box.min[axis] = Math.max(box.min[axis], center[axis] - reach);
    box.max[axis] = Math.min(box.max[axis], center[axis] + reach);
  }
  return true;
}

function configureSunShadows(renderer, scene, camera) {
  let sun;
  scene.traverse(node => {
    if (node.isDirectionalLight) sun ??= node;
  });
  if (!sun) return null;

  const floor = scene.getObjectByName('Floor');
  const casters = [];
  scene.traverse(node => {
    if (!node.isMesh) return;
    node.castShadow = node !== floor && !node.userData.viewerNoShadow;
    node.receiveShadow = true;
    if (node.castShadow) casters.push(...shadowBoundsForMesh(node));
  });
  if (casters.length === 0) return null;
  const floorBounds = floor?.isMesh ? shadowBoundsForMesh(floor)[0]?.box : null;

  const mobile = matchMedia('(pointer: coarse)').matches;
  const mapSize = mobile ? 512 : 1024;
  const shadow = sun.shadow;
  shadow.mapSize.set(mapSize, mapSize);
  shadow.radius = mobile ? 1.5 : 2.5;
  shadow.normalBias = 0.012;
  shadow.bias = -0.00015;
  sun.castShadow = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const shadowCamera = shadow.camera;
  const bounds = new THREE.Box3();
  const projected = new THREE.Box3();
  const transform = new THREE.Matrix4();
  const cameraInLightSpace = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const lightPosition = new THREE.Vector3();
  const backward = new THREE.Vector3();

  return function fitShadowCamera() {
    scene.updateMatrixWorld(true);
    shadow.updateMatrices(sun);
    const view = shadowCamera.matrixWorldInverse;
    cameraInLightSpace.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(view);
    bounds.makeEmpty();
    for (const { box, object, inverseBind, mesh } of casters) {
      transform.multiplyMatrices(view, mesh?.matrixWorld ?? object.matrixWorld);
      if (mesh) {
        transform.multiply(mesh.bindMatrixInverse).multiply(object.matrixWorld).multiply(inverseBind);
      }
      projected.copy(box).applyMatrix4(transform);
      if (clipShadowBounds(projected, cameraInLightSpace, offset)) bounds.union(projected);
    }
    sun.castShadow = !bounds.isEmpty();
    if (!sun.castShadow) return;

    // Include the floor in depth only. A caster's shadow has the same light-space
    // X/Y footprint at every height, even when the caster is outside the viewport.
    let farZ = bounds.min.z;
    if (floorBounds) {
      transform.multiplyMatrices(view, floor.matrixWorld);
      projected.copy(floorBounds).applyMatrix4(transform);
      if (clipShadowBounds(projected, cameraInLightSpace, offset)) {
        farZ = Math.min(farZ, projected.min.z);
      }
    }

    // If any caster is behind the light, move it and its attached target upstream.
    const retreat = Math.max(0, bounds.max.z + 2);
    if (retreat > 0) {
      backward.setFromMatrixColumn(shadowCamera.matrixWorld, 2);
      lightPosition.copy(shadowCamera.position).addScaledVector(backward, retreat);
      sun.position.copy(sun.parent.worldToLocal(lightPosition));
      sun.updateMatrixWorld(true);
    }

    const width = Math.ceil(bounds.max.x - bounds.min.x + 1);
    const height = Math.ceil(bounds.max.y - bounds.min.y + 1);
    const texelX = width / mapSize;
    const texelY = height / mapSize;
    const x = Math.round((bounds.min.x + bounds.max.x) / (2 * texelX)) * texelX;
    const y = Math.round((bounds.min.y + bounds.max.y) / (2 * texelY)) * texelY;
    Object.assign(shadowCamera, {
      left: x - width / 2, right: x + width / 2,
      bottom: y - height / 2, top: y + height / 2,
      near: Math.max(0.1, retreat - bounds.max.z - 1),
      far: retreat - farZ + 2,
    });
    shadowCamera.updateProjectionMatrix();
  };
}

async function loadViewer() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setClearColor(0x201020);
  renderer.toneMapping = THREE.AgXToneMapping;

  const response = await fetch('./scene.glb', { cache: 'no-store' });
  if (!response.ok) throw new Error(`scene.glb returned HTTP ${response.status}.`);
  const gltf = await new GLTFLoader().parseAsync(await response.arrayBuffer(), '');
  const scene = gltf.scene;
  const cameras = [];
  let activeCameraNode;
  scene.traverse(node => {
    if (node.isPerspectiveCamera) cameras.push(node);
    if (node.userData.viewerActiveCamera) activeCameraNode = node;
  });
  const camera = activeCameraNode
    ? cameras.find(candidate => activeCameraNode.getObjectById(candidate.id))
    : cameras.find(candidate => candidate.name === 'Camera') ?? cameras[0];
  const card = scene.getObjectByName('Card');
  const box = scene.getObjectByName('Box');

  if (!camera || !card || gltf.animations.length === 0) {
    throw new Error('scene.glb needs a perspective camera, a Card object, and animation.');
  }

  const sourceAspect = camera.aspect;
  const [shiftX, shiftY] = activeCameraNode?.userData.viewerLensShift ?? [0, 0];
  const frameRate = activeCameraNode?.userData.viewerFrameRate ?? 24;
  const openingTime = (54 - 1) / frameRate;
  const landings = [
    { time: (36 - 1) / frameRate, strength: 1 },
    { time: (42 - 1) / frameRate, strength: 0.4 },
  ];
  const animationDuration = Math.max(...gltf.animations.map(clip => clip.duration));
  if (box) box.visible = false;
  const effects = createOpeningEffects(scene, box ?? scene);
  const audio = createOpeningAudio();
  scene.add(new THREE.AmbientLight(0xffffff, 0.35));

  let pendingFrame = null;
  let previousTime = null;
  let playing = false;
  let openingTriggered = false;
  let burstAge = 0;
  let burstActive = false;
  let interactive = false;
  let cardControls;

  function requestRender() {
    if (pendingFrame === null) pendingFrame = requestAnimationFrame(render);
  }

  function render(time) {
    pendingFrame = null;
    const elapsed = previousTime === null ? 0 : Math.min((time - previousTime) / 1000, 0.1);
    if (playing || burstActive) previousTime = time;
    if (burstActive) burstAge += elapsed;
    if (playing) {
      const previousClipTime = mixer.time;
      mixer.update(elapsed);
      if (interactive) {
        cardControls = enableCardControls(canvas, card, camera, status, () => {
          renderer.shadowMap.needsUpdate = renderer.shadowMap.enabled;
          requestRender();
        });
      }
      renderer.shadowMap.needsUpdate = renderer.shadowMap.enabled;
      for (const { time: landingTime, strength } of landings) {
        if (previousClipTime < landingTime && mixer.time >= landingTime) audio.land(strength);
      }
      if (!openingTriggered && mixer.time >= openingTime) {
        openingTriggered = true;
        burstActive = true;
        burstAge = mixer.time - openingTime;
        effects.open();
        audio.open(animationDuration - mixer.time);
      }
    }
    if (burstActive) burstActive = effects.update(burstAge);
    if (renderer.shadowMap.needsUpdate) fitShadowCamera?.();
    renderer.render(scene, camera);
    if (playing || burstActive) requestRender();
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = viewer;
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[8] = shiftX * sourceAspect / camera.aspect;
    camera.projectionMatrix.elements[9] = shiftY;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    if (cardControls?.constrain()) renderer.shadowMap.needsUpdate = renderer.shadowMap.enabled;
    requestRender();
  }

  const mixer = new THREE.AnimationMixer(scene);
  const actions = gltf.animations.map(clip => {
    const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    return action.play();
  });

  // Apply the first frame before exposing Play, including animated parents.
  mixer.update(0);
  const fitShadowCamera = configureSunShadows(renderer, scene, camera);
  // The card's closely spaced faces can shadow each other while it turns.
  card.traverse(node => {
    if (node.isMesh) node.receiveShadow = false;
  });
  const unfinished = new Set(actions);
  mixer.addEventListener('finished', ({ action }) => {
    unfinished.delete(action);
    if (unfinished.size > 0) return;
    playing = false;
    audio.finish();
    interactive = true;
    canvas.dataset.interactive = '';
  });

  play.addEventListener('click', () => {
    audio.playClick(openingTime, landings[0].time);
    if (box) box.visible = true;
    play.hidden = true;
    playing = true;
    requestRender();
  }, { once: true });

  resize();
  new ResizeObserver(resize).observe(viewer);
  window.addEventListener('resize', resize);
  fitShadowCamera?.();
  renderer.render(scene, camera);
  status.textContent = '';
  play.hidden = false;
}

loadViewer().catch(error => {
  console.error(error);
  status.textContent = 'Could not load the 3D scene. Check that scene.glb is present and WebGL is enabled.';
});
