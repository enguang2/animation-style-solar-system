import * as THREE from 'three';
import { GLSL_NOISE } from './noise.js';

const GBUFFER_VERT = /* glsl */ `
uniform float uTime;
uniform float uDistortAmount;
uniform float uDistortSpeed;

out vec2 vUv;
out vec3 vLocalPos;
out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vEye;

${GLSL_NOISE}

void main() {
  vec3 pos = position;

  if (uDistortAmount > 0.0001) {
    float n = snoise(pos * 0.85 + vec3(uTime * uDistortSpeed));
    pos = pos * (1.0 + n * uDistortAmount);
  }

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * viewMatrix * worldPos;

  vUv = uv;
  vLocalPos = position;
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vEye = normalize(worldPos.xyz - cameraPosition);
}
`;

/**
 * Sun surface material: animated organic noise displacement, solar granulation,
 * warm peach Fresnel rim, and burnt terracotta outline.
 */
export function createSunMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uDistortAmount: { value: 0.045 },
      uDistortSpeed: { value: 0.18 },
      uOutlineColor: { value: new THREE.Color('#9a5024') },
      uFresnelColor: { value: new THREE.Color('#ffd3b6') },
    },
    vertexShader: GBUFFER_VERT,
    fragmentShader: /* glsl */ `
      precision highp float;

      in vec2 vUv;
      in vec3 vLocalPos;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in vec3 vEye;

      layout(location = 0) out vec4 gColor;
      layout(location = 1) out vec4 gNormal;
      layout(location = 2) out vec4 gOutline;

      uniform float uTime;
      uniform vec3 uOutlineColor;
      uniform vec3 uFresnelColor;

      ${GLSL_NOISE}

      void main() {
        vec3 p = normalize(vLocalPos);
        float n1 = fbm3(p * 3.1 + vec3(uTime * 0.14, -uTime * 0.09, uTime * 0.06));
        float n2 = fbm3(p * 7.5 - vec3(uTime * 0.22));
        float plasma = clamp(n1 * 0.65 + n2 * 0.35 + 0.52, 0.0, 1.0);
        float stepped = mix(plasma, quantize(plasma, 4.0), 0.55);

        vec3 coreDark = vec3(0.92, 0.43, 0.28);
        vec3 midPeach = vec3(1.00, 0.70, 0.53);
        vec3 hotCream = vec3(1.00, 0.93, 0.78);

        vec3 col = mix(coreDark, midPeach, smoothstep(0.15, 0.58, stepped));
        col = mix(col, hotCream, smoothstep(0.55, 0.88, stepped));

        float fresnel = pow(1.0 - max(dot(-vEye, normalize(vWorldNormal)), 0.0), 2.0);
        col = mix(col, uFresnelColor, fresnel * 0.85);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 0.0); // 0.0 = self-luminous
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

/**
 * Procedural banded / cratered / marbled planet shader for planets 1, 2, 4, 5.
 */
export function createPlanetMaterial({
  colorA,
  colorB,
  colorC,
  outlineColor,
  fresnelColor = '#ffffff',
  bandFrequency = 4.0,
  swirlAmount = 1.6,
  steps = 4.0,
  seed = 0.0,
}) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uDistortAmount: { value: 0.0 },
      uDistortSpeed: { value: 0.0 },
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) },
      uColorC: { value: new THREE.Color(colorC) },
      uOutlineColor: { value: new THREE.Color(outlineColor) },
      uFresnelColor: { value: new THREE.Color(fresnelColor) },
      uBandFreq: { value: bandFrequency },
      uSwirl: { value: swirlAmount },
      uSteps: { value: steps },
      uSeed: { value: seed },
    },
    vertexShader: GBUFFER_VERT,
    fragmentShader: /* glsl */ `
      precision highp float;

      in vec2 vUv;
      in vec3 vLocalPos;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in vec3 vEye;

      layout(location = 0) out vec4 gColor;
      layout(location = 1) out vec4 gNormal;
      layout(location = 2) out vec4 gOutline;

      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform vec3 uColorC;
      uniform vec3 uOutlineColor;
      uniform vec3 uFresnelColor;
      uniform float uBandFreq;
      uniform float uSwirl;
      uniform float uSteps;
      uniform float uSeed;

      ${GLSL_NOISE}

      void main() {
        vec3 p = normalize(vLocalPos);
        float turb = fbm3(p * 2.8 + vec3(uSeed));
        float detail = fbm3(p * 6.4 - vec3(uSeed * 1.7));

        float bandCoord = p.y * uBandFreq + turb * uSwirl + detail * 0.45;
        float pattern = clamp(sin(bandCoord) * 0.5 + 0.5 + detail * 0.2, 0.0, 1.0);
        float celPattern = mix(pattern, quantize(pattern, uSteps), 0.72);

        vec3 col = mix(uColorA, uColorB, smoothstep(0.15, 0.62, celPattern));
        col = mix(col, uColorC, smoothstep(0.58, 0.92, celPattern));

        float fresnel = pow(1.0 - max(dot(-vEye, normalize(vWorldNormal)), 0.0), 2.5);
        col = mix(col, uFresnelColor, fresnel * 0.35);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

const EARTH_CONTINENT_GLSL = /* glsl */ `
float getContinentField(vec3 p) {
  float big = fbm3(p * 1.65 + vec3(2.4, -1.3, 0.8));
  float ridge = snoise(p * 3.8 + vec3(-4.1, 2.2, 1.7)) * 0.28;
  return big + ridge;
}
`;

/**
 * Hero Earth Ocean: pastel sky-blue to violet gradient, quantized bathymetry steps,
 * flowing ripple highlights, and shore wave rings synced to the continent SDF.
 */
export function createEarthOceanMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uDistortAmount: { value: 0.0 },
      uDistortSpeed: { value: 0.0 },
      uColor1: { value: new THREE.Color('#9cbeda') },
      uColor2: { value: new THREE.Color('#ad96cb') },
      uOutlineColor: { value: new THREE.Color('#3d6177') },
    },
    vertexShader: GBUFFER_VERT,
    fragmentShader: /* glsl */ `
      precision highp float;

      in vec2 vUv;
      in vec3 vLocalPos;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in vec3 vEye;

      layout(location = 0) out vec4 gColor;
      layout(location = 1) out vec4 gNormal;
      layout(location = 2) out vec4 gOutline;

      uniform float uTime;
      uniform vec3 uColor1;
      uniform vec3 uColor2;
      uniform vec3 uOutlineColor;

      ${GLSL_NOISE}
      ${EARTH_CONTINENT_GLSL}

      void main() {
        vec3 p = normalize(vLocalPos);
        float landField = getContinentField(p);

        // Coastal proximity (positive near coast in sea)
        float coastDist = clamp(0.14 - landField, 0.0, 0.8);
        float depthSteps = quantize(clamp(1.0 - coastDist * 1.5, 0.0, 0.999), 5.0);

        // Vertical pastel sky-to-violet gradient matching C4
        vec3 seaBase = mix(uColor2, uColor1, p.y * 0.5 + 0.5);
        seaBase = mix(seaBase * 0.82, seaBase * 1.12, depthSteps * 0.7);

        // Animated shore ripple waves (just like ripplewaves in C4)
        float shoreZone = smoothstep(0.28, 0.0, coastDist);
        float ripple = fract(coastDist * 14.0 - uTime * 0.35);
        float rippleRing = smoothstep(0.0, 0.25, ripple) * smoothstep(0.55, 0.3, ripple) * shoreZone;

        // Subtle flowing wave shimmer
        float waveNoise = snoise(p * 9.0 + vec3(uTime * 0.18, -uTime * 0.12, 0.0));
        float waveHighlight = smoothstep(0.45, 0.65, waveNoise) * 0.16;

        vec3 col = seaBase + vec3(rippleRing * 0.22 + waveHighlight);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

/**
 * Hero Earth Continents: raised terrain displacement + lavender-to-ice elevation shading.
 */
export function createEarthLandMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uColor1: { value: new THREE.Color('#e3def3') },
      uColor2: { value: new THREE.Color('#b2c4e6') },
      uOutlineColor: { value: new THREE.Color('#3d6177') },
    },
    vertexShader: /* glsl */ `
      out vec3 vLocalPos;
      out vec3 vWorldPos;
      out vec3 vWorldNormal;
      out float vLandMask;

      ${GLSL_NOISE}
      ${EARTH_CONTINENT_GLSL}

      void main() {
        vec3 p = normalize(position);
        float field = getContinentField(p);
        vLandMask = field;

        float raise = smoothstep(0.11, 0.25, field) * 0.032;
        vec3 pos = position + normalize(position) * raise;

        vec4 worldPos = modelMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
        vLocalPos = position;
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      in vec3 vLocalPos;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in float vLandMask;

      layout(location = 0) out vec4 gColor;
      layout(location = 1) out vec4 gNormal;
      layout(location = 2) out vec4 gOutline;

      uniform vec3 uColor1;
      uniform vec3 uColor2;
      uniform vec3 uOutlineColor;

      ${GLSL_NOISE}

      void main() {
        if (vLandMask < 0.12) discard;

        vec3 p = normalize(vLocalPos);
        float elev = quantize(clamp((vLandMask - 0.12) * 3.0, 0.0, 0.999), 3.0);
        vec3 col = mix(uColor2, uColor1, p.y * 0.5 + 0.5);
        col = mix(col * 0.92, col * 1.10, elev);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });
}

/**
 * Hero Earth Drifting Toon Clouds: FBM noise cutout with crisp cel outline.
 */
export function createEarthCloudsMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uDistortAmount: { value: 0.015 },
      uDistortSpeed: { value: 0.12 },
      uOutlineColor: { value: new THREE.Color('#3d6177') },
    },
    vertexShader: GBUFFER_VERT,
    fragmentShader: /* glsl */ `
      precision highp float;

      in vec2 vUv;
      in vec3 vLocalPos;
      in vec3 vWorldPos;
      in vec3 vWorldNormal;
      in vec3 vEye;

      layout(location = 0) out vec4 gColor;
      layout(location = 1) out vec4 gNormal;
      layout(location = 2) out vec4 gOutline;

      uniform float uTime;
      uniform vec3 uOutlineColor;

      ${GLSL_NOISE}

      void main() {
        vec3 p = normalize(vLocalPos);
        float c = fbm3(p * 2.5 + vec3(uTime * 0.03, 0.0, -uTime * 0.02));
        if (c < 0.14) discard;

        vec3 col = vec3(0.98, 0.97, 0.95);
        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });
}

/**
 * Sketchy Animated Orbital Ribbon Shader (inspired by J_e / pM in SceneSolar).
 * Renders an undulating open-ended ribbon with front/back shading and slate ink outline.
 */
export function createOrbitRibbonMaterial({ width = 0.22, offset = 0 } = {}) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uWidth: { value: width },
      uOffset: { value: offset },
      uOutlineColor: { value: new THREE.Color('#486c81') },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      out vec3 vWorldNormal;
      void main() {
        vUv = uv;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      in vec2 vUv;
      in vec3 vWorldNormal;

      layout(location = 0) out vec4 gColor;
      layout(location = 1) out vec4 gNormal;
      layout(location = 2) out vec4 gOutline;

      uniform float uTime;
      uniform float uWidth;
      uniform float uOffset;
      uniform vec3 uOutlineColor;

      ${GLSL_NOISE}

      void main() {
        float t = vUv.x * 16.0 + uOffset;
        float wobble1 = snoise(vec3(t * 0.65, uTime * 0.12, uOffset)) * 0.14;
        float wobble2 = snoise(vec3(t * 1.4 - 4.0, -uTime * 0.09, uOffset + 3.0)) * 0.09;

        // Taper smoothly at both ends of the open ribbon
        float endTaper = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
        float halfThick = (0.18 + uWidth * 0.55) * endTaper;
        float center = 0.5 + wobble1 * 0.35;

        float lower = center - halfThick + wobble2 * 0.25;
        float upper = center + halfThick - wobble1 * 0.2;

        if (vUv.y < lower || vUv.y > upper) discard;

        vec3 frontColor = vec3(0.80, 0.80, 0.79);
        vec3 backColor = vec3(0.58, 0.61, 0.72);
        vec3 col = gl_FrontFacing ? frontColor : backColor;

        // Smooth sketchy inner tint near edge without aliasing stipple
        float distToEdge = min(vUv.y - lower, upper - vUv.y);
        float edgeShade = smoothstep(0.05, 0.0, distToEdge);
        col = mix(col, uOutlineColor * 1.2, edgeShade * 0.35);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(gl_FrontFacing ? vWorldNormal : -vWorldNormal), 0.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

/**
 * Tilted Flat Planetary Ring Material (Planet 5).
 */
export function createPlanetaryRingMaterial({ color = '#eac2a5', outlineColor = '#5d4347' } = {}) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOutlineColor: { value: new THREE.Color(outlineColor) },
    },
    vertexShader: /* glsl */ `
      out vec3 vLocalPos;
      out vec3 vWorldNormal;
      void main() {
        vLocalPos = position;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      in vec3 vLocalPos;
      in vec3 vWorldNormal;

      layout(location = 0) out vec4 gColor;
      layout(location = 1) out vec4 gNormal;
      layout(location = 2) out vec4 gOutline;

      uniform vec3 uColor;
      uniform vec3 uOutlineColor;

      ${GLSL_NOISE}

      void main() {
        float r = length(vLocalPos.xy);
        float band = sin(r * 28.0) * 0.5 + 0.5;
        if (band < 0.14) discard; // crisp ring gaps

        vec3 col = mix(uColor * 0.82, uColor * 1.08, step(0.55, band));
        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(gl_FrontFacing ? vWorldNormal : -vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

/**
 * Instanced Faceted Asteroid Belt Material (inspired by t_ in SceneSolar).
 * Animates orbital motion + 3D quaternion tumbling right on the GPU!
 */
export function createAsteroidInstancedMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uBaseColor: { value: new THREE.Color('#27328f') },
      uAccentColor: { value: new THREE.Color('#5a67c9') },
      uOutlineColor: { value: new THREE.Color('#0f1442') },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aOrbitParams; // x: orbitAngle0, y: radiusOffset, z: yOffset, w: scale
      attribute vec4 aSpinParams;  // xyz: axis, w: speed

      uniform float uTime;

      out vec3 vWorldPos;
      out vec3 vNormalLocal;
      out float vShadeSeed;

      vec3 rotateAxisAngle(vec3 v, vec3 axis, float angle) {
        float s = sin(angle);
        float c = cos(angle);
        return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
      }

      void main() {
        float orbitSpeed = 0.045 / (0.65 + aOrbitParams.w * 0.45);
        float theta = aOrbitParams.x + uTime * orbitSpeed;

        // Tumbling rotation
        vec3 axis = normalize(aSpinParams.xyz);
        float spinAngle = uTime * aSpinParams.w + aOrbitParams.x * 5.0;
        vec3 localPos = rotateAxisAngle(position * aOrbitParams.w, axis, spinAngle);

        // Elliptical belt path sweeping gracefully around the outer system
        float beltRadius = 14.2 + aOrbitParams.y;
        vec3 centerPos = vec3(
          cos(theta) * beltRadius,
          aOrbitParams.z + sin(theta * 2.0) * 0.45,
          sin(theta) * beltRadius * 0.92
        );

        vec4 worldPos = modelMatrix * vec4(centerPos + localPos, 1.0);
        gl_Position = projectionMatrix * viewMatrix * worldPos;

        vWorldPos = worldPos.xyz;
        vNormalLocal = normalize(mat3(modelMatrix) * rotateAxisAngle(normal, axis, spinAngle));
        vShadeSeed = fract(aOrbitParams.x * 13.37);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      in vec3 vWorldPos;
      in vec3 vNormalLocal;
      in float vShadeSeed;

      layout(location = 0) out vec4 gColor;
      layout(location = 1) out vec4 gNormal;
      layout(location = 2) out vec4 gOutline;

      uniform vec3 uBaseColor;
      uniform vec3 uAccentColor;
      uniform vec3 uOutlineColor;

      ${GLSL_NOISE}

      void main() {
        vec3 col = mix(uBaseColor, uAccentColor, vShadeSeed * 0.75);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vNormalLocal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}
