import * as THREE from 'three';
import { createSunMaterial } from '../shaders/celMaterials.js';
import { GLSL_NOISE } from '../shaders/noise.js';

/**
 * Builds the Sun core (opaque G-buffer scene) plus its pulsing radial corona
 * halo and rising coral-pink ember particles (transparent overlay scene).
 */
export function createSun({ depthTexture }) {
  // 1. Displaced Solar Sphere (G-Buffer)
  const sunGeo = new THREE.IcosahedronGeometry(1.55, 5);
  const sunMat = createSunMaterial();
  const sunMesh = new THREE.Mesh(sunGeo, sunMat);
  sunMesh.name = 'SunCore';

  // 2. Pulsing Radial Corona Billboard (Overlay, depth-occluded via tDepth)
  const coronaGeo = new THREE.PlaneGeometry(7.2, 7.2);
  const coronaMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#ffb286') },
      uStrength: { value: 1.45 },
      tDepth: { value: depthTexture },
      uResolution: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      out float vClipZ;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vec4 clipPos = projectionMatrix * mvPos;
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
      uniform float uStrength;
      uniform sampler2D tDepth;
      uniform vec2 uResolution;

      void main() {
        vec2 screenUV = gl_FragCoord.xy / uResolution;
        float sceneDepth = texture(tDepth, screenUV).x;
        float fragDepth = vClipZ * 0.5 + 0.5;
        if (fragDepth > sceneDepth + 0.0001) discard;

        vec2 p = vUv * 2.0 - 1.0;
        float dist = length(p);
        if (dist > 1.0) discard;

        // Soft outer radial halo that blooms gently beyond the Sun's ink outline
        float outerMask = smoothstep(0.32, 0.48, dist);
        float glow = pow(clamp(1.0 - dist, 0.0, 1.0), 2.1) * (0.25 + 0.75 * outerMask);
        float pulse = fract(glow * 2.8 + uTime * 0.14);
        float ring = smoothstep(1.0, 0.25, pulse) * smoothstep(0.0, 0.12, pulse);

        vec3 col = uColor * (0.75 + 0.35 * (1.0 - pulse));
        float alpha = glow * (0.45 + 0.45 * ring) * uStrength;
        fragColor = vec4(col * alpha, alpha);
      }
    `,
  });
  const coronaMesh = new THREE.Mesh(coronaGeo, coronaMat);
  coronaMesh.name = 'SunCorona';

  // 3. Rising Solar Ember Particles (Overlay)
  const count = 650;
  const particleGeo = new THREE.BufferGeometry();
  const basePositions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = u * 2.0 * Math.PI;
    const phi = Math.acos(2.0 * v - 1.0);
    const r = 1.56 + Math.random() * 0.15;

    basePositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    basePositions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    basePositions[i * 3 + 2] = r * Math.cos(phi);

    seeds[i * 4] = Math.random();
    seeds[i * 4 + 1] = Math.random();
    seeds[i * 4 + 2] = Math.random();
    seeds[i * 4 + 3] = 0.6 + Math.random() * 0.8;
  }

  particleGeo.setAttribute('position', new THREE.BufferAttribute(basePositions, 3));
  particleGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));

  const particleMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uDpr: { value: 1 },
      uColor: { value: new THREE.Color('#ed6975') },
      uColorHot: { value: new THREE.Color('#ffb286') },
      tDepth: { value: depthTexture },
      uResolution: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uDpr;

      out float vLife;
      out float vSeed;
      out float vClipZ;

      ${GLSL_NOISE}

      void main() {
        float life = fract(aSeed.x + uTime * 0.16 * aSeed.w);
        vec3 dir = normalize(position);
        vec3 swirlOffset = vec3(
          sin(uTime * 0.9 + aSeed.y * 6.28),
          cos(uTime * 0.7 + aSeed.z * 6.28),
          sin(uTime * 0.8 + aSeed.x * 6.28)
        ) * 0.18 * life;

        vec3 pos = position + dir * (life * 1.15) + swirlOffset;
        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        vec4 clipPos = projectionMatrix * mvPos;
        gl_Position = clipPos;

        float taper = 1.0 - smoothstep(0.65, 1.0, abs(life * 2.0 - 1.0));
        gl_PointSize = (26.0 / max(-mvPos.z, 1.0)) * (0.5 + aSeed.y * 0.9) * taper * uDpr;

        vLife = life;
        vSeed = aSeed.z;
        vClipZ = clipPos.z / clipPos.w;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in float vLife;
      in float vSeed;
      in float vClipZ;
      out vec4 fragColor;

      uniform vec3 uColor;
      uniform vec3 uColorHot;
      uniform sampler2D tDepth;
      uniform vec2 uResolution;

      void main() {
        vec2 screenUV = gl_FragCoord.xy / uResolution;
        float sceneDepth = texture(tDepth, screenUV).x;
        float fragDepth = vClipZ * 0.5 + 0.5;
        if (fragDepth > sceneDepth + 0.001) discard;

        vec2 c = gl_PointCoord - 0.5;
        float r = length(c);
        if (r > 0.5) discard;

        float soft = smoothstep(0.5, 0.05, r);
        float fade = 1.0 - smoothstep(0.6, 1.0, abs(vLife * 2.0 - 1.0));
        vec3 col = mix(uColorHot, uColor, vSeed);
        float alpha = soft * fade * 0.55;
        fragColor = vec4(col * alpha, alpha);
      }
    `,
  });

  const particles = new THREE.Points(particleGeo, particleMat);
  particles.name = 'SunEmbers';

  return {
    sunMesh,
    coronaMesh,
    particles,
    update(elapsed, camera, resolution, dpr) {
      sunMat.uniforms.uTime.value = elapsed;
      sunMesh.rotation.y = elapsed * 0.08;

      coronaMesh.quaternion.copy(camera.quaternion);
      coronaMat.uniforms.uTime.value = elapsed;
      coronaMat.uniforms.uResolution.value.copy(resolution);

      particleMat.uniforms.uTime.value = elapsed;
      particleMat.uniforms.uDpr.value = dpr;
      particleMat.uniforms.uResolution.value.copy(resolution);
    },
  };
}
