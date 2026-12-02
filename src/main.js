import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  createDeferredCompositeMaterial,
  createFinalPostMaterial,
} from './shaders/deferredComposite.js';
import { createSun } from './scene/createSun.js';
import { createPlanets } from './scene/createPlanets.js';
import { createAsteroids } from './scene/createAsteroids.js';
import { createBackdrop } from './scene/createBackdrop.js';
import { createUfo } from './scene/createUfo.js';
import { createAmbientBgm } from './audio/createAmbientBgm.js';

/**
 * Probes WebGL2 support on a detached canvas so #scene-canvas context creation
 * keeps Three.js's exact attribute configuration.
 */
function hasWebGL2Support() {
  if (typeof window.WebGL2RenderingContext === 'undefined') {
    return false;
  }
  const probe = document.createElement('canvas');
  return Boolean(probe.getContext('webgl2'));
}

function showWebGL2Error() {
  const banner = document.getElementById('webgl2-error');
  if (banner) {
    banner.hidden = false;
  }
  document.querySelectorAll('.hud-actions, .legend-card, .focus-bar').forEach((el) => {
    el.hidden = true;
  });
}

function init() {
  const canvas = document.getElementById('scene-canvas');
  if (!hasWebGL2Support()) {
    showWebGL2Error();
    return;
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    console.error('WebGL2 initialization failed:', err);
    showWebGL2Error();
    return;
  }

  if (!renderer.capabilities?.isWebGL2) {
    renderer.dispose();
    showWebGL2Error();
    return;
  }

  renderer.autoClear = false;

  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let width = window.innerWidth;
  let height = window.innerHeight;

  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  const resolution = new THREE.Vector2();
  renderer.getDrawingBufferSize(resolution);

  // Camera & OrbitControls
  const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 240);
  const OVERVIEW_POS = new THREE.Vector3(0, 14.2, 46.5);
  const OVERVIEW_TARGET = new THREE.Vector3(0, 0, 0);
  camera.position.copy(OVERVIEW_POS);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 0.5;
  controls.maxDistance = 86;
  controls.target.copy(OVERVIEW_TARGET);

  // G-Buffer (MRT: albedo, world normal + lit flag, per-object outline color + depth texture)
  const depthTexture = new THREE.DepthTexture(resolution.x, resolution.y);
  const gBuffer = new THREE.WebGLRenderTarget(resolution.x, resolution.y, {
    count: 3,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
    depthTexture,
  });

  // Intermediate post target (lit + outlined scene + transparent depth-occluded overlays)
  const postTarget = new THREE.WebGLRenderTarget(resolution.x, resolution.y, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    type: THREE.UnsignedByteType,
    depthBuffer: false,
  });

  // Scenes
  const opaqueScene = new THREE.Scene();
  const overlayScene = new THREE.Scene();

  const solarSystemGroup = new THREE.Group();
  const overlaySystemGroup = new THREE.Group();
  opaqueScene.add(solarSystemGroup);
  overlayScene.add(overlaySystemGroup);

  // Scene assembly
  const backdrop = createBackdrop({ opaqueScene, overlayScene, depthTexture });
  const sun = createSun({ depthTexture });
  solarSystemGroup.add(sun.sunMesh);
  overlayScene.add(sun.coronaMesh);
  overlaySystemGroup.add(sun.particles);

  const planets = createPlanets({
    opaqueScene: solarSystemGroup,
    overlayScene,
    depthTexture,
  });

  const asteroids = createAsteroids(solarSystemGroup);
  const ufo = createUfo({
    opaqueScene: solarSystemGroup,
    focusTargets: planets.focusTargets,
  });

  // Full-screen post-processing scenes
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.PlaneGeometry(2, 2);

  const compositeMat = createDeferredCompositeMaterial();
  compositeMat.uniforms.tDiffuse.value = gBuffer.textures[0];
  compositeMat.uniforms.tNormal.value = gBuffer.textures[1];
  compositeMat.uniforms.tOutline.value = gBuffer.textures[2];
  compositeMat.uniforms.tDepth.value = gBuffer.depthTexture;
  compositeMat.uniforms.uResolution.value.copy(resolution);
  compositeMat.uniforms.uDpr.value = dpr;
  compositeMat.uniforms.uCameraNear.value = camera.near;
  compositeMat.uniforms.uCameraFar.value = camera.far;

  const compositeScene = new THREE.Scene();
  compositeScene.add(new THREE.Mesh(quadGeo, compositeMat));

  const finalMat = createFinalPostMaterial();
  finalMat.uniforms.tScene.value = postTarget.texture;
  const finalScene = new THREE.Scene();
  finalScene.add(new THREE.Mesh(quadGeo, finalMat));

  // Pointer parallax (subtle Monolith-style reactive tilt)
  const pointer = new THREE.Vector2(0, 0);
  const smoothedPointer = new THREE.Vector2(0, 0);
  window.addEventListener('pointermove', (e) => {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  });

  // Simulation & UI state
  const urlParams = new URLSearchParams(window.location.search);
  const initialTime = parseFloat(urlParams.get('t'));
  const initialFocus = urlParams.get('focus');

  let isPaused = false;
  let speedMultiplier = 1.0;
  let simTime = Number.isFinite(initialTime) ? initialTime : 0;
  let activeFocus = initialFocus && (initialFocus === 'sun' || planets.focusTargets[initialFocus])
    ? initialFocus
    : 'overview';
  let userDraggedCamera = false;
  const focusWorldPos = new THREE.Vector3();
  const desiredCamPos = new THREE.Vector3();

  controls.addEventListener('start', () => {
    userDraggedCamera = true;
  });

  const btnPlay = document.getElementById('btn-play');
  const btnOutlines = document.getElementById('btn-outlines');
  const btnHatch = document.getElementById('btn-hatch');
  const btnBgm = document.getElementById('btn-bgm');
  const speedSlider = document.getElementById('speed-slider');
  const speedValue = document.getElementById('speed-value');
  const focusButtons = Array.from(document.querySelectorAll('.focus-btn'));

  const bgm = createAmbientBgm({ volume: 0.5 });

  function syncBgmButton(playing) {
    btnBgm.classList.toggle('active', playing);
    btnBgm.setAttribute('aria-pressed', String(playing));
  }

  function clearBgmAutoStart() {
    window.removeEventListener('pointerup', handleFirstInteraction);
    window.removeEventListener('keydown', handleFirstInteraction);
  }

  async function handleFirstInteraction(e) {
    if (e.target instanceof Element && e.target.closest('#btn-bgm')) {
      return;
    }
    clearBgmAutoStart();
    if (!bgm.isPlaying()) {
      const started = await bgm.start();
      syncBgmButton(started);
    }
  }

  window.addEventListener('pointerup', handleFirstInteraction);
  window.addEventListener('keydown', handleFirstInteraction);
  window.addEventListener('pagehide', () => bgm.stop());

  btnPlay.addEventListener('click', () => {
    isPaused = !isPaused;
    btnPlay.textContent = isPaused ? 'Play' : 'Pause';
    btnPlay.classList.toggle('active', !isPaused);
  });

  btnOutlines.addEventListener('click', () => {
    const enabled = compositeMat.uniforms.uOutlinesEnabled.value <= 0.5;
    compositeMat.uniforms.uOutlinesEnabled.value = enabled ? 1.0 : 0.0;
    btnOutlines.classList.toggle('active', enabled);
    btnOutlines.setAttribute('aria-pressed', String(enabled));
  });

  btnHatch.addEventListener('click', () => {
    const enabled = compositeMat.uniforms.uHatchEnabled.value <= 0.5;
    compositeMat.uniforms.uHatchEnabled.value = enabled ? 1.0 : 0.0;
    btnHatch.classList.toggle('active', enabled);
    btnHatch.setAttribute('aria-pressed', String(enabled));
  });

  btnBgm.addEventListener('click', async () => {
    clearBgmAutoStart();
    const playing = await bgm.toggle();
    syncBgmButton(playing);
  });

  speedSlider.addEventListener('input', (e) => {
    speedMultiplier = parseFloat(e.target.value);
    speedValue.textContent = `${speedMultiplier.toFixed(1)}x`;
  });

  function syncFocusButtons(targetKey) {
    focusButtons.forEach((btn) => {
      const isSelected = btn.dataset.target === targetKey;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });
  }

  syncFocusButtons(activeFocus);
  focusButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFocus = btn.dataset.target;
      userDraggedCamera = false;
      syncFocusButtons(activeFocus);
    });
  });

  // Snap camera cleanly if ?focus= or ?t= was passed on load
  if (simTime !== 0 || activeFocus !== 'overview') {
    planets.update(simTime, simTime, camera, resolution);
    solarSystemGroup.updateMatrixWorld(true);
    if (activeFocus === 'sun') {
      camera.position.set(0, 1.8, 7.6);
      controls.target.set(0, 0, 0);
    } else if (planets.focusTargets[activeFocus]) {
      const { anchor, radius } = planets.focusTargets[activeFocus];
      anchor.getWorldPosition(focusWorldPos);
      const dist = activeFocus === 'saturn' ? radius * 6.8 : Math.max(radius * 5.2, 0.72);
      const sunSideDir = focusWorldPos.clone().negate().normalize();
      sunSideDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.72);
      camera.position
        .copy(focusWorldPos)
        .addScaledVector(sunSideDir, dist)
        .add(new THREE.Vector3(0, dist * 0.34, 0));
      controls.target.copy(focusWorldPos);
    }
    controls.update();
  }

  // Responsive resize handling
  function handleResize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;

    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    renderer.getDrawingBufferSize(resolution);

    gBuffer.setSize(resolution.x, resolution.y);
    postTarget.setSize(resolution.x, resolution.y);
    compositeMat.uniforms.uResolution.value.copy(resolution);
    compositeMat.uniforms.uDpr.value = dpr;
  }
  window.addEventListener('resize', handleResize);

  // Animation loop
  let lastNow = performance.now();

  function animate(now) {
    requestAnimationFrame(animate);

    const rawDt = Math.min((now - lastNow) * 0.001, 0.05);
    lastNow = now;
    const simDt = isPaused ? 0 : rawDt * speedMultiplier;
    simTime += simDt;

    // Smooth interactive parallax tilt
    smoothedPointer.lerp(pointer, 0.05);
    const tiltX = -smoothedPointer.y * 0.04;
    const tiltY = smoothedPointer.x * 0.05;
    solarSystemGroup.rotation.set(tiltX, tiltY, 0);
    overlaySystemGroup.rotation.set(tiltX, tiltY, 0);
    solarSystemGroup.updateMatrixWorld(true);
    overlaySystemGroup.updateMatrixWorld(true);

    // Update simulation systems
    sun.update(simTime, camera, resolution, dpr);
    planets.update(simTime, simDt, camera, resolution);
    asteroids.update(simTime);
    ufo.update(simTime, camera);
    backdrop.update(simTime, resolution, dpr);

    // Smooth camera preset tracking (yields gracefully once user drags OrbitControls)
    if (!userDraggedCamera) {
      if (activeFocus === 'overview') {
        controls.target.lerp(OVERVIEW_TARGET, 0.06);
        camera.position.lerp(OVERVIEW_POS, 0.05);
      } else if (activeFocus === 'sun') {
        sun.sunMesh.getWorldPosition(focusWorldPos);
        controls.target.lerp(focusWorldPos, 0.08);
        desiredCamPos.copy(focusWorldPos).add(new THREE.Vector3(0, 1.8, 7.6));
        camera.position.lerp(desiredCamPos, 0.06);
      } else if (planets.focusTargets[activeFocus]) {
        const { anchor, radius } = planets.focusTargets[activeFocus];
        anchor.getWorldPosition(focusWorldPos);
        controls.target.lerp(focusWorldPos, 0.1);

        // 3/4 sunlit viewing angle so every planet shows its illuminated features + terminator
        const dist = activeFocus === 'saturn' ? radius * 6.8 : Math.max(radius * 5.2, 0.72);
        const sunSideDir = focusWorldPos.clone().negate().normalize();
        sunSideDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.72);
        desiredCamPos
          .copy(focusWorldPos)
          .addScaledVector(sunSideDir, dist)
          .add(new THREE.Vector3(0, dist * 0.34, 0));
        camera.position.lerp(desiredCamPos, 0.06);
      }
    }

    controls.update();
    camera.updateMatrixWorld();

    // Sync camera & light uniforms for deferred composite
    sun.sunMesh.getWorldPosition(compositeMat.uniforms.uLightPos.value);
    compositeMat.uniforms.uTime.value = simTime;
    compositeMat.uniforms.uCameraPosition.value.copy(camera.position);
    compositeMat.uniforms.uCameraProjectionInverse.value.copy(camera.projectionMatrixInverse);
    compositeMat.uniforms.uCameraMatrixWorld.value.copy(camera.matrixWorld);

    finalMat.uniforms.uTime.value = simTime;

    // Pass 1: Opaque stylized solar system -> 3-target MRT G-buffer
    renderer.setRenderTarget(gBuffer);
    renderer.clear();
    renderer.render(opaqueScene, camera);

    // Pass 2: Deferred cel lighting + wobbly colored Laplacian outlines -> postTarget
    renderer.setRenderTarget(postTarget);
    renderer.clear();
    renderer.render(compositeScene, orthoCam);

    // Pass 3: Depth-occluded stars, sun corona halo, embers, and Terra lensflare -> postTarget
    renderer.render(overlayScene, camera);

    // Pass 4: Chromatic aberration, HSV saturation boost, film grain & sRGB -> Screen
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(finalScene, orthoCam);
  }

  requestAnimationFrame(animate);
}

init();
