import * as THREE from 'three';
import { GLSL_NOISE } from './noise.js';

const FULLSCREEN_VERT = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Pass 2: Deferred Cel-Shading + Wobbly Hand-Drawn Colored Laplacian Outlines + Optional Cross-Hatching.
 * Reads the 3-attachment G-buffer (albedo, world normal + lit mask, per-object outline color) and depth.
 */
export function createDeferredCompositeMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tDiffuse: { value: null },
      tNormal: { value: null },
      tOutline: { value: null },
      tDepth: { value: null },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uDpr: { value: 1 },
      uTime: { value: 0 },
      uCameraNear: { value: 0.1 },
      uCameraFar: { value: 200.0 },
      uCameraPosition: { value: new THREE.Vector3() },
      uCameraProjectionInverse: { value: new THREE.Matrix4() },
      uCameraMatrixWorld: { value: new THREE.Matrix4() },
      uLightPos: { value: new THREE.Vector3(0, 0, 0) },
      uLightColor: { value: new THREE.Color('#ffd8b8') },
      uOutlinesEnabled: { value: 1.0 },
      uHatchEnabled: { value: 0.0 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      precision highp float;

      in vec2 vUv;
      out vec4 fragColor;

      uniform sampler2D tDiffuse;
      uniform sampler2D tNormal;
      uniform sampler2D tOutline;
      uniform sampler2D tDepth;

      uniform vec2 uResolution;
      uniform float uDpr;
      uniform float uTime;
      uniform float uCameraNear;
      uniform float uCameraFar;
      uniform vec3 uCameraPosition;
      uniform mat4 uCameraProjectionInverse;
      uniform mat4 uCameraMatrixWorld;
      uniform vec3 uLightPos;
      uniform vec3 uLightColor;
      uniform float uOutlinesEnabled;
      uniform float uHatchEnabled;

      ${GLSL_NOISE}

      float perspectiveDepthToViewZ(float depth, float near, float far) {
        return (near * far) / ((far - near) * depth - far);
      }

      float viewZToOrthographicDepth(float viewZ, float near, float far) {
        return (viewZ + near) / (near - far);
      }

      float readDepth(sampler2D depthTex, vec2 coord) {
        float fragCoordZ = texture(depthTex, coord).x;
        float viewZ = perspectiveDepthToViewZ(fragCoordZ, uCameraNear, uCameraFar);
        return viewZToOrthographicDepth(viewZ, uCameraNear, uCameraFar);
      }

      vec3 readWorldPos(sampler2D depthTex, vec2 uv) {
        float z = texture(depthTex, uv).x * 2.0 - 1.0;
        vec4 clipPos = vec4(uv * 2.0 - 1.0, z, 1.0);
        vec4 viewPos = uCameraProjectionInverse * clipPos;
        viewPos /= viewPos.w;
        return (uCameraMatrixWorld * viewPos).xyz;
      }

      float luma(vec3 c) {
        return dot(c, vec3(0.299, 0.587, 0.114));
      }

      void main() {
        vec4 diffuseSample = texture(tDiffuse, vUv);
        vec4 normalSample = texture(tNormal, vUv);
        vec3 baseColor = diffuseSample.rgb;
        vec3 normal = normalDecode(normalSample.xyz);
        float receivesLight = normalSample.w;

        vec3 color = baseColor;

        // 1. Deferred Quantized Cel-Lighting from the Sun
        if (receivesLight > 0.5) {
          vec3 worldPos = readWorldPos(tDepth, vUv);
          vec3 toLight = uLightPos - worldPos;
          float lightDist = length(toLight);
          vec3 lightDir = toLight / max(lightDist, 0.0001);

          // Half-Lambert wrap for rich graphic-novel terminator
          float ndotl = dot(normal, lightDir) * 0.5 + 0.5;
          float atten = 1.0 / max(pow(lightDist * 0.075, 0.35), 0.9);
          float bandVal = quantize(clamp(ndotl * atten, 0.0, 0.999), 3.0);

          vec3 ambientTint = vec3(0.60, 0.63, 0.74);
          vec3 sunLit = uLightColor * (0.55 + bandVal * 0.72);
          color = baseColor * mix(ambientTint, sunLit, clamp(bandVal * 1.15, 0.0, 1.0));
        }

        // 2. Wobbly Hand-Drawn Colored Laplacian Outlines (depth + normal edges)
        if (uOutlinesEnabled > 0.5) {
          vec2 texel = clamp(uDpr, 1.0, 2.0) / uResolution;
          float steppedTime = floor(uTime * 5.0) / 5.0;

          vec2 displacement = vec2(
            hash21(floor(gl_FragCoord.xy * 0.5)) * sin(gl_FragCoord.y * 0.055 + steppedTime * 4.5),
            hash21(floor(gl_FragCoord.xy * 0.5) + 19.7) * cos(gl_FragCoord.x * 0.055 + steppedTime * 4.5)
          ) * (0.95 / uResolution);

          vec2 kernelUV = clamp(vUv + displacement, vec2(0.001), vec2(0.999));

          float centerDepth = readDepth(tDepth, kernelUV);
          vec3 centerNormal = normalDecode(texture(tNormal, kernelUV).xyz);
          float closestDepth = centerDepth;
          vec4 outlineColor = texture(tOutline, kernelUV);

          vec3 lapNormal = vec3(0.0);
          float lapDepth = 0.0;
          float count = 0.0;

          for (int y = -1; y <= 1; y++) {
            for (int x = -1; x <= 1; x++) {
              vec2 sampleUV = clamp(kernelUV + texel * vec2(float(x), float(y)), vec2(0.0), vec2(1.0));
              vec3 sNorm = normalDecode(texture(tNormal, sampleUV).xyz);
              float sDepth = readDepth(tDepth, sampleUV);

              lapNormal -= sNorm;
              lapDepth -= sDepth;
              count += 1.0;

              if (sDepth < closestDepth) {
                closestDepth = sDepth;
                outlineColor = texture(tOutline, sampleUV);
              }
            }
          }

          lapNormal += centerNormal * count;
          lapDepth += centerDepth * count;

          float invWeight = 1.0 / (count - 1.0);
          lapNormal *= invWeight;
          lapDepth *= invWeight;

          float normalMag = max(max(abs(lapNormal.r), abs(lapNormal.g)), abs(lapNormal.b));
          float edgeNormal = step(0.14, normalMag);
          float edgeDepth = step(0.011, abs(lapDepth));
          float outline = max(edgeNormal, edgeDepth) * outlineColor.a;

          color = mix(color, outlineColor.rgb, outline);
        }

        // 3. Optional Monolith Cross-Hatching Ink Mode (DeferredMenuFilter)
        if (uHatchEnabled > 0.5) {
          float sceneDepth = readDepth(tDepth, vUv);
          float gray = luma(color);
          vec3 hatchTint = vec3(gray) * vec3(0.95, 0.91, 0.84);

          if (sceneDepth < 0.99) {
            float diag1 = mod(gl_FragCoord.x - gl_FragCoord.y, 11.0);
            float diag2 = mod(gl_FragCoord.x + gl_FragCoord.y, 11.0);
            if (gray <= 0.56 && diag1 <= 1.25) {
              hatchTint = vec3(0.12, 0.13, 0.22);
            }
            if (gray <= 0.78 && diag2 <= 1.1) {
              hatchTint = mix(hatchTint, vec3(0.16, 0.18, 0.28), 0.75);
            }
          }
          color = mix(color, hatchTint, 0.92);
        }

        fragColor = vec4(color, 1.0);
      }
    `,
  });
}

/**
 * Pass 4: Spectral Barrel Chromatic Aberration + HSV Saturation Pop + Subtle Paper Grain.
 */
export function createFinalPostMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: null },
      uTime: { value: 0 },
      uChromaticDistortion: { value: 0.022 },
      uSaturationBoost: { value: 0.08 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      precision highp float;

      in vec2 vUv;
      out vec4 fragColor;

      uniform sampler2D tScene;
      uniform float uTime;
      uniform float uChromaticDistortion;
      uniform float uSaturationBoost;

      ${GLSL_NOISE}

      vec2 barrelDistortion(vec2 coord, float amt) {
        vec2 cc = coord - 0.5;
        float dist = dot(cc, cc);
        return clamp(coord + cc * dist * amt, vec2(0.001), vec2(0.999));
      }

      float linterp(float t) {
        return clamp(1.0 - abs(2.0 * t - 1.0), 0.0, 1.0);
      }

      float remap(float t, float a, float b) {
        return clamp((t - a) / (b - a), 0.0, 1.0);
      }

      vec4 spectrumOffset(float t) {
        float lo = step(t, 0.5);
        float hi = 1.0 - lo;
        float w = linterp(remap(t, 1.0 / 6.0, 5.0 / 6.0));
        vec4 ret = vec4(lo, 1.0, hi, 1.0) * vec4(1.0 - w, w, 1.0 - w, 1.0);
        return pow(ret, vec4(1.0 / 2.2));
      }

      vec3 rgb2hsv(vec3 c) {
        vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
        vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
        vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
        float d = q.x - min(q.w, q.y);
        float e = 1.0e-10;
        return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
      }

      vec3 hsv2rgb(vec3 c) {
        vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
        vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
        return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
      }

      void main() {
        vec4 base = texture(tScene, vUv);

        const int ITERATIONS = 5;
        vec4 sumCol = vec4(0.0);
        vec4 sumW = vec4(0.0);
        for (int i = 0; i < ITERATIONS; i++) {
          float t = float(i) / float(ITERATIONS);
          vec4 w = spectrumOffset(t);
          sumW += w;
          sumCol += w * texture(tScene, barrelDistortion(vUv, uChromaticDistortion * t));
        }
        vec3 chrom = (sumCol / sumW).rgb;
        vec3 color = mix(base.rgb, chrom, 0.65);

        // HSV saturation pop matching DeferredColorCorrect
        vec3 hsv = rgb2hsv(color);
        hsv.y = clamp(hsv.y + uSaturationBoost, 0.0, 1.0);
        color = hsv2rgb(hsv);

        // Subtle animated paper/film grain
        float grain = (hash21(gl_FragCoord.xy + fract(uTime) * 137.0) - 0.5) * (3.5 / 255.0);
        color += grain;

        // Gentle retro edge vignette
        float dist = length(vUv - 0.5);
        color *= smoothstep(0.95, 0.35, dist) * 0.14 + 0.86;

        // Encode linear working color to sRGB for display
        vec3 clamped = clamp(color, 0.0, 1.0);
        vec3 lo = clamped * 12.92;
        vec3 hi = 1.055 * pow(clamped, vec3(1.0 / 2.4)) - 0.055;
        vec3 srgb = mix(lo, hi, step(vec3(0.0031308), clamped));

        fragColor = vec4(srgb, 1.0);
      }
    `,
  });
}
