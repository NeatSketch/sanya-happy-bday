import * as THREE from 'three';

export function createOpeningEffects(scene, box) {
  const count = 64;
  const geometry = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const confetti = new THREE.InstancedMesh(geometry, material, count);
  confetti.name = 'Opening confetti';
  confetti.userData.viewerNoShadow = true;
  confetti.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  confetti.frustumCulled = false;
  confetti.visible = false;
  scene.add(confetti);

  const palette = [0xffce70, 0xffe6a3, 0xc65388, 0xe8757b, 0xba7cd9, 0xff964e];
  const particles = [];
  const color = new THREE.Color();
  const origin = new THREE.Vector3();
  const pose = new THREE.Object3D();
  const random = (min, max) => min + Math.random() * (max - min);
  for (let i = 0; i < count; i++) {
    const angle = 2 * Math.PI * (i + random(-0.45, 0.45)) / count;
    const speed = random(1.9, 4.2);
    particles.push({
      x: Math.cos(angle), z: Math.sin(angle), speed, lift: random(2.1, 3.3),
      gravity: random(4.5, 5.3), lifetime: random(0.9, 1.28),
      size: random(0.045, 0.12), aspect: random(0.45, 0.85),
      pitch: random(-Math.PI, Math.PI), spin: random(-12, 12),
    });
    confetti.setColorAt(i, color.setHex(palette[i % palette.length]));
  }

  function open() {
    box.getWorldPosition(origin);
    // Launch through the gap: above the walls' brief hop and below the rising lid.
    origin.y += 2.66;
    confetti.visible = true;
  }

  function update(age) {
    if (age >= 1.28) {
      confetti.visible = false;
      return false;
    }
    for (let i = 0; i < count; i++) {
      const p = particles[i];
      // Radial drag slows the flecks after they have cleared the box.
      const distance = 0.24 + p.speed * age / (1 + 0.75 * age);
      const size = p.size * THREE.MathUtils.clamp((p.lifetime - age) / 0.25, 0, 1);
      pose.position.set(origin.x + p.x * distance,
        origin.y + p.lift * age - 0.5 * p.gravity * age ** 2,
        origin.z + p.z * distance);
      pose.rotation.set(p.pitch + age * p.spin, i + age * 4, age * 7);
      pose.scale.set(size, size * p.aspect, 1);
      pose.updateMatrix();
      confetti.setMatrixAt(i, pose.matrix);
    }
    confetti.instanceMatrix.needsUpdate = true;
    return true;
  }

  return { open, update };
}
