import * as THREE from 'three';
import {
  createEarthCloudsMaterial,
  createEarthLandMaterial,
  createEarthOceanMaterial,
  createIceGiantMaterial,
  createJupiterMaterial,
  createMarsMaterial,
  createOrbitRibbonMaterial,
  createPlutoMaterial,
  createRockyCraterMaterial,
  createSaturnMaterial,
  createSaturnRingMaterial,
  createThinRingMaterial,
  createVenusMaterial,
} from '../shaders/celMaterials.js';

/**
 * Geometric 4-point lensflare sprite anchored to Earth's sunlit rim.
 */
function createGeometricLensflare(depthTexture) {
  const geo = new THREE.PlaneGeometry(0.95, 0.95);
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#fff5dc') },
      uTint: { value: new THREE.Color('#ffb86c') },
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
        if (fragDepth > sceneDepth + 0.0005) discard;

        float steppedT = floor(uTime * 18.0) / 18.0;
        float ang = steppedT * 0.55;
        float ca = cos(ang);
        float sa = sin(ang);

        vec2 p = vUv * 2.0 - 1.0;
        p = mat2(ca, -sa, sa, ca) * p;
        p /= 0.85 + 0.2 * sin(steppedT * 3.14159);

        float d = length(p);
        float spikeX = exp(-abs(p.y) * 18.0) * exp(-abs(p.x) * 3.2);
        float spikeY = exp(-abs(p.x) * 18.0) * exp(-abs(p.y) * 3.2);
        float core = exp(-d * 5.2);

        float intensity = clamp(core + spikeX + spikeY, 0.0, 1.0);
        if (intensity < 0.02) discard;

        vec3 col = mix(uTint, uColor, core);
        fragColor = vec4(col * intensity, intensity * 0.85);
      }
    `,
  });

  return { mesh: new THREE.Mesh(geo, mat), mat };
}

/**
 * Architectural orbital ellipse/circle guide line.
 */
function createOrbitLine(semiMajor, eccentricity = 0, color = '#6c778c', outlineColor = '#486c81') {
  const segments = 224;
  const pts = [];
  const p = semiMajor * (1 - eccentricity * eccentricity);
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const r = eccentricity > 0 ? p / (1 + eccentricity * Math.cos(theta)) : semiMajor;
    pts.push(new THREE.Vector3(Math.cos(theta) * r, 0, -Math.sin(theta) * r));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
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
 * Builds the 8 real solar system planets (Mercury through Neptune + Earth's Moon)
 * with realistic relative sizes, oblateness, axial tilts, colors, and surface features,
 * rendered through the stylized cel/ink G-buffer pipeline.
 */
export function createPlanets({ opaqueScene, overlayScene, depthTexture }) {
  const root = new THREE.Group();
  root.name = 'SolarPlanets';
  opaqueScene.add(root);

  const sphereGeo = new THREE.IcosahedronGeometry(1, 5);
  const updaters = [];
  const focusTargets = {};

  function createPlanetOrbit({
    key,
    distance,
    eccentricity = 0,
    scale,
    orbitSpeed,
    spinSpeed,
    initialAngle,
    orbitTilt = [0, 0, 0],
    axialTiltDeg = 0,
    orbitColor = '#6c778c',
    ribbon = null,
    material,
  }) {
    const orbitPlane = new THREE.Group();
    orbitPlane.rotation.set(orbitTilt[0], orbitTilt[1], orbitTilt[2]);
    root.add(orbitPlane);

    const bodyAnchor = new THREE.Group();
    orbitPlane.add(bodyAnchor);

    let orbitAngle = initialAngle;
    const semiLatus = distance * (1 - eccentricity * eccentricity);
    function positionOnOrbit(theta) {
      const r = eccentricity > 0 ? semiLatus / (1 + eccentricity * Math.cos(theta)) : distance;
      bodyAnchor.position.set(Math.cos(theta) * r, 0, -Math.sin(theta) * r);
    }
    positionOnOrbit(orbitAngle);

    const axialGroup = new THREE.Group();
    axialGroup.rotation.z = THREE.MathUtils.degToRad(axialTiltDeg);
    bodyAnchor.add(axialGroup);

    const spinGroup = new THREE.Group();
    if (Array.isArray(scale)) {
      spinGroup.scale.set(scale[0], scale[1], scale[2]);
    } else {
      spinGroup.scale.setScalar(scale);
    }
    axialGroup.add(spinGroup);

    if (material) {
      spinGroup.add(new THREE.Mesh(sphereGeo, material));
    }

    orbitPlane.add(createOrbitLine(distance, eccentricity, orbitColor));

    let ribbonMat = null;
    if (ribbon) {
      const ribbonGeo = new THREE.CylinderGeometry(
        distance,
        distance,
        ribbon.height ?? 0.22,
        220,
        1,
        true,
        THREE.MathUtils.degToRad(14),
        Math.PI * 2 - THREE.MathUtils.degToRad(28)
      );
      ribbonMat = createOrbitRibbonMaterial({
        width: ribbon.width ?? 0.16,
        offset: ribbon.offset ?? 0,
      });
      const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
      ribbonMesh.rotation.y = initialAngle + Math.PI * 0.4;
      orbitPlane.add(ribbonMesh);
    }

    const maxRadius = Array.isArray(scale) ? Math.max(...scale) : scale;
    focusTargets[key] = { anchor: bodyAnchor, radius: maxRadius };

    updaters.push((elapsed, delta) => {
      orbitAngle += orbitSpeed * delta;
      positionOnOrbit(orbitAngle);
      spinGroup.rotation.y += spinSpeed * delta;
      if (material?.uniforms?.uTime) material.uniforms.uTime.value = elapsed;
      if (ribbonMat) ribbonMat.uniforms.uTime.value = elapsed;
    });

    return { orbitPlane, bodyAnchor, axialGroup, spinGroup };
  }

  // 1. Mercury — Smallest, heavily cratered slate-grey rocky world (7° orbital inclination)
  createPlanetOrbit({
    key: 'mercury',
    distance: 2.75,
    scale: 0.16,
    orbitSpeed: 0.46,
    spinSpeed: 0.12,
    initialAngle: 3.7,
    orbitTilt: [0.06, 0, -0.08],
    axialTiltDeg: 0.03,
    material: createRockyCraterMaterial({
      colorBase: '#9c958d',
      colorShadow: '#6b655e',
      colorRim: '#c4bdb3',
      outlineColor: '#48433d',
      craterScale: 4.5,
      seed: 1.4,
    }),
  });

  // 2. Venus — Thick golden-cream sulfuric clouds with retrograde spin
  createPlanetOrbit({
    key: 'venus',
    distance: 3.6,
    scale: 0.27,
    orbitSpeed: 0.31,
    spinSpeed: -0.08,
    initialAngle: 2.65,
    orbitTilt: [-0.04, 0, 0.05],
    axialTiltDeg: 177.4,
    material: createVenusMaterial(),
  });

  // 3. Earth + Moon — Cobalt ocean, green/ochre continents, polar caps, clouds, orbiting Moon
  const earth = createPlanetOrbit({
    key: 'earth',
    distance: 4.65,
    scale: 0.29,
    orbitSpeed: 0.22,
    spinSpeed: 0.35,
    initialAngle: -0.68,
    orbitTilt: [0.0, 0, 0.0],
    axialTiltDeg: 23.4,
    material: null,
  });

  const oceanMat = createEarthOceanMaterial();
  const landMat = createEarthLandMaterial();
  const cloudsMat = createEarthCloudsMaterial();
  const cloudsMesh = new THREE.Mesh(sphereGeo, cloudsMat);
  cloudsMesh.scale.setScalar(1.06);
  earth.spinGroup.add(
    new THREE.Mesh(sphereGeo, oceanMat),
    new THREE.Mesh(sphereGeo, landMat),
    cloudsMesh
  );

  // Earth's Moon
  const moonPivot = new THREE.Group();
  moonPivot.rotation.z = THREE.MathUtils.degToRad(5.1);
  earth.bodyAnchor.add(moonPivot);
  const moonMesh = new THREE.Mesh(
    sphereGeo,
    createRockyCraterMaterial({
      colorBase: '#b8b6b2',
      colorShadow: '#7f7d7a',
      colorRim: '#dedcd7',
      outlineColor: '#4f4e4c',
      craterScale: 3.6,
      seed: 8.2,
    })
  );
  moonMesh.scale.setScalar(0.08);
  moonMesh.position.set(0.56, 0, 0);
  moonPivot.add(moonMesh);

  const flare = createGeometricLensflare(depthTexture);
  overlayScene.add(flare.mesh);
  const earthWorldPos = new THREE.Vector3();
  const toSunDir = new THREE.Vector3();

  updaters.push((elapsed, delta, camera, resolution) => {
    oceanMat.uniforms.uTime.value = elapsed;
    cloudsMat.uniforms.uTime.value = elapsed;
    cloudsMesh.rotation.y += delta * 0.14;
    moonPivot.rotation.y += delta * 1.1;

    earth.bodyAnchor.getWorldPosition(earthWorldPos);
    toSunDir.copy(earthWorldPos).negate().normalize();
    flare.mesh.position
      .copy(earthWorldPos)
      .addScaledVector(toSunDir, 0.34)
      .add(new THREE.Vector3(0, 0.2, 0.16));
    flare.mesh.quaternion.copy(camera.quaternion);
    flare.mat.uniforms.uTime.value = elapsed;
    flare.mat.uniforms.uResolution.value.copy(resolution);
  });

  // 4. Mars — Rusty iron-oxide surface, dark basalt plains, white polar ice caps
  createPlanetOrbit({
    key: 'mars',
    distance: 5.75,
    scale: 0.20,
    orbitSpeed: 0.16,
    spinSpeed: 0.34,
    initialAngle: -0.18,
    orbitTilt: [0.03, 0, -0.04],
    axialTiltDeg: 25.2,
    material: createMarsMaterial(),
  });

  // (Main Asteroid Belt occupies r = 6.6 .. 8.3 between Mars and Jupiter)

  // 5. Jupiter — Largest planet, oblate spheroid, turbulent bands + Great Red Spot
  createPlanetOrbit({
    key: 'jupiter',
    distance: 9.5,
    scale: [0.88, 0.82, 0.88], // ~6.5% polar flattening
    orbitSpeed: 0.085,
    spinSpeed: 0.65,
    initialAngle: 2.38,
    orbitTilt: [-0.02, 0, 0.03],
    axialTiltDeg: 3.1,
    ribbon: { height: 0.22, width: 0.15, offset: 1.5 },
    material: createJupiterMaterial(),
  });

  // 6. Saturn — Second largest, strongest oblateness (~9.8%), Cassini-divided multi-ring system
  const saturn = createPlanetOrbit({
    key: 'saturn',
    distance: 12.8,
    scale: [0.74, 0.67, 0.74],
    orbitSpeed: 0.055,
    spinSpeed: 0.58,
    initialAngle: -2.25,
    orbitTilt: [0.04, 0, -0.04],
    axialTiltDeg: 26.7,
    ribbon: { height: 0.22, width: 0.14, offset: 8.2 },
    material: createSaturnMaterial(),
  });

  const saturnRingGeo = new THREE.RingGeometry(1.32, 2.38, 96, 2);
  const saturnRingMesh = new THREE.Mesh(
    saturnRingGeo,
    createSaturnRingMaterial({ innerRadius: 1.32, outerRadius: 2.38 })
  );
  saturnRingMesh.rotation.x = Math.PI * 0.5;
  saturn.axialGroup.add(saturnRingMesh);

  // 7. Uranus — Pale cyan-aqua ice giant rolled sideways at 97.8° axial tilt + thin ring
  const uranus = createPlanetOrbit({
    key: 'uranus',
    distance: 15.6,
    scale: 0.44,
    orbitSpeed: 0.036,
    spinSpeed: -0.4,
    initialAngle: 0.42,
    orbitTilt: [-0.02, 0, 0.03],
    axialTiltDeg: 97.8,
    material: createIceGiantMaterial({
      colorDeep: '#5fb4c4',
      colorMid: '#8ad9e3',
      colorStreak: '#cef5fa',
      outlineColor: '#377380',
      isNeptune: false,
    }),
  });

  const uranusRingMesh = new THREE.Mesh(
    new THREE.RingGeometry(1.38, 1.50, 72, 1),
    createThinRingMaterial({ color: '#a8e3ec', outlineColor: '#3d7987' })
  );
  uranusRingMesh.rotation.x = Math.PI * 0.5;
  uranus.axialGroup.add(uranusRingMesh);

  // 8. Neptune — Deep cobalt-azure ice giant with methane cirrus streaks
  createPlanetOrbit({
    key: 'neptune',
    distance: 18.2,
    scale: 0.42,
    orbitSpeed: 0.024,
    spinSpeed: 0.42,
    initialAngle: -1.18,
    orbitTilt: [0.03, 0, -0.03],
    axialTiltDeg: 28.3,
    material: createIceGiantMaterial({
      colorDeep: '#2852c4',
      colorMid: '#4c7ef2',
      colorStreak: '#cde2ff',
      outlineColor: '#172b7a',
      isNeptune: true,
    }),
  });

  // 9. Pluto — Eccentric 17.1°-inclined dwarf planet with Tombaugh Regio heart
  createPlanetOrbit({
    key: 'pluto',
    distance: 21.4,
    eccentricity: 0.22,
    scale: 0.125,
    orbitSpeed: 0.017,
    spinSpeed: -0.14,
    initialAngle: 0.75,
    orbitTilt: [THREE.MathUtils.degToRad(8.5), 0, THREE.MathUtils.degToRad(17.1)],
    axialTiltDeg: 22.0,
    orbitColor: '#7c738f',
    material: createPlutoMaterial(),
  });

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
