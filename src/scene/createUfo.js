import * as THREE from 'three';
import { GLSL_NOISE } from '../shaders/noise.js';

function createSimpleCelMaterial({ color, outlineColor, lit = true, pulseSpeed = 0 }) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uOutlineColor: { value: new THREE.Color(outlineColor) },
      uLit: { value: lit ? 1.0 : 0.0 },
      uPulseSpeed: { value: pulseSpeed },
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

      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uOutlineColor;
      uniform float uLit;
      uniform float uPulseSpeed;

      ${GLSL_NOISE}

      void main() {
        vec3 col = uColor;
        if (uPulseSpeed > 0.01) {
          float pulse = 0.65 + 0.55 * sin(uTime * uPulseSpeed);
          col *= pulse;
        }
        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), uLit);
        gOutline = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

function createQuestionBubbleMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    uniforms: {
      uBgColor: { value: new THREE.Color('#fff6df') },
      uBorderColor: { value: new THREE.Color('#121524') },
      uMarkColor: { value: new THREE.Color('#ff002f') },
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

      uniform vec3 uBgColor;
      uniform vec3 uBorderColor;
      uniform vec3 uMarkColor;

      ${GLSL_NOISE}

      float sdRoundBox(vec2 p, vec2 b, float r) {
        vec2 q = abs(p) - b + r;
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
      }

      float sdSegment(vec2 p, vec2 a, vec2 b) {
        vec2 pa = p - a;
        vec2 ba = b - a;
        float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
        return length(pa - ba * h);
      }

      float sdTriangle(vec2 p, vec2 p0, vec2 p1, vec2 p2) {
        vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2;
        vec2 v0 = p - p0, v1 = p - p1, v2 = p - p2;
        vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
        vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
        vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
        float s = sign(e0.x * e2.y - e0.y * e2.x);
        vec2 d = min(
          min(vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)),
              vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))),
              vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x))
        );
        return -sqrt(d.x) * sign(d.y);
      }

      float sdQuestionMark(vec2 p) {
        // Upper hook arc centered at (0, 0.21)
        vec2 c = vec2(0.0, 0.21);
        float R = 0.20;
        vec2 q = p - c;
        float ang = atan(q.y, q.x);
        float dArc;
        if (ang >= -1.57 && ang <= 2.75) {
          dArc = abs(length(q) - R);
        } else {
          vec2 tipL = vec2(cos(2.75), sin(2.75)) * R;
          vec2 tipB = vec2(cos(-1.57), sin(-1.57)) * R;
          dArc = min(length(q - tipL), length(q - tipB));
        }

        // Short vertical stem + round dot
        float dStem = sdSegment(p, vec2(0.0, 0.01), vec2(0.0, -0.14));
        float dDot = length(p - vec2(0.0, -0.32));

        float dStroke = min(dArc, dStem) - 0.068;
        return min(dStroke, dDot - 0.072);
      }

      void main() {
        // Aspect-matched coordinates (0.72 x 0.84 card)
        vec2 p = (vUv - 0.5) * vec2(1.15, 1.35);

        float box = sdRoundBox(p - vec2(0.0, 0.08), vec2(0.42, 0.44), 0.16);
        float tail = sdTriangle(p, vec2(-0.11, -0.34), vec2(0.11, -0.34), vec2(0.0, -0.60));
        float bubble = min(box, tail);

        if (bubble > 0.01) discard;

        // Crisp inner ink border + cream fill + vivid ? mark
        vec3 col = uBgColor;
        float borderMask = smoothstep(-0.065, -0.035, bubble);
        col = mix(col, uBorderColor, borderMask);

        float qd = sdQuestionMark(p - vec2(0.0, 0.08));
        float markMask = 1.0 - smoothstep(-0.015, 0.015, qd);
        col = mix(col, uMarkColor, markMask);

        gColor = vec4(col, 1.0);
        gNormal = vec4(normalEncode(vWorldNormal), 0.0);
        gOutline = vec4(uBorderColor, 1.0);
      }
    `,
  });
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Creates a retro-futuristic disk UFO that occasionally flies into the solar system,
 * stops to inspect a planet, pops a "?" speech bubble above its dome, and zips away.
 */
export function createUfo({ opaqueScene, focusTargets }) {
  const root = new THREE.Group();
  root.name = 'SurpriseUfo';
  root.visible = false;
  opaqueScene.add(root);

  const saucer = new THREE.Group();
  saucer.scale.setScalar(1.25);
  root.add(saucer);

  // Flattened saucer hull
  const hullMat = createSimpleCelMaterial({
    color: '#d4e0e6',
    outlineColor: '#253342',
    lit: true,
  });
  const hullMesh = new THREE.Mesh(new THREE.SphereGeometry(0.38, 28, 16), hullMat);
  hullMesh.scale.set(1.0, 0.24, 1.0);
  saucer.add(hullMesh);

  // Outer rim ring
  const rimMat = createSimpleCelMaterial({
    color: '#889dab',
    outlineColor: '#253342',
    lit: true,
  });
  const rimMesh = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.036, 10, 28), rimMat);
  rimMesh.rotation.x = Math.PI * 0.5;
  saucer.add(rimMesh);

  // Cyan glass dome
  const domeMat = createSimpleCelMaterial({
    color: '#86eef5',
    outlineColor: '#1f4f5e',
    lit: true,
  });
  const domeMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55),
    domeMat
  );
  domeMesh.position.y = 0.05;
  saucer.add(domeMesh);

  // Bottom emitter nub
  const bottomMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.11, 0.06, 16),
    rimMat
  );
  bottomMesh.position.y = -0.075;
  saucer.add(bottomMesh);

  // Rim running lights
  const lightGeo = new THREE.SphereGeometry(0.026, 8, 8);
  const lightMats = [];
  const lightCount = 8;
  for (let i = 0; i < lightCount; i++) {
    const mat = createSimpleCelMaterial({
      color: i % 2 === 0 ? '#ff334b' : '#ffd573',
      outlineColor: '#3b1522',
      lit: false,
      pulseSpeed: 6.0,
    });
    lightMats.push(mat);
    const bulb = new THREE.Mesh(lightGeo, mat);
    const ang = (i / lightCount) * Math.PI * 2;
    bulb.position.set(Math.cos(ang) * 0.31, 0.015, Math.sin(ang) * 0.31);
    saucer.add(bulb);
  }

  // "?" speech bubble above the UFO
  const bubbleMat = createQuestionBubbleMaterial();
  const bubbleMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.14, 1.32), bubbleMat);
  bubbleMesh.position.set(0, 0.96, 0);
  bubbleMesh.scale.setScalar(0.001);
  bubbleMesh.visible = false;
  root.add(bubbleMesh);

  const inspectKeys = ['earth', 'jupiter', 'saturn', 'mars', 'pluto'];
  const targetPos = new THREE.Vector3();
  const hoverPos = new THREE.Vector3();
  const entryPos = new THREE.Vector3();
  const exitPos = new THREE.Vector3();

  // Cycle timing: 24s total; arrives ~0.5s after load, hovers & pops "?" for ~4s, then leaves
  const CYCLE_SECONDS = 24.0;
  const PHASE_OFFSET = 10.5;

  return {
    root,
    update(elapsed, camera) {
      const shifted = elapsed + PHASE_OFFSET;
      const visitIndex = Math.floor(shifted / CYCLE_SECONDS);
      const t = shifted % CYCLE_SECONDS;

      // Active window: t in [11.0, 20.5] (9.5s cameo every 22s)
      if (t < 11.0 || t > 20.5) {
        root.visible = false;
        return;
      }
      root.visible = true;

      // Choose a planet to stop by on this visit
      const key = inspectKeys[visitIndex % inspectKeys.length];
      const targetInfo = focusTargets[key];
      if (targetInfo) {
        targetInfo.anchor.getWorldPosition(targetPos);
        // Convert world target to solarSystemGroup local coordinates
        opaqueScene.worldToLocal(targetPos);
        hoverPos.copy(targetPos).add(new THREE.Vector3(0.45, targetInfo.radius + 1.25, 0.65));
      } else {
        hoverPos.set(3.2, 1.4, 2.5);
      }

      const side = visitIndex % 2 === 0 ? 1 : -1;
      entryPos.set(side * 24.0, 9.5, -8.0);
      exitPos.set(-side * 26.0, 12.0, 10.0);

      let bankZ = 0;
      if (t < 13.4) {
        // Approach and brake into hover
        const u = easeInOutCubic((t - 11.0) / 2.4);
        root.position.lerpVectors(entryPos, hoverPos, u);
        root.position.y += Math.sin(u * Math.PI) * 1.4;
        bankZ = (1.0 - u) * side * 0.35;
      } else if (t < 18.0) {
        // Curious stop & hover bobbing
        const hoverTime = t - 13.4;
        root.position.copy(hoverPos);
        root.position.y += Math.sin(hoverTime * 3.2) * 0.08;
        bankZ = Math.sin(hoverTime * 2.1) * 0.07;
      } else {
        // Zip back out
        const u = easeInOutCubic((t - 18.0) / 2.5);
        root.position.lerpVectors(hoverPos, exitPos, u);
        root.position.y += Math.sin(u * Math.PI) * 1.8;
        bankZ = -u * side * 0.42;
      }

      saucer.rotation.y = elapsed * 2.4;
      saucer.rotation.z = bankZ;
      saucer.rotation.x = Math.sin(elapsed * 1.8) * 0.08;

      for (let i = 0; i < lightMats.length; i++) {
        lightMats[i].uniforms.uTime.value = elapsed + i * 0.45;
      }

      // Pop "?" speech bubble during hover (t in [13.7, 17.6])
      if (t >= 13.7 && t <= 17.6) {
        bubbleMesh.visible = true;
        let popScale = 1.0;
        if (t < 14.2) {
          popScale = Math.max(0.001, easeOutBack((t - 13.7) / 0.5));
        } else if (t > 17.2) {
          popScale = Math.max(0.001, 1.0 - (t - 17.2) / 0.4);
        }
        bubbleMesh.scale.setScalar(popScale);
        bubbleMesh.position.y = 0.96 + Math.sin((t - 13.7) * 4.5) * 0.04;

        // Billboard bubble to camera, compensating for parent solarSystemGroup tilt
        bubbleMesh.quaternion.copy(opaqueScene.quaternion).invert().multiply(camera.quaternion);
        bubbleMesh.rotateZ(Math.sin((t - 13.7) * 3.2) * 0.07);
      } else {
        bubbleMesh.visible = false;
      }
    },
  };
}
