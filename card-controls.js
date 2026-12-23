import * as THREE from 'three';

export function enableCardControls(canvas, card, camera, status, onChange) {
  const scale = card.scale.clone();
  const axis = new THREE.Vector3(0, 0, -1); // Blender's local +Y in the GLB
  const pointers = new Map();
  const corners = [];
  const point = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const pivot = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  let back;
  let zoom = 1;
  let turned = false;
  let sawBack = false;
  let zoomed = false;
  let panned = false;
  let gesturePan = 0;
  let gestureCanDismissPan = false;
  let multiTouch = false;

  card.updateWorldMatrix(true, true);
  card.traverse(mesh => {
    if (!mesh.isMesh) return;
    if (mesh.name === 'Back' && mesh.geometry.attributes.normal) back = mesh;
    mesh.geometry.computeBoundingBox();
    const { min, max } = mesh.geometry.boundingBox;
    for (const x of [min.x, max.x]) {
      for (const y of [min.y, max.y]) {
        for (const z of [min.z, max.z]) {
          corners.push(card.worldToLocal(mesh.localToWorld(new THREE.Vector3(x, y, z))));
        }
      }
    }
  });

  function showHint() {
    const touch = matchMedia('(pointer: coarse)').matches;
    const hint = zoom > 1 && !panned
      ? (touch ? 'Перетаскивай двумя пальцами, чтобы переместить открытку'
        : 'Зажми правую кнопку мыши и тяни, чтобы переместить открытку')
      : sawBack && !zoomed
        ? (touch ? 'Разведи два пальца, чтобы приблизить открытку'
          : 'Прокрути колёсико мыши, чтобы приблизить открытку')
        : !turned && !zoomed ? 'Тяни влево или вправо, чтобы перевернуть открытку' : '';
    if (status.textContent !== hint) status.textContent = hint;
  }

  function translate(dx, dy) {
    // Convert a camera-plane displacement back to the card parent's coordinates.
    point.set(dx, dy, 0).transformDirection(camera.matrixWorld).multiplyScalar(Math.hypot(dx, dy));
    pivot.setFromMatrixPosition(card.matrixWorld).add(point);
    card.position.copy(card.parent.worldToLocal(pivot));
    card.updateWorldMatrix(false, true);
  }

  function pan(dx, dy) {
    const depth = -pivot.setFromMatrixPosition(card.matrixWorld).applyMatrix4(camera.matrixWorldInverse).z;
    const matrix = camera.projectionMatrix.elements;
    translate(2 * dx * depth / (canvas.clientWidth * matrix[0]),
      -2 * dy * depth / (canvas.clientHeight * matrix[5]));
  }

  function constrain() {
    let left = -Infinity;
    let right = Infinity;
    let bottom = -Infinity;
    let top = Infinity;
    const matrix = camera.projectionMatrix.elements;
    for (const corner of corners) {
      point.copy(corner).applyMatrix4(card.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      if (point.z >= 0) continue;
      projected.copy(point).applyMatrix4(camera.projectionMatrix);
      left = Math.max(left, (-0.94 - projected.x) * -point.z / matrix[0]);
      right = Math.min(right, (0.94 - projected.x) * -point.z / matrix[0]);
      bottom = Math.max(bottom, (-0.94 - projected.y) * -point.z / matrix[5]);
      top = Math.min(top, (0.94 - projected.y) * -point.z / matrix[5]);
    }
    // A card larger than the viewport can slide between its two edges.
    const dx = THREE.MathUtils.clamp(0, Math.min(left, right), Math.max(left, right));
    const dy = THREE.MathUtils.clamp(0, Math.min(bottom, top), Math.max(bottom, top));
    if (dx || dy) translate(dx, dy);
    return Boolean(dx || dy);
  }

  function setZoom(factor) {
    zoom = THREE.MathUtils.clamp(zoom * factor, 1, 4);
    if (zoom > 1) zoomed = true;
    card.scale.copy(scale).multiplyScalar(zoom);
    card.updateWorldMatrix(false, true);
  }

  function rotate(dx) {
    card.rotateOnAxis(axis, dx * 2 * Math.PI / Math.max(canvas.clientWidth, 240));
    card.updateWorldMatrix(false, true);
    if (back && !sawBack) {
      point.fromBufferAttribute(back.geometry.attributes.normal, 0)
        .applyNormalMatrix(normalMatrix.getNormalMatrix(back.matrixWorld));
      pivot.setFromMatrixPosition(camera.matrixWorld)
        .sub(projected.setFromMatrixPosition(back.matrixWorld));
      if (point.dot(pivot) > 0) sawBack = true;
    }
  }

  function update() {
    constrain();
    showHint();
    onChange();
  }

  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    setZoom(Math.exp(-event.deltaY * units * 0.0025));
    update();
  }, { passive: false });

  canvas.addEventListener('pointerdown', event => {
    const touch = event.pointerType === 'touch';
    if (pointers.size >= 2 || (pointers.size && (!touch || !pointers.values().next().value.touch))) return;
    if (!touch && event.button !== 0 && event.button !== 2) return;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, {
      x: event.clientX, y: event.clientY, startX: event.clientX, touch, pan: event.button === 2,
    });
    gesturePan = 0;
    gestureCanDismissPan = zoom > 1;
    multiTouch = pointers.size === 2;
    canvas.dataset.dragging = '';
  });

  canvas.addEventListener('pointermove', event => {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    const { clientX: x, clientY: y } = event;
    let dx = x - pointer.x;
    let dy = y - pointer.y;
    if (multiTouch && pointers.size === 1) {
      pointer.x = x;
      pointer.y = y;
      return;
    }

    if (pointers.size === 2) {
      const other = [...pointers.values()].find(candidate => candidate !== pointer);
      const oldDistance = Math.hypot(pointer.x - other.x, pointer.y - other.y);
      const newDistance = Math.hypot(x - other.x, y - other.y);
      if (oldDistance > 8 && newDistance > 8) setZoom(newDistance / oldDistance);
      dx /= 2;
      dy /= 2;
      pan(dx, dy);
    } else if (pointer.pan) {
      pan(dx, dy);
    } else {
      dy = 0;
      rotate(dx);
      if (Math.abs(x - pointer.startX) >= 8) turned = true;
    }

    if (pointer.pan || pointers.size === 2) {
      gesturePan += Math.hypot(dx, dy);
      if (gestureCanDismissPan && gesturePan >= 8) panned = true;
    }
    pointer.x = x;
    pointer.y = y;
    update();
  });

  function endDrag(event) {
    pointers.delete(event.pointerId);
    if (!pointers.size) delete canvas.dataset.dragging;
  }

  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, endDrag);
  }

  showHint();
  return { constrain };
}
