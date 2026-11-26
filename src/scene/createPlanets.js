import * as THREE from 'three';
import {
  createEarthCloudsMaterial,
  createEarthLandMaterial,
  createEarthOceanMaterial,
  createOrbitRibbonMaterial,
  createPlanetaryRingMaterial,
  createPlanetMaterial,
} from '../shaders/celMaterials.js';

/**
 * Creates a crisp geometric 4-point star + halo lensflare sprite (inspired by PC in SceneSolar)
 * placed near the sunlit edge of the hero Terra planet.
 */
function createGeometricLensflare(depthTexture) {
  const geo = new THREE.PlaneGeometry(1.15, 1.15);
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#fff4d8') },
      uTint: { value: new THREE.Color('#ffb286') },
      tDepth: { value: depthTexture },
      uResolution: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      out float vClipZ;
      void main() {
        vUv = uv;
        vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vClipZ = clipPos.z / clipPos.w;
        gl_Position = clipPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec2 vUv;
      in float vClipZ;
      out vec4 fragColor;

      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uTint;
      uniform sampler2D tDepth;
      uniform vec2 uResolution;

      void main() {
        vec2 screenUV = gl_FragCoord.xy / uResolution;
        float sceneDepth = texture(tDepth, screenUV).x;
        float fragDepth = vClipZ * 0.5 + 0.5;
        if (fragDepth > sceneDepth + 0.002) discard;

        // Stepped 24fps retro rotation like GSAP steps(24) in PC
        float steppedT = floor(uTime * 18.0) / 18.0;
        float ang = steppedT * 0.55;
        float ca = cos(ang);
        float sa = sin(ang);

        vec2 p = vUv * 2.0 - 1.0;
        p = mat2(ca, -sa, sa, ca) * p;

        float pulse = 0.85 + 0.22 * sin(steppedT * 3.14159);
        p /= pulse;

        // Crisp 4-point star + soft core
        float d = length(p);
        float spikeX = exp(-abs(p.y) * 18.0) * exp(-abs(p.x) * 3.2);
        float spikeY = exp(-abs(p.x) * 18.0) * exp(-abs(p.y) * 3.2);
        float core = exp(-d * 5.2);
        float ring = smoothstep(0.06, 0.0, abs(d - 0.38)) * 0.35;

        float intensity = clamp(core + spikeX + spikeY + ring, 0.0, 1.0);
        if (intensity < 0.02) discard;

        vec3 col = mix(uTint, uColor, core);
        fragColor = vec4(col * intensity, intensity * 0.9);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'TerraLensflare';
  return { mesh, mat };
}

/**
 * Subtle dashed architectural orbit line in G-buffer space.
 */
function createOrbitLine(radius, outlineColor = '#486c81') {
  const segments = 160;
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uColor: { value: new THREE.Color('#6f7b91') },
      uOutlineColor: { value: new THREE.Color(outlineColor) },
    },
    vertexShader: /* glsl */ `
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      layout(location = 0) out vec4 gColor;
      layout(location = 1) out vec4 gNormal;
      layout(location = 2) out vec4 gOutline;
      uniform vec3 uColor;
      uniform vec3 uOutlineColor;
      void main() {
        gColor = vec4(uColor, 1.0);
        gNormal = vec4(0.5, 0.5, 1.0, 0.0);
        gOutline = vec4(uOutlineColor, 0.35);
      }
    `,
  });
  return new THREE.Line(geo, mat);
}

/**
 * Creates the 5 stylized Moebius-inspired planets, hero Terra's ocean/land/clouds/lensflare,
 * animated sketchy orbital ribbons, and planetary rings.
 */
export function createPlanets({ opaqueScene, overlayScene, depthTexture }) {
  const root = new THREE.Group();
  root.name = 'SolarPlanets';
  opaqueScene.add(root);

  const sphereGeo = new THREE.IcosahedronGeometry(1, 5);
  const updaters = [];
  const focusTargets = {};

  // Helper to mount a planet on an inclined orbiting pivot
  function createPlanetOrbit({
    key,
    distance,
    scale,
    orbitSpeed,
    spinSpeed,
    initialAngle,
    tilt = [0, 0, 0],
    ribbon = null,
    material,
  }) {
    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.set(tilt[0], tilt[1], tilt[2]);
    root.add(tiltGroup);

    const pivot = new THREE.Group();
    pivot.rotation.y = initialAngle;
    tiltGroup.add(pivot);

    const bodyAnchor = new THREE.Group();
    bodyAnchor.position.set(distance, 0, 0);
    pivot.add(bodyAnchor);

    const spinGroup = new THREE.Group();
    spinGroup.scale.setScalar(scale);
    bodyAnchor.add(spinGroup);

    if (material) {
      const mesh = new THREE.Mesh(sphereGeo, material);
      spinGroup.add(mesh);
    }

    // Subtle orbit guide arc
    tiltGroup.add(createOrbitLine(distance));

    // Optional animated sketchy orbital ribbon (pM / J_e)
    let ribbonMat = null;
    if (ribbon) {
      const ribbonGeo = new THREE.CylinderGeometry(
        distance,
        distance,
        ribbon.height ?? 0.32,
        192,
        1,
        true,
        THREE.MathUtils.degToRad(14),
        Math.PI * 2 - THREE.MathUtils.degToRad(28)
      );
      ribbonMat = createOrbitRibbonMaterial({
        width: ribbon.width ?? 0.2,
        offset: ribbon.offset ?? 0,
      });
      const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
      ribbonMesh.rotation.y = initialAngle + Math.PI * 0.4;
      tiltGroup.add(ribbonMesh);
    }

    focusTargets[key] = { anchor: bodyAnchor, radius: scale };

    updaters.push((elapsed, delta) => {
      pivot.rotation.y += orbitSpeed * delta;
      spinGroup.rotation.y += spinSpeed * delta;
      if (material?.uniforms?.uTime) material.uniforms.uTime.value = elapsed;
      if (ribbonMat) ribbonMat.uniforms.uTime.value = elapsed;
    });

    return { tiltGroup, pivot, bodyAnchor, spinGroup };
  }

  // 1. Planet 1 — Dusty Rose / Coral Inner World
  createPlanetOrbit({
    key: 'rose',
    distance: 2.9,
    scale: 0.28,
    orbitSpeed: 0.28,
    spinSpeed: 0.45,
    initialAngle: 0.65,
    tilt: [0.04, 0, -0.05],
    material: createPlanetMaterial({
      colorA: '#b5567b',
      colorB: '#e396ad',
      colorC: '#f7d4c6',
      outlineColor: '#af6282',
      fresnelColor: '#ffd4c2',
      bandFrequency: 5.5,
      swirlAmount: 1.9,
      steps: 4.0,
      seed: 1.2,
    }),
  });

  // 2. Planet 2 — Cerulean Cyan World
  createPlanetOrbit({
    key: 'cyan',
    distance: 4.3,
    scale: 0.24,
    orbitSpeed: 0.19,
    spinSpeed: 0.38,
    initialAngle: 2.85,
    tilt: [-0.06, 0, 0.08],
    material: createPlanetMaterial({
      colorA: '#1d6c8c',
      colorB: '#48b2cc',
      colorC: '#cbeff5',
      outlineColor: '#2a8eb1',
      fresnelColor: '#b5f3ff',
      bandFrequency: 4.0,
      swirlAmount: 2.3,
      steps: 4.0,
      seed: 4.7,
    }),
  });

  // 3. Planet 3 — Hero Terra (Ocean + Continents + Clouds + Animated Lensflare)
  const terra = createPlanetOrbit({
    key: 'earth',
    distance: 6.2,
    scale: 0.64,
    orbitSpeed: 0.12,
    spinSpeed: 0.18,
    initialAngle: -0.62,
    tilt: [0.05, 0, -0.08],
    material: null,
  });

  const oceanMat = createEarthOceanMaterial();
  const landMat = createEarthLandMaterial();
  const cloudsMat = createEarthCloudsMaterial();

  const oceanMesh = new THREE.Mesh(sphereGeo, oceanMat);
  const landMesh = new THREE.Mesh(sphereGeo, landMat);
  const cloudsMesh = new THREE.Mesh(sphereGeo, cloudsMat);
  cloudsMesh.scale.setScalar(1.065);
  cloudsMesh.rotation.set(-0.35, 0.4, -0.45);
  terra.spinGroup.add(oceanMesh, landMesh, cloudsMesh);

  const flare = createGeometricLensflare(depthTexture);
  overlayScene.add(flare.mesh);
  const terraWorldPos = new THREE.Vector3();
  const toSunDir = new THREE.Vector3();

  updaters.push((elapsed, delta, camera, resolution) => {
    oceanMat.uniforms.uTime.value = elapsed;
    cloudsMat.uniforms.uTime.value = elapsed;
    cloudsMesh.rotation.y += delta * 0.09;

    // Position the geometric lensflare near Terra's sun-facing rim
    terra.bodyAnchor.getWorldPosition(terraWorldPos);
    toSunDir.copy(terraWorldPos).negate().normalize();
    flare.mesh.position
      .copy(terraWorldPos)
      .addScaledVector(toSunDir, 0.55)
      .add(new THREE.Vector3(0, 0.36, 0.28));
    flare.mesh.quaternion.copy(camera.quaternion);
    flare.mat.uniforms.uTime.value = elapsed;
    flare.mat.uniforms.uResolution.value.copy(resolution);
  });

  // 4. Planet 4 — Periwinkle-Indigo Giant with Sketchy Orbital Ribbon
  createPlanetOrbit({
    key: 'giant',
    distance: 8.7,
    scale: 0.78,
    orbitSpeed: 0.075,
    spinSpeed: 0.24,
    initialAngle: 2.15,
    tilt: [-0.07, 0, 0.11],
    ribbon: { height: 0.24, width: 0.16, offset: 1.5 },
    material: createPlanetMaterial({
      colorA: '#3f4785',
      colorB: '#7a88d4',
      colorC: '#e3dcf7',
      outlineColor: '#515b9b',
      fresnelColor: '#d7dcff',
      bandFrequency: 8.5,
      swirlAmount: 1.4,
      steps: 5.0,
      seed: 9.1,
    }),
  });

  // 5. Planet 5 — Slate-Violet Ringed World + Tilted Ring + Outer Sketchy Ribbon
  const ringed = createPlanetOrbit({
    key: 'ringed',
    distance: 11.4,
    scale: 0.54,
    orbitSpeed: 0.048,
    spinSpeed: 0.22,
    initialAngle: -2.25,
    tilt: [0.09, 0, -0.12],
    ribbon: { height: 0.22, width: 0.14, offset: 8.2 },
    material: createPlanetMaterial({
      colorA: '#333048',
      colorB: '#6b648f',
      colorC: '#eac2a5',
      outlineColor: '#333048',
      fresnelColor: '#f3d2bc',
      bandFrequency: 6.2,
      swirlAmount: 1.8,
      steps: 4.0,
      seed: 14.4,
    }),
  });

  const ringGeo = new THREE.RingGeometry(1.38, 1.98, 72, 2);
  const ringMat = createPlanetaryRingMaterial({
    color: '#eac2a5',
    outlineColor: '#5d4347',
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.set(THREE.MathUtils.degToRad(74), THREE.MathUtils.degToRad(14), 0);
  ringed.bodyAnchor.add(ringMesh);

  return {
    root,
    focusTargets,
    update(elapsed, delta, camera, resolution) {
      for (const fn of updaters) {
        fn(elapsed, delta, camera, resolution);
      }
    },
  };
}
