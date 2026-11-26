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
 * Sun surface material: solar granulation, warm golden-orange plasma,
 * Fresnel rim, and burnt amber outline.
 */
export function createSunMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uDistortAmount: { value: 0.04 },
      uDistortSpeed: { value: 0.16 },
      uOutlineColor: { value: new THREE.Color('#9a4818') },
      uFresnelColor: { value: new THREE.Color('#ffe2a8') },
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
        float n1 = fbm3(p * 3.6 + vec3(uTime * 0.13, -uTime * 0.08, uTime * 0.05));
        float n2 = fbm3(p * 9.0 - vec3(uTime * 0.2));
        float spot = smoothstep(0.45, 0.72, snoise(p * 2.4 + vec3(uTime * 0.04)));
        float plasma = clamp(n1 * 0.6 + n2 * 0.35 + 0.54 - spot * 0.18, 0.0, 1.0);
        float stepped = mix(plasma, quantize(plasma, 4.0), 0.5);

        vec3 coreDark = vec3(0.95, 0.42, 0.18);
        vec3 midGold = vec3(1.00, 0.72, 0.35);
        vec3 hotCream = vec3(1.00, 0.95, 0.76);

        vec3 col = mix(coreDark, midGold, smoothstep(0.15, 0.58, stepped));
        col = mix(col, hotCream, smoothstep(0.55, 0.88, stepped));

        float fresnel = pow(1.0 - max(dot(-vEye, normalize(vWorldNormal)), 0.0), 2.1);
        col = mix(col, uFresnelColor, fresnel * 0.85);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 0.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

/**
 * Cratered rocky shader for Mercury & Earth's Moon.
 */
export function createRockyCraterMaterial({
  colorBase = '#9e978e',
  colorShadow = '#6a645d',
  colorRim = '#c7c0b6',
  outlineColor = '#4a4540',
  craterScale = 4.2,
  seed = 0.0,
} = {}) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uDistortAmount: { value: 0.0 },
      uDistortSpeed: { value: 0.0 },
      uColorBase: { value: new THREE.Color(colorBase) },
      uColorShadow: { value: new THREE.Color(colorShadow) },
      uColorRim: { value: new THREE.Color(colorRim) },
      uOutlineColor: { value: new THREE.Color(outlineColor) },
      uCraterScale: { value: craterScale },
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

      uniform vec3 uColorBase;
      uniform vec3 uColorShadow;
      uniform vec3 uColorRim;
      uniform vec3 uOutlineColor;
      uniform float uCraterScale;
      uniform float uSeed;

      ${GLSL_NOISE}

      void main() {
        vec3 p = normalize(vLocalPos) + vec3(uSeed);
        float maria = fbm3(p * 2.2);
        vec2 c1 = craterField(p, uCraterScale);
        vec2 c2 = craterField(p + vec3(3.1), uCraterScale * 2.1);

        float bowl = clamp(c1.x * 0.7 + c2.x * 0.45, 0.0, 1.0);
        float rim = clamp(c1.y * 0.75 + c2.y * 0.45, 0.0, 1.0);

        vec3 col = mix(uColorShadow, uColorBase, smoothstep(-0.35, 0.35, maria));
        col = mix(col, uColorShadow * 0.85, bowl * 0.65);
        col = mix(col, uColorRim, rim * 0.75);
        col = mix(col, quantizeColor(col, 6.0), 0.35);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

/**
 * Venus shader: thick golden-cream sulfuric cloud deck with V-shaped chevron super-rotation streaks.
 */
export function createVenusMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uDistortAmount: { value: 0.0 },
      uDistortSpeed: { value: 0.0 },
      uOutlineColor: { value: new THREE.Color('#8c6730') },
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
        float lon = atan(p.z, p.x);
        float lat = p.y;

        // Characteristic Venus V-chevron cloud streaks
        float chevron = lon * 2.0 - abs(lat) * 4.5 - uTime * 0.15;
        float swirl = fbm3(vec3(cos(chevron), lat * 2.5, sin(chevron)) * 2.2);
        float bands = sin(lat * 10.0 + swirl * 3.0) * 0.5 + 0.5;
        float val = clamp(mix(bands, swirl * 0.5 + 0.5, 0.45), 0.0, 1.0);
        float cel = mix(val, quantize(val, 4.0), 0.65);

        vec3 deepOchre = vec3(0.78, 0.59, 0.33);
        vec3 warmCream = vec3(0.93, 0.81, 0.56);
        vec3 brightHaze = vec3(0.98, 0.91, 0.74);

        vec3 col = mix(deepOchre, warmCream, smoothstep(0.15, 0.6, cel));
        col = mix(col, brightHaze, smoothstep(0.6, 0.92, cel));

        float fresnel = pow(1.0 - max(dot(-vEye, normalize(vWorldNormal)), 0.0), 2.4);
        col = mix(col, brightHaze, fresnel * 0.45);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

const EARTH_CONTINENT_GLSL = /* glsl */ `
float getContinentField(vec3 p) {
  float big = fbm3(p * 1.75 + vec3(2.4, -1.3, 0.8));
  float ridge = snoise(p * 4.2 + vec3(-4.1, 2.2, 1.7)) * 0.25;
  return big + ridge;
}
`;

/**
 * Earth Ocean: deep cobalt-cerulean oceans with quantized bathymetry and shore ripples.
 */
export function createEarthOceanMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uDistortAmount: { value: 0.0 },
      uDistortSpeed: { value: 0.0 },
      uColorDeep: { value: new THREE.Color('#235fa8') },
      uColorShallow: { value: new THREE.Color('#47a2d6') },
      uOutlineColor: { value: new THREE.Color('#1d416b') },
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
      uniform vec3 uColorDeep;
      uniform vec3 uColorShallow;
      uniform vec3 uOutlineColor;

      ${GLSL_NOISE}
      ${EARTH_CONTINENT_GLSL}

      void main() {
        vec3 p = normalize(vLocalPos);
        float landField = getContinentField(p);
        float coastDist = clamp(0.14 - landField, 0.0, 0.8);
        float depthSteps = quantize(clamp(1.0 - coastDist * 1.7, 0.0, 0.999), 4.0);

        vec3 col = mix(uColorDeep, uColorShallow, depthSteps * 0.78);

        // Animated coastal ripple waves
        float shoreZone = smoothstep(0.24, 0.0, coastDist);
        float ripple = fract(coastDist * 15.0 - uTime * 0.35);
        float rippleRing = smoothstep(0.0, 0.25, ripple) * smoothstep(0.55, 0.3, ripple) * shoreZone;
        col += vec3(rippleRing * 0.2);

        // Polar ice shelf cap
        float ice = smoothstep(0.80, 0.90, abs(p.y) + snoise(p * 6.0) * 0.05);
        col = mix(col, vec3(0.94, 0.97, 1.0), ice);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

/**
 * Earth Continents: green/ochre landmasses + white polar ice caps.
 */
export function createEarthLandMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uOutlineColor: { value: new THREE.Color('#1d416b') },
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

        float raise = smoothstep(0.11, 0.28, field) * 0.032;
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

      uniform vec3 uOutlineColor;

      ${GLSL_NOISE}
      ${EARTH_CONTINENT_GLSL}

      void main() {
        vec3 p = normalize(vLocalPos);
        float fragLand = getContinentField(p);
        if (fragLand < 0.12) discard;

        float biome = snoise(p * 3.5 + vec3(5.2));
        vec3 lushGreen = vec3(0.30, 0.58, 0.32);
        vec3 aridOchre = vec3(0.74, 0.64, 0.42);
        vec3 col = mix(lushGreen, aridOchre, smoothstep(-0.1, 0.45, biome));

        // Mountain snow + polar ice caps
        float polar = smoothstep(0.74, 0.86, abs(p.y) + snoise(p * 6.0) * 0.05);
        float peaks = smoothstep(0.34, 0.44, fragLand);
        col = mix(col, vec3(0.95, 0.97, 1.0), max(polar, peaks * 0.7));

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });
}

/**
 * Earth Clouds: drifting cel-shaded white clouds.
 */
export function createEarthCloudsMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uDistortAmount: { value: 0.012 },
      uDistortSpeed: { value: 0.12 },
      uOutlineColor: { value: new THREE.Color('#2a537d') },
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
        float c = fbm3(p * 2.6 + vec3(uTime * 0.03, 0.0, -uTime * 0.02));
        if (c < 0.16) discard;

        gColor = vec4(0.98, 0.99, 1.0, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });
}

/**
 * Mars shader: rusty iron-oxide plains, dark basalt regions, subtle craters, and bright polar ice caps.
 */
export function createMarsMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uDistortAmount: { value: 0.0 },
      uDistortSpeed: { value: 0.0 },
      uOutlineColor: { value: new THREE.Color('#6e2414') },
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

      uniform vec3 uOutlineColor;

      ${GLSL_NOISE}

      void main() {
        vec3 p = normalize(vLocalPos);
        float terrain = fbm3(p * 2.6 + vec3(1.8));
        vec2 craters = craterField(p, 5.2);

        vec3 rust = vec3(0.83, 0.37, 0.22);
        vec3 ochreDust = vec3(0.91, 0.56, 0.36);
        vec3 darkBasalt = vec3(0.52, 0.21, 0.15);

        float t = clamp(terrain * 0.65 + 0.5, 0.0, 1.0);
        float cel = mix(t, quantize(t, 4.0), 0.6);

        vec3 col = mix(darkBasalt, rust, smoothstep(0.15, 0.52, cel));
        col = mix(col, ochreDust, smoothstep(0.55, 0.9, cel));
        col = mix(col, darkBasalt * 0.85, craters.x * 0.38);

        // White North & South polar ice caps
        float polar = smoothstep(0.84, 0.93, abs(p.y) + snoise(p * 7.0) * 0.03);
        col = mix(col, vec3(0.96, 0.94, 0.91), polar);

        float fresnel = pow(1.0 - max(dot(-vEye, normalize(vWorldNormal)), 0.0), 2.8);
        col = mix(col, vec3(0.96, 0.66, 0.52), fresnel * 0.32);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

/**
 * Jupiter shader: rich turbulent horizontal zones & belts + swirling Great Red Spot vortex!
 */
export function createJupiterMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uDistortAmount: { value: 0.0 },
      uDistortSpeed: { value: 0.0 },
      uOutlineColor: { value: new THREE.Color('#6b3822') },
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
        float lon = atan(p.z, p.x);
        float lat = p.y;

        // Turbulent zonal shear along longitude
        float shear = fbm3(vec3(p.x * 3.5 + uTime * 0.02, p.y * 8.0, p.z * 3.5));
        float fine = snoise(vec3(p.x * 9.0 - uTime * 0.03, p.y * 20.0, p.z * 9.0)) * 0.25;

        float bandCoord = lat * 16.5 + shear * 1.45 + fine * 0.5;
        float b1 = sin(bandCoord) * 0.5 + 0.5;
        float b2 = cos(lat * 31.0 + shear * 2.2) * 0.5 + 0.5;
        float pattern = clamp(mix(b1, b2, 0.35), 0.0, 1.0);
        float cel = mix(pattern, quantize(pattern, 5.0), 0.55);

        vec3 darkBelt = vec3(0.57, 0.31, 0.20);
        vec3 caramel = vec3(0.79, 0.53, 0.34);
        vec3 ochreZone = vec3(0.88, 0.75, 0.58);
        vec3 creamZone = vec3(0.95, 0.89, 0.80);

        vec3 col = mix(darkBelt, caramel, smoothstep(0.1, 0.38, cel));
        col = mix(col, ochreZone, smoothstep(0.38, 0.68, cel));
        col = mix(col, creamZone, smoothstep(0.68, 0.94, cel));

        // Great Red Spot positioned at ~22° south latitude, facing viewer on start
        float dLon = atan(sin(lon + 1.05), cos(lon + 1.05));
        float dLat = lat + 0.32;
        vec2 spotUV = vec2(dLon * 2.8, dLat * 5.8);
        float spotDist = length(spotUV);

        if (spotDist < 1.25) {
          float angle = atan(spotUV.y, spotUV.x) + (1.25 - spotDist) * 3.2;
          float vortex = sin(spotDist * 10.0 - angle * 1.0) * 0.5 + 0.5;
          float spotMask = smoothstep(1.0, 0.62, spotDist);
          vec3 grsOuter = vec3(0.84, 0.36, 0.24);
          vec3 grsCore = vec3(0.71, 0.22, 0.16);
          vec3 spotCol = mix(grsOuter, grsCore, smoothstep(0.2, 0.85, vortex));
          col = mix(col, spotCol, spotMask);
        }

        // Subtle polar darkening
        col *= 1.0 - smoothstep(0.72, 1.0, abs(lat)) * 0.24;

        float fresnel = pow(1.0 - max(dot(-vEye, normalize(vWorldNormal)), 0.0), 2.8);
        col = mix(col, vec3(0.96, 0.88, 0.78), fresnel * 0.25);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

/**
 * Saturn body shader: smooth pale butterscotch-gold horizontal bands.
 */
export function createSaturnMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uDistortAmount: { value: 0.0 },
      uDistortSpeed: { value: 0.0 },
      uOutlineColor: { value: new THREE.Color('#786138') },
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

      uniform vec3 uOutlineColor;

      ${GLSL_NOISE}

      void main() {
        vec3 p = normalize(vLocalPos);
        float lat = p.y;
        float turb = snoise(vec3(p.x * 2.5, lat * 12.0, p.z * 2.5)) * 0.22;
        float bands = sin(lat * 20.0 + turb) * 0.5 + 0.5;
        float subtle = sin(lat * 38.0 - turb) * 0.5 + 0.5;
        float cel = mix(mix(bands, subtle, 0.3), quantize(bands, 5.0), 0.5);

        vec3 mutedGold = vec3(0.78, 0.66, 0.44);
        vec3 paleWheat = vec3(0.92, 0.84, 0.64);
        vec3 ivory = vec3(0.96, 0.91, 0.77);

        vec3 col = mix(mutedGold, paleWheat, smoothstep(0.15, 0.6, cel));
        col = mix(col, ivory, smoothstep(0.6, 0.92, cel));
        // Darker polar hexagon hue
        col = mix(col, vec3(0.58, 0.56, 0.48), smoothstep(0.76, 0.96, abs(lat)) * 0.65);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

/**
 * Saturn Ring System with realistic C-ring, B-ring, Cassini Division gap, A-ring, and Encke gap!
 */
export function createSaturnRingMaterial({
  innerRadius = 1.32,
  outerRadius = 2.38,
  outlineColor = '#665336',
} = {}) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    uniforms: {
      uInner: { value: innerRadius },
      uOuter: { value: outerRadius },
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

      uniform float uInner;
      uniform float uOuter;
      uniform vec3 uOutlineColor;

      ${GLSL_NOISE}

      void main() {
        float r = length(vLocalPos.xy);
        float t = clamp((r - uInner) / (uOuter - uInner), 0.0, 1.0);

        // Cassini Division (~t in 0.60..0.67) and Encke Gap (~t in 0.88..0.90)
        if (t > 0.60 && t < 0.67) discard;
        if (t > 0.88 && t < 0.90) discard;

        // C-ring (innermost 0..0.18) has subtle radial gaps
        if (t < 0.18 && fract(t * 55.0) < 0.35) discard;

        float ringlets = sin(t * 110.0) * 0.5 + 0.5;
        vec3 cRing = vec3(0.62, 0.56, 0.48);
        vec3 bRing = vec3(0.94, 0.86, 0.70);
        vec3 aRing = vec3(0.83, 0.76, 0.63);

        vec3 col = mix(cRing, bRing, smoothstep(0.15, 0.24, t));
        col = mix(col, aRing, smoothstep(0.65, 0.70, t));
        col *= 0.88 + 0.16 * step(0.5, ringlets);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(gl_FrontFacing ? vWorldNormal : -vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

/**
 * Ice giant shader for Uranus (pale cyan-aqua) and Neptune (deep cobalt-azure with methane streaks).
 */
export function createIceGiantMaterial({
  colorDeep,
  colorMid,
  colorStreak,
  outlineColor,
  isNeptune = false,
}) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uDistortAmount: { value: 0.0 },
      uDistortSpeed: { value: 0.0 },
      uColorDeep: { value: new THREE.Color(colorDeep) },
      uColorMid: { value: new THREE.Color(colorMid) },
      uColorStreak: { value: new THREE.Color(colorStreak) },
      uOutlineColor: { value: new THREE.Color(outlineColor) },
      uIsNeptune: { value: isNeptune ? 1.0 : 0.0 },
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

      uniform vec3 uColorDeep;
      uniform vec3 uColorMid;
      uniform vec3 uColorStreak;
      uniform vec3 uOutlineColor;
      uniform float uIsNeptune;

      ${GLSL_NOISE}

      void main() {
        vec3 p = normalize(vLocalPos);
        float lat = p.y;
        float band = sin(lat * 10.0 + snoise(p * 3.0) * 0.4) * 0.5 + 0.5;
        vec3 col = mix(uColorDeep, uColorMid, mix(band, quantize(band, 4.0), 0.5));

        if (uIsNeptune > 0.5) {
          // Neptune high-altitude white-cyan methane cirrus streaks + dark storm
          float streakNoise = snoise(vec3(p.x * 2.5, p.y * 14.0, p.z * 2.5));
          float streaks = smoothstep(0.55, 0.72, streakNoise);
          col = mix(col, uColorStreak, streaks * 0.75);

          float lon = atan(p.z, p.x);
          vec2 spot = vec2((lon - 0.8) * 3.4, (lat + 0.25) * 6.0);
          float storm = smoothstep(1.0, 0.55, length(spot));
          col = mix(col, uColorDeep * 0.62, storm * 0.75);
        } else {
          // Uranus pale polar brightening
          col = mix(col, uColorStreak, smoothstep(0.55, 0.95, abs(lat)) * 0.45);
        }

        float fresnel = pow(1.0 - max(dot(-vEye, normalize(vWorldNormal)), 0.0), 2.3);
        col = mix(col, uColorStreak, fresnel * 0.4);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

/**
 * Pluto shader: icy nitrogen-tan plains, dark red-brown Cthulhu Macula tholin band,
 * craters, and the iconic pale heart-shaped Tombaugh Regio basin.
 */
export function createPlutoMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uDistortAmount: { value: 0.0 },
      uDistortSpeed: { value: 0.0 },
      uOutlineColor: { value: new THREE.Color('#4d322c') },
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

      uniform vec3 uOutlineColor;

      ${GLSL_NOISE}

      float sdHeart(vec2 p) {
        p.x = abs(p.x);
        if (p.y + p.x > 1.0) {
          vec2 d = p - vec2(0.25, 0.75);
          return sqrt(dot(d, d)) - 0.35355339;
        }
        vec2 d1 = p - vec2(0.0, 1.0);
        vec2 d2 = p - 0.5 * max(p.x + p.y, 0.0);
        return sqrt(min(dot(d1, d1), dot(d2, d2))) * sign(p.x - p.y);
      }

      void main() {
        vec3 p = normalize(vLocalPos);
        float terrain = fbm3(p * 3.0 + vec3(4.2, -1.5, 2.1));
        vec2 craters = craterField(p, 4.8);

        vec3 iceCream = vec3(0.90, 0.85, 0.77);
        vec3 dustyTan = vec3(0.73, 0.61, 0.52);
        vec3 tholinRed = vec3(0.44, 0.25, 0.21);

        float t = clamp(terrain * 0.6 + 0.5, 0.0, 1.0);
        float cel = mix(t, quantize(t, 4.0), 0.55);
        vec3 col = mix(dustyTan, iceCream, smoothstep(0.25, 0.85, cel));

        // Dark Cthulhu Macula equatorial tholin region
        float lon = atan(p.z, p.x);
        float cthulhu = smoothstep(0.32, -0.05, abs(p.y + 0.12)) *
          smoothstep(0.05, 0.55, snoise(vec3(lon * 1.1, p.y * 2.5, 3.0)));
        col = mix(col, tholinRed, cthulhu * 0.85);
        col = mix(col, tholinRed * 0.8, craters.x * 0.32);

        // Famous heart-shaped Tombaugh Regio nitrogen ice plain
        float dLon = atan(sin(lon - 1.95), cos(lon - 1.95));
        vec2 heartUV = vec2(dLon * 2.1, p.y * 2.1 + 0.45);
        float edgeNoise = snoise(p * 7.5) * 0.045;
        float heartMask = 1.0 - smoothstep(-0.06, 0.03, sdHeart(heartUV) + edgeNoise);
        col = mix(col, vec3(0.98, 0.96, 0.92), heartMask);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

/**
 * Simple thin tilted ring for Uranus.
 */
export function createThinRingMaterial({ color = '#9edce6', outlineColor = '#417682' } = {}) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOutlineColor: { value: new THREE.Color(outlineColor) },
    },
    vertexShader: /* glsl */ `
      out vec3 vWorldNormal;
      void main() {
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vWorldNormal;
      layout(location = 0) out vec4 gColor;
      layout(location = 1) out vec4 gNormal;
      layout(location = 2) out vec4 gOutline;
      uniform vec3 uColor;
      uniform vec3 uOutlineColor;
      ${GLSL_NOISE}
      void main() {
        gColor = vec4(uColor, 1.0);
        gNormal = vec4(normalEncode(gl_FrontFacing ? vWorldNormal : -vWorldNormal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

/**
 * Sketchy Animated Orbital Ribbon Shader (inspired by J_e / pM in SceneSolar).
 */
export function createOrbitRibbonMaterial({ width = 0.2, offset = 0 } = {}) {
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

        float endTaper = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
        float halfThick = (0.18 + uWidth * 0.55) * endTaper;
        float center = 0.5 + wobble1 * 0.35;

        float lower = center - halfThick + wobble2 * 0.25;
        float upper = center + halfThick - wobble1 * 0.2;

        if (vUv.y < lower || vUv.y > upper) discard;

        vec3 frontColor = vec3(0.80, 0.80, 0.79);
        vec3 backColor = vec3(0.58, 0.61, 0.72);
        vec3 col = gl_FrontFacing ? frontColor : backColor;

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
 * Instanced Main Asteroid Belt Material (rocky carbonaceous/silicate tones between Mars & Jupiter).
 */
export function createAsteroidInstancedMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uBaseColor: { value: new THREE.Color('#665d55') },
      uAccentColor: { value: new THREE.Color('#9c8e7e') },
      uOutlineColor: { value: new THREE.Color('#2a2421') },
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
        float orbitSpeed = 0.052 / (0.65 + aOrbitParams.w * 0.45);
        float theta = aOrbitParams.x + uTime * orbitSpeed;

        vec3 axis = normalize(aSpinParams.xyz);
        float spinAngle = uTime * aSpinParams.w + aOrbitParams.x * 5.0;
        vec3 localPos = rotateAxisAngle(position * aOrbitParams.w, axis, spinAngle);

        // Main Asteroid Belt between Mars (5.7) and Jupiter (9.4)
        float beltRadius = 7.45 + aOrbitParams.y;
        vec3 centerPos = vec3(
          cos(theta) * beltRadius,
          aOrbitParams.z + sin(theta * 2.0) * 0.25,
          sin(theta) * beltRadius * 0.96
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
        vec3 col = mix(uBaseColor, uAccentColor, vShadeSeed * 0.85);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vNormalLocal), 1.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}
