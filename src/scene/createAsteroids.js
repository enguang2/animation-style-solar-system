import * as THREE from 'three';
import { createAsteroidInstancedMaterial } from '../shaders/celMaterials.js';

/**
 * Generates an irregular faceted low-poly asteroid geometry using deterministic noise-like offsets.
 */
function buildRockGeometry(variantSeed) {
  const geo = new THREE.IcosahedronGeometry(0.18, 1);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n =
      Math.sin(v.x * 11.3 + variantSeed * 4.1) * 0.16 +
      Math.cos(v.y * 9.7 - variantSeed * 2.3) * 0.16 +
      Math.sin(v.z * 13.1 + variantSeed * 5.9) * 0.14;
    v.multiplyScalar(1.0 + n);
    // Slightly flatten along one axis for natural asteroid silhouettes
    v.y *= 0.8 + (variantSeed % 3) * 0.08;
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  // IcosahedronGeometry is already non-indexed, so computeVertexNormals gives crisp flat faces
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates 3 instanced Main Asteroid Belt rock groups (~285 tumbling rocks)
 * orbiting realistically between Mars (5.75) and Jupiter (9.5).
 */
export function createAsteroids(opaqueScene) {
  const group = new THREE.Group();
  group.name = 'AsteroidBelt';
  group.position.set(0, 0, 0);
  group.rotation.set(THREE.MathUtils.degToRad(3.5), 0, THREE.MathUtils.degToRad(-6.5));
  opaqueScene.add(group);

  const material = createAsteroidInstancedMaterial();
  const perVariant = 95;

  for (let variant = 0; variant < 3; variant++) {
    const baseRock = buildRockGeometry(variant + 1);
    const instGeo = new THREE.InstancedBufferGeometry();
    instGeo.attributes.position = baseRock.attributes.position;
    instGeo.attributes.normal = baseRock.attributes.normal;
    instGeo.instanceCount = perVariant;

    const orbitParams = new Float32Array(perVariant * 4);
    const spinParams = new Float32Array(perVariant * 4);

    for (let i = 0; i < perVariant; i++) {
      const angle = (i / perVariant) * Math.PI * 2 + (Math.random() - 0.5) * 0.42;
      const radiusOffset = (Math.random() - 0.5) * 1.7;
      const yOffset = (Math.random() - 0.5) * 0.8;
      const scale = 0.18 + Math.pow(Math.random(), 2.2) * 0.46;

      orbitParams[i * 4] = angle;
      orbitParams[i * 4 + 1] = radiusOffset;
      orbitParams[i * 4 + 2] = yOffset;
      orbitParams[i * 4 + 3] = scale;

      const ax = new THREE.Vector3(
        Math.random() - 0.5,
        Math.random() - 0.5,
        Math.random() - 0.5
      ).normalize();
      spinParams[i * 4] = ax.x;
      spinParams[i * 4 + 1] = ax.y;
      spinParams[i * 4 + 2] = ax.z;
      spinParams[i * 4 + 3] = 0.3 + Math.random() * 1.3;
    }

    instGeo.setAttribute('aOrbitParams', new THREE.InstancedBufferAttribute(orbitParams, 4));
    instGeo.setAttribute('aSpinParams', new THREE.InstancedBufferAttribute(spinParams, 4));

    const mesh = new THREE.Mesh(instGeo, material);
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  return {
    group,
    update(elapsed) {
      material.uniforms.uTime.value = elapsed;
    },
  };
}
