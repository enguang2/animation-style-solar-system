import * as THREE from 'three';
import { GLSL_NOISE } from '../shaders/noise.js';

/**
 * Creates the Moebius silver-slate atmospheric dome, 4,096 twinkling ink-blue stars,
 * and a stylized looping diagonal comet streak (Q_e).
 */
export function createBackdrop({ opaqueScene, overlayScene, depthTexture }) {
  // 1. Silver-slate organic atmospheric sky dome (opaque G-buffer, depthWrite false)
  const skyGeo = new THREE.SphereGeometry(135, 40, 32);
  const skyMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uColorTop: { value: new THREE.Color('#bcbfc2') },
      uColorBottom: { value: new THREE.Color('#979ea6') },
    },
    vertexShader: /* glsl */ `
      out vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vLocalPos;

      layout(location = 0) out vec4 gColor;
      layout(location = 1) out vec4 gNormal;
      layout(location = 2) out vec4 gOutline;

      uniform float uTime;
      uniform vec3 uColorTop;
      uniform vec3 uColorBottom;

      ${GLSL_NOISE}

      void main() {
        vec3 p = normalize(vLocalPos);
        float grad = p.y * 0.5 + 0.5;
        float swirl = fbm3(p * 2.1 + vec3(uTime * 0.015, -uTime * 0.01, 0.0));
        float cloudDepth = fbm3(p * 4.5 - vec3(swirl * 0.5));

        vec3 col = mix(uColorBottom, uColorTop, smoothstep(0.1, 0.9, grad));
        col += vec3(swirl * cloudDepth * 0.07);
        col += (hash21(gl_FragCoord.xy) - 0.5) * (2.0 / 255.0);

        gColor = vec4(col, 1.0);
        gNormal = vec4(0.5, 0.5, 0.0, 0.0);
        gOutline = vec4(col, 0.0); // alpha = 0 so sky never paints its own outline
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.renderOrder = -100;
  skyMesh.name = 'MoebiusSkyDome';
  opaqueScene.add(skyMesh);

  // 2. Ink-Blue & Cream Starfield (Overlay, occluded by foreground planets/sun)
  const starCount = 3200;
  const starGeo = new THREE.BufferGeometry();
  const starPos = new Float32Array(starCount * 3);
  const starAttr = new Float32Array(starCount * 3); // x: size, y: phase, z: tintMix

  for (let i = 0; i < starCount; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = u * 2.0 * Math.PI;
    const phi = Math.acos(2.0 * v - 1.0);
    const r = 90 + Math.random() * 30;

    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    starPos[i * 3 + 2] = r * Math.cos(phi);

    starAttr[i * 3] = 1.6 + Math.pow(Math.random(), 2.2) * 3.8;
    starAttr[i * 3 + 1] = Math.random() * Math.PI * 2;
    starAttr[i * 3 + 2] = Math.random() > 0.86 ? 1.0 : 0.0;
  }

  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aStarAttr', new THREE.BufferAttribute(starAttr, 3));

  const starMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uDpr: { value: 1 },
      uInkBlue: { value: new THREE.Color('#1405bf') },
      uCream: { value: new THREE.Color('#fff6df') },
      tDepth: { value: depthTexture },
      uResolution: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aStarAttr;
      uniform float uTime;
      uniform float uDpr;

      out float vTwinkle;
      out float vTintMix;
      out float vClipZ;

      void main() {
        vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = clipPos;
        vTwinkle = 0.45 + 0.55 * sin(uTime * 1.4 + aStarAttr.y);
        vTintMix = aStarAttr.z;
        vClipZ = clipPos.z / clipPos.w;
        gl_PointSize = aStarAttr.x * (0.7 + 0.3 * vTwinkle) * uDpr;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in float vTwinkle;
      in float vTintMix;
      in float vClipZ;
      out vec4 fragColor;

      uniform vec3 uInkBlue;
      uniform vec3 uCream;
      uniform sampler2D tDepth;
      uniform vec2 uResolution;

      void main() {
        vec2 screenUV = gl_FragCoord.xy / uResolution;
        float sceneDepth = texture(tDepth, screenUV).x;
        float fragDepth = vClipZ * 0.5 + 0.5;
        if (fragDepth > sceneDepth) discard;

        if (length(gl_PointCoord - 0.5) > 0.5) discard;
        vec3 col = mix(uInkBlue, uCream, vTintMix);
        fragColor = vec4(col, vTwinkle * (vTintMix > 0.5 ? 0.85 : 0.72));
      }
    `,
  });

  const stars = new THREE.Points(starGeo, starMat);
  stars.name = 'InkStarfield';
  overlayScene.add(stars);

  // 3. Looping Diagonal Cel-Shaded Comet / Flare Streak (Q_e in SceneSolar)
  const cometGeo = new THREE.PlaneGeometry(3.8, 0.42);
  const cometMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor1: { value: new THREE.Color('#e89cf7') },
      uColor2: { value: new THREE.Color('#86b6ff') },
      uColor3: { value: new THREE.Color('#ffb286') },
      uOutlineColor: { value: new THREE.Color('#485b8a') },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec2 vUv;

      layout(location = 0) out vec4 gColor;
      layout(location = 1) out vec4 gNormal;
      layout(location = 2) out vec4 gOutline;

      uniform float uTime;
      uniform vec3 uColor1;
      uniform vec3 uColor2;
      uniform vec3 uColor3;
      uniform vec3 uOutlineColor;

      ${GLSL_NOISE}

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        // Tapered teardrop streak pointing right (+X)
        float tailMask = smoothstep(-1.0, 0.8, p.x);
        float halfH = mix(0.05, 0.9, pow(clamp(vUv.x, 0.0, 1.0), 1.4));
        float wave = snoise(vec3(vUv.x * 5.0 - uTime * 2.4, vUv.y * 3.0, uTime * 0.4)) * 0.28;
        float body = 1.0 - smoothstep(halfH * 0.45, halfH, abs(p.y + wave * (1.0 - vUv.x)));
        float head = 1.0 - length(vec2((vUv.x - 0.88) * 3.8, p.y * 1.1));
        float flame = max(body * tailMask, head);

        if (flame < 0.25) discard;

        float shade = quantize(clamp(flame, 0.0, 0.999), 4.0);
        vec3 col = mix(uColor1, uColor2, shade);
        col = mix(col, uColor3, smoothstep(0.6, 0.95, vUv.x));

        gColor = vec4(col, 1.0);
        gNormal = vec4(0.5, 0.5, 1.0, 0.0);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });

  const cometMesh = new THREE.Mesh(cometGeo, cometMat);
  cometMesh.rotation.z = THREE.MathUtils.degToRad(-38);
  cometMesh.name = 'CelComet';
  opaqueScene.add(cometMesh);

  return {
    update(elapsed, resolution, dpr) {
      skyMat.uniforms.uTime.value = elapsed;
      starMat.uniforms.uTime.value = elapsed;
      starMat.uniforms.uDpr.value = dpr;
      starMat.uniforms.uResolution.value.copy(resolution);

      // Comet loops smoothly across the background
      const cycle = (elapsed * 0.06 + 0.32) % 1.0;
      const cx = THREE.MathUtils.lerp(-14, 18, cycle);
      const cy = THREE.MathUtils.lerp(11, -10, cycle);
      cometMesh.position.set(cx, cy, -14);
      cometMat.uniforms.uTime.value = elapsed;
    },
  };
}
