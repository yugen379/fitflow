import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import fittyGlbUrl from '../../assets/fitty/fitty-3d.glb?url';
import type { FittyChargeLevel } from './fittyCharge';
import type { FittyFace, FittyMove } from './fittyStateMachine';

export interface Fitty3DStageProps {
  charge: FittyChargeLevel;
  move: FittyMove;
  face: FittyFace;
  theme: 'dark' | 'light';
  doubleTumble?: boolean;
  shardBurst?: boolean;
  lookX?: number;
  lookY?: number;
  moveKey?: number;
  onTap?: () => void;
  onReady?: () => void;
  onError?: () => void;
  className?: string;
}

interface Charge3DPalette {
  /** Target RGB colour for all glowing veins, visor eyes, ribbons & crystal shards. */
  glowHex: number;
  shardCoreHex: number;
  emissiveIntensity: number;
  energyGain: number;
  hoverSpeed: number;
  hoverAmp: number;
  baseY: number;
  droop: number;
  flicker: boolean;
}

const CHARGE_3D: Record<FittyChargeLevel, Charge3DPalette> = {
  full: {
    glowHex: 0x18ff62,
    shardCoreHex: 0x0a5c32,
    emissiveIntensity: 1.05,
    energyGain: 1.18,
    hoverSpeed: 2.3,
    hoverAmp: 0.075,
    baseY: 0.04,
    droop: 0.0,
    flicker: false,
  },
  good: {
    glowHex: 0x14e864,
    shardCoreHex: 0x084a28,
    emissiveIntensity: 0.78,
    energyGain: 1.0,
    hoverSpeed: 1.8,
    hoverAmp: 0.058,
    baseY: 0.0,
    droop: 0.0,
    flicker: false,
  },
  low: {
    glowHex: 0xffb800,
    shardCoreHex: 0x5c3d04,
    emissiveIntensity: 0.72,
    energyGain: 0.92,
    hoverSpeed: 1.2,
    hoverAmp: 0.036,
    baseY: -0.05,
    droop: 0.14,
    flicker: false,
  },
  exhausted: {
    glowHex: 0x7d8da6,
    shardCoreHex: 0x263040,
    emissiveIntensity: 0.28,
    energyGain: 0.52,
    hoverSpeed: 0.85,
    hoverAmp: 0.02,
    baseY: -0.1,
    droop: 0.22,
    flicker: true,
  },
};

function createRadialGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.32, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.68, 'rgba(255,255,255,0.12)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

const damp = (cur: number, target: number, lambda: number, dt: number): number =>
  THREE.MathUtils.lerp(cur, target, 1 - Math.exp(-lambda * dt));

/**
 * Real-time 60fps Three.js 3D Fitty character renderer.
 * Uses RoomEnvironment studio reflections + NeutralToneMapping + dual PBR materials
 * (Obsidian Armor + Translucent Glass Ribbons) so the sculpted 3D character matches
 * the exact look of Fitty's concept artwork with zero copy-pasted 2D images.
 */
export const Fitty3DStage: React.FC<Fitty3DStageProps> = ({
  charge,
  move,
  face,
  theme,
  doubleTumble = false,
  shardBurst = false,
  lookX = 0,
  lookY = 0,
  moveKey = 0,
  onTap,
  onReady,
  onError,
  className = '',
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [loaded, setLoaded] = useState(false);

  const stateRef = useRef({
    charge,
    move,
    face,
    theme,
    doubleTumble,
    shardBurst,
    lookX,
    lookY,
    moveStart: performance.now(),
    moveKey,
  });

  useEffect(() => {
    const prev = stateRef.current;
    const isNewMove = prev.move !== move || prev.moveKey !== moveKey;
    stateRef.current = {
      charge,
      move,
      face,
      theme,
      doubleTumble,
      shardBurst,
      lookX,
      lookY,
      moveStart: isNewMove ? performance.now() : prev.moveStart,
      moveKey,
    };
  }, [charge, move, face, theme, doubleTumble, shardBurst, lookX, lookY, moveKey]);

  const dragRef = useRef({ active: false, startX: 0, yaw: 0, moved: false });
  const onTapRef = useRef(onTap);
  const onReadyRef = useRef(onReady);
  const onErrorRef = useRef(onError);
  onTapRef.current = onTap;
  onReadyRef.current = onReady;
  onErrorRef.current = onError;

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      onErrorRef.current?.();
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Khronos NeutralToneMapping keeps neon greens deep & saturated (zero chalky white blowout!)
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    // Real studio environment reflections so dark metallic faceted armor gleams crisply!
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.95;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(32, 9 / 16, 0.1, 30);
    camera.position.set(0, 0.04, 4.35);
    camera.lookAt(0, 0.0, 0);

    // Balanced studio rim & key lighting matching the reference image's top-front speculars
    const hemi = new THREE.HemisphereLight(0xe4f2ff, 0x0a1416, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.9);
    keyLight.position.set(1.8, 3.2, 3.8);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xc2dcff, 0.95);
    fillLight.position.set(-2.4, 1.6, 2.8);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x18ff62, 1.8);
    rimLight.position.set(0, 2.0, -3.0);
    scene.add(rimLight);

    const glowTex = createRadialGlowTexture();

    // Subtle tight radial chest bloom behind Fitty (never muddy, never wide)
    const auraMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(0x14e864),
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const auraSprite = new THREE.Sprite(auraMat);
    auraSprite.scale.set(1.55, 1.75, 1);
    auraSprite.position.set(0, 0.22, -0.45);
    scene.add(auraSprite);

    // Glowing 3D floor shockwave ring (fires on fly-in crouch landing, tumble & victory)
    const ringGeo = new THREE.RingGeometry(0.18, 0.34, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x18ff62,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const shockRing = new THREE.Mesh(ringGeo, ringMat);
    shockRing.rotation.x = -Math.PI / 2;
    shockRing.position.set(0, -1.02, 0);
    scene.add(shockRing);

    // 18 sharp translucent emerald crystal splinters (matching the floating glass shards in the image!)
    const shardGroup = new THREE.Group();
    scene.add(shardGroup);
    const shardGeo = new THREE.ConeGeometry(0.024, 0.095, 4);
    const shardMat = new THREE.MeshPhysicalMaterial({
      color: 0x084a28,
      emissive: 0x14e864,
      emissiveIntensity: 0.42,
      roughness: 0.08,
      metalness: 0.15,
      transparent: true,
      opacity: 0.78,
      flatShading: true,
    });
    const shards: Array<{
      mesh: THREE.Mesh;
      baseX: number;
      baseY: number;
      baseZ: number;
      phase: number;
      rotAxis: THREE.Vector3;
    }> = [];
    // Distribute shards symmetrically in an aura halo around Fitty's arms & ribs like the concept art
    const shardAnchors: Array<[number, number, number, number]> = [
      [-0.62, 0.58, 0.08, 1.1], [0.62, 0.56, 0.08, 1.0],
      [-0.76, 0.44, -0.05, 0.85], [0.76, 0.42, -0.05, 0.9],
      [-0.52, 0.72, -0.08, 0.75], [0.50, 0.74, -0.08, 0.8],
      [-0.84, 0.12, 0.10, 0.95], [0.84, 0.10, 0.10, 0.95],
      [-0.56, -0.18, 0.12, 1.15], [0.56, -0.20, 0.12, 1.1],
      [-0.44, -0.44, 0.08, 1.2], [0.44, -0.46, 0.08, 1.15],
      [-0.32, 0.86, -0.10, 0.65], [0.34, 0.84, -0.10, 0.7],
      [-0.68, -0.04, -0.12, 0.8], [0.68, -0.06, -0.12, 0.8],
      [-0.36, -0.68, 0.05, 0.7], [0.36, -0.70, 0.05, 0.7],
    ];
    shardAnchors.forEach(([bx, by, bz, sc], i) => {
      const m = new THREE.Mesh(shardGeo, shardMat);
      m.scale.set(sc * 0.9, sc * 1.35, sc * 0.42);
      m.rotation.set(i * 0.7, i * 1.1, (bx < 0 ? 0.45 : -0.45) + (i % 3) * 0.2);
      shardGroup.add(m);
      shards.push({
        mesh: m,
        baseX: bx,
        baseY: by,
        baseZ: bz,
        phase: i * 0.65,
        rotAxis: new THREE.Vector3(0.3, 1, 0.2).normalize(),
      });
    });

    const rigRoot = new THREE.Group();
    scene.add(rigRoot);

    const modelMaterials: THREE.MeshStandardMaterial[] = [];
    // Custom shader uniforms so green energy regions smoothly re-tint to Gold / Dim in Low/Exhausted
    // while leaving neutral dark obsidian metallic armor 100% black & silver!
    const shaderUniforms = {
      uChargeColor: { value: new THREE.Color(CHARGE_3D[stateRef.current.charge].glowHex) },
      uEnergyGain: { value: CHARGE_3D[stateRef.current.charge].energyGain },
    };

    const bones: Record<string, THREE.Bone> = {};
    let eyeLeftSprite: THREE.Sprite | null = null;
    let eyeRightSprite: THREE.Sprite | null = null;
    const eyeMatL = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(0x88ffb0),
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const eyeMatR = eyeMatL.clone();

    const loader = new GLTFLoader();
    let disposed = false;

    loader.load(
      fittyGlbUrl,
      (gltf) => {
        if (disposed) return;
        const model = gltf.scene;
        model.traverse((obj) => {
          if ((obj as THREE.Bone).isBone) {
            bones[obj.name] = obj as THREE.Bone;
          }
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.frustumCulled = false;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const rawMat of mats) {
              const mat = rawMat as THREE.MeshStandardMaterial;
              if (!mat) continue;
              const isRibbon = mat.name === 'FittyGlassRibbons';
              if (isRibbon) {
                mat.transparent = true;
                mat.opacity = 0.78;
                mat.depthWrite = false;
                mat.metalness = 0.15;
                mat.roughness = 0.12;
              } else {
                mat.metalness = 0.74;
                mat.roughness = 0.25;
              }
              // Inject clean selective green-channel energy re-tinting so Low/Exhausted
              // shift ONLY the glowing green veins/ribbons while keeping obsidian armor black!
              mat.onBeforeCompile = (shader) => {
                shader.uniforms.uChargeColor = shaderUniforms.uChargeColor;
                shader.uniforms.uEnergyGain = shaderUniforms.uEnergyGain;
                shader.fragmentShader =
                  `uniform vec3 uChargeColor;\nuniform float uEnergyGain;\n` +
                  shader.fragmentShader.replace(
                    '#include <map_fragment>',
                    `#include <map_fragment>
                    float gEx = max(0.0, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
                    float eMask = smoothstep(0.03, 0.22, gEx);
                    vec3 recolored = uChargeColor * (diffuseColor.g * uEnergyGain);
                    diffuseColor.rgb = mix(diffuseColor.rgb, recolored, eMask);`,
                  );
              };
              mat.needsUpdate = true;
              modelMaterials.push(mat);
            }
          }
        });

        const headBone = bones['Head'];
        if (headBone) {
          eyeLeftSprite = new THREE.Sprite(eyeMatL);
          eyeRightSprite = new THREE.Sprite(eyeMatR);
          eyeLeftSprite.position.set(-0.056, 0.174, 0.162);
          eyeRightSprite.position.set(0.056, 0.174, 0.162);
          eyeLeftSprite.scale.set(0.068, 0.032, 1);
          eyeRightSprite.scale.set(0.068, 0.032, 1);
          headBone.add(eyeLeftSprite);
          headBone.add(eyeRightSprite);
        }

        rigRoot.add(model);
        setLoaded(true);
        onReadyRef.current?.();
      },
      undefined,
      () => {
        if (!disposed) onErrorRef.current?.();
      },
    );

    const resize = () => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const aspect = w / h;
      const dist = aspect < 0.65 ? 4.25 / Math.max(0.46, aspect / 0.5625) : 3.85;
      camera.position.z = Math.min(5.1, Math.max(3.7, dist));
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const curGlow = new THREE.Color(CHARGE_3D[stateRef.current.charge].glowHex);
    const curShardCore = new THREE.Color(CHARGE_3D[stateRef.current.charge].shardCoreHex);
    const tgtGlow = new THREE.Color();
    const tgtShardCore = new THREE.Color();
    let curIntensity = CHARGE_3D[stateRef.current.charge].emissiveIntensity;
    let curGain = CHARGE_3D[stateRef.current.charge].energyGain;

    let rafId = 0;
    let lastTs = performance.now();
    let elapsed = 0;
    let hidden = document.visibilityState === 'hidden';
    const onVis = () => {
      hidden = document.visibilityState === 'hidden';
      lastTs = performance.now();
    };
    document.addEventListener('visibilitychange', onVis);

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (hidden) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      if (!reducedMotion) elapsed += dt;

      const st = stateRef.current;
      const pal = CHARGE_3D[st.charge];
      const moveSec = Math.max(0, (now - st.moveStart) / 1000);

      // 1. Smooth 400ms charge-colour transition
      tgtGlow.setHex(pal.glowHex);
      tgtShardCore.setHex(pal.shardCoreHex);
      curGlow.lerp(tgtGlow, 1 - Math.exp(-7.5 * dt));
      curShardCore.lerp(tgtShardCore, 1 - Math.exp(-7.5 * dt));

      const flickerMul = pal.flicker
        ? 0.72 + 0.28 * Math.sin(elapsed * 4.2) * Math.cos(elapsed * 11.3)
        : 1.0;
      curIntensity = damp(curIntensity, pal.emissiveIntensity * flickerMul, 7.5, dt);
      curGain = damp(curGain, pal.energyGain * flickerMul, 7.5, dt);

      shaderUniforms.uChargeColor.value.copy(curGlow);
      shaderUniforms.uEnergyGain.value = curGain;

      for (const m of modelMaterials) {
        m.emissive.copy(curGlow);
        m.emissiveIntensity = curIntensity;
      }
      rimLight.color.copy(curGlow);
      shardMat.color.copy(curShardCore);
      shardMat.emissive.copy(curGlow);
      shardMat.emissiveIntensity = 0.25 + curIntensity * 0.42;
      auraMat.color.copy(curGlow);
      auraMat.opacity = st.theme === 'dark' ? Math.min(0.22, 0.05 + curIntensity * 0.14) : 0.06;
      ringMat.color.copy(curGlow);

      if (!dragRef.current.active) {
        dragRef.current.yaw = damp(dragRef.current.yaw, 0, 4.5, dt);
      }

      // 2. 11-Bone 3D Choreography
      const hoverY = reducedMotion ? pal.baseY : pal.baseY + Math.sin(elapsed * pal.hoverSpeed) * pal.hoverAmp;
      let rootX = 0;
      let rootY = hoverY;
      let rootZ = 0;
      let rootRotX = 0;
      let rootRotY = dragRef.current.yaw + st.lookX * 0.18;
      let rootRotZ = 0;
      let rootScale = 1.0;

      let torsoX = reducedMotion ? 0 : Math.sin(elapsed * pal.hoverSpeed) * 0.025;
      let torsoY = st.lookX * 0.10;
      let torsoZ = 0;

      let headX = -st.lookY * 0.20;
      let headY = st.lookX * 0.32;
      let headZ = reducedMotion ? 0 : Math.sin(elapsed * 1.4) * 0.035;

      const armFloat = reducedMotion ? 0 : Math.sin(elapsed * pal.hoverSpeed - 0.35) * 0.065;
      let lArmZ = -pal.droop + armFloat;
      let lArmX = 0.03;
      let lForeZ = -0.04 + armFloat * 0.5;
      let lForeX = -0.06;

      let rArmZ = pal.droop - armFloat;
      let rArmX = 0.03;
      let rForeZ = 0.04 - armFloat * 0.5;
      let rForeX = -0.06;

      const legFloat = reducedMotion ? 0 : Math.sin(elapsed * pal.hoverSpeed - 0.6) * 0.045;
      let lLegX = 0.04 + legFloat;
      let lShinX = 0.08 + Math.max(0, legFloat);
      let rLegX = -0.03 - legFloat;
      let rShinX = 0.11 + Math.max(0, -legFloat);

      let shockProgress = -1;
      let burstExtra = st.shardBurst ? 0.28 : 0;

      if (!reducedMotion) {
        if (st.move === 'fly-in') {
          if (moveSec < 0.45) {
            const p = moveSec / 0.45;
            const e = 1 - Math.pow(1 - p, 3);
            rootZ = THREE.MathUtils.lerp(-4.6, 0.22, e);
            rootY = THREE.MathUtils.lerp(0.6, 0.16, e);
            rootRotX = THREE.MathUtils.lerp(0.6, 0.25, e);
            rootScale = THREE.MathUtils.lerp(0.48, 1.0, e);
            lArmZ = 0.4;
            rArmZ = -0.4;
            lArmX = 0.3;
            rArmX = 0.3;
            burstExtra = (1 - p) * 0.7;
          } else if (moveSec < 0.95) {
            const p = (moveSec - 0.45) / 0.5;
            const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
            rootRotX = e * Math.PI * 2;
            rootY = 0.18 + Math.sin(p * Math.PI) * 0.38;
            lLegX = -0.75;
            rLegX = -0.75;
            lShinX = 1.1;
            rShinX = 1.1;
            lArmX = -0.55;
            rArmX = -0.55;
          } else if (moveSec < 1.48) {
            const p = (moveSec - 0.95) / 0.53;
            const hold = Math.sin(Math.min(1, p * 1.4) * Math.PI * 0.5);
            const rise = p > 0.55 ? (p - 0.55) / 0.45 : 0;
            const k = hold * (1 - rise);
            rootY = -0.32 * k + hoverY * (1 - k);
            torsoX = 0.48 * k;
            headX = -0.28 * k;
            lLegX = -0.88 * k;
            lShinX = 1.25 * k;
            rLegX = -0.5 * k;
            rShinX = 0.88 * k;
            rArmX = -0.88 * k;
            rArmZ = 0.22 * k;
            lArmZ = -0.68 * k;
            lArmX = 0.3 * k;
            shockProgress = p;
            burstExtra = (1 - p) * 0.5;
          }
        } else if (st.move === 'wave') {
          const dur = 1.35;
          if (moveSec < dur) {
            const p = moveSec / dur;
            const lift =
              p < 0.14
                ? -0.12 * Math.sin((p / 0.14) * Math.PI)
                : p < 0.82
                  ? Math.min(1, (p - 0.14) / 0.14)
                  : Math.max(0, 1 - (p - 0.82) / 0.18);
            const wavePhase = Math.max(0, (p - 0.18) / 0.64);
            const decay = Math.max(0, 1 - wavePhase * 0.45);
            const swing = p >= 0.18 && p <= 0.84 ? Math.sin(wavePhase * Math.PI * 6) * decay : 0;

            rArmZ = 1.22 * lift;
            rArmX = -0.32 * lift;
            rForeZ = 0.46 * lift + swing * 0.44;
            rForeX = -0.38 * lift;
            lArmZ = -0.14 * lift;
            headZ = -0.14 * lift;
            headY += 0.10 * lift;
            torsoZ = -0.04 * lift;
          }
        } else if (st.move === 'thumbs-up') {
          const dur = 1.2;
          if (moveSec < dur) {
            const p = moveSec / dur;
            const punch =
              p < 0.2
                ? Math.sin((p / 0.2) * Math.PI * 0.5)
                : p < 0.78
                  ? 1
                  : Math.max(0, 1 - (p - 0.78) / 0.22);
            rArmX = -1.24 * punch;
            rArmZ = 0.34 * punch;
            rForeX = -0.28 * punch;
            torsoY = -0.2 * punch;
            headY = 0.16 * punch;
            rootZ = 0.22 * punch;
            burstExtra = punch * 0.35;
          }
        } else if (st.move === 'victory') {
          const dur = 1.15;
          if (moveSec < dur) {
            const p = moveSec / dur;
            const k = p < 0.22 ? p / 0.22 : p < 0.78 ? 1 : (1 - p) / 0.22;
            rootY = hoverY + 0.2 * k;
            lArmZ = -1.38 * k;
            rArmZ = 1.38 * k;
            lForeZ = -0.28 * k;
            rForeZ = 0.28 * k;
            torsoX = -0.1 * k;
            headX = -0.12 * k;
            shockProgress = p < 0.7 ? p / 0.7 : -1;
            burstExtra = k * 0.5;
          }
        } else if (st.move === 'jump') {
          const dur = 0.72;
          if (moveSec < dur) {
            const p = moveSec / dur;
            if (p < 0.18) {
              const c = Math.sin((p / 0.18) * Math.PI);
              rootY = hoverY - 0.14 * c;
              lLegX = -0.4 * c;
              rLegX = -0.4 * c;
              lShinX = 0.68 * c;
              rShinX = 0.68 * c;
            } else {
              const ap = (p - 0.18) / 0.82;
              const arc = Math.sin(ap * Math.PI);
              rootY = hoverY + 0.38 * arc;
              lArmZ = -0.92 * arc;
              rArmZ = 0.92 * arc;
              lLegX = -0.46 * arc;
              rLegX = -0.28 * arc;
              lShinX = 0.78 * arc;
              rShinX = 0.58 * arc;
              rootRotY += Math.sin(ap * Math.PI * 2) * 0.2;
            }
          }
        } else if (st.move === 'tumble') {
          const turns = st.doubleTumble ? 2 : 1;
          const dur = st.doubleTumble ? 1.15 : 0.85;
          if (moveSec < dur) {
            const p = moveSec / dur;
            const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
            rootRotX = e * Math.PI * 2 * turns;
            rootY = hoverY + Math.sin(p * Math.PI) * 0.34;
            lLegX = -0.72 * Math.sin(p * Math.PI);
            rLegX = -0.72 * Math.sin(p * Math.PI);
            lShinX = 1.05 * Math.sin(p * Math.PI);
            rShinX = 1.05 * Math.sin(p * Math.PI);
            if (p > 0.72) shockProgress = (p - 0.72) / 0.28;
          }
        } else if (st.move === 'fly-off') {
          const p = Math.min(1, moveSec / 0.48);
          const e = p * p * p;
          rootY = hoverY + e * 3.4;
          rootZ = -e * 1.8;
          rootRotX = -0.35 * e;
          rootScale = 1 - e * 0.35;
        }
      }

      // 3. Tight subtle 3D eye gleam & expressive head posture
      let eyeScaleX = 0.068;
      let eyeScaleY = 0.032;
      let eyeOpL = 0.36;
      let eyeOpR = 0.36;

      switch (st.face) {
        case 'excited':
          eyeScaleX = 0.082;
          eyeScaleY = 0.042;
          eyeOpL = 0.62;
          eyeOpR = 0.62;
          headX -= 0.04;
          break;
        case 'surprised':
          eyeScaleX = 0.088;
          eyeScaleY = 0.05;
          eyeOpL = 0.72;
          eyeOpR = 0.72;
          headX -= 0.07;
          break;
        case 'proud':
          eyeScaleX = 0.076;
          eyeScaleY = 0.024;
          eyeOpL = 0.48;
          eyeOpR = 0.48;
          headX -= 0.09;
          headZ -= 0.04;
          break;
        case 'wink':
          eyeScaleX = 0.075;
          eyeScaleY = 0.036;
          eyeOpL = 0.58;
          eyeOpR = 0.0;
          headZ -= 0.11;
          break;
        case 'tired':
          eyeScaleX = 0.058;
          eyeScaleY = 0.018;
          eyeOpL = 0.14;
          eyeOpR = 0.14;
          headX += 0.11;
          headZ += 0.05;
          break;
        case 'sleepy':
          eyeScaleX = 0.045;
          eyeScaleY = 0.012;
          eyeOpL = 0.04;
          eyeOpR = 0.04;
          headX += 0.18;
          headZ += 0.10;
          break;
        case 'worried-but-kind':
          eyeScaleX = 0.064;
          eyeScaleY = 0.03;
          eyeOpL = 0.32;
          eyeOpR = 0.32;
          headZ -= 0.13;
          headX += 0.04;
          break;
        case 'happy':
        default:
          eyeScaleX = 0.07;
          eyeScaleY = 0.034;
          eyeOpL = 0.42;
          eyeOpR = 0.42;
          break;
      }

      const blinkCycle = elapsed % 4.3;
      const blinkMul = !reducedMotion && blinkCycle > 4.08 && blinkCycle < 4.24 ? 0.14 : 1.0;

      if (eyeLeftSprite && eyeRightSprite) {
        eyeMatL.color.copy(curGlow);
        eyeMatR.color.copy(curGlow);
        eyeMatL.opacity = damp(eyeMatL.opacity, eyeOpL * blinkMul, 12, dt);
        eyeMatR.opacity = damp(eyeMatR.opacity, eyeOpR * (st.face === 'wink' ? 1 : blinkMul), 12, dt);
        eyeLeftSprite.scale.x = damp(eyeLeftSprite.scale.x, eyeScaleX, 12, dt);
        eyeLeftSprite.scale.y = damp(eyeLeftSprite.scale.y, eyeScaleY * blinkMul, 12, dt);
        eyeRightSprite.scale.x = damp(eyeRightSprite.scale.x, eyeScaleX, 12, dt);
        eyeRightSprite.scale.y = damp(eyeRightSprite.scale.y, eyeScaleY * (st.face === 'wink' ? 0.15 : blinkMul), 12, dt);
      }

      // 4. Smoothly damp root & all 11 bones
      const sm = 12;
      rigRoot.position.x = damp(rigRoot.position.x, rootX, sm, dt);
      rigRoot.position.y = damp(rigRoot.position.y, rootY, sm, dt);
      rigRoot.position.z = damp(rigRoot.position.z, rootZ, sm, dt);
      if (st.move === 'tumble' || (st.move === 'fly-in' && moveSec >= 0.45 && moveSec < 0.95)) {
        rigRoot.rotation.x = rootRotX;
      } else {
        rigRoot.rotation.x = damp(rigRoot.rotation.x, rootRotX, sm, dt);
      }
      rigRoot.rotation.y = damp(rigRoot.rotation.y, rootRotY, sm, dt);
      rigRoot.rotation.z = damp(rigRoot.rotation.z, rootRotZ, sm, dt);
      const ns = damp(rigRoot.scale.x, rootScale, sm, dt);
      rigRoot.scale.set(ns, ns, ns);

      const applyBone = (name: string, rx: number, ry: number, rz: number) => {
        const b = bones[name];
        if (!b) return;
        b.rotation.x = damp(b.rotation.x, rx, sm, dt);
        b.rotation.y = damp(b.rotation.y, ry, sm, dt);
        b.rotation.z = damp(b.rotation.z, rz, sm, dt);
      };

      applyBone('Torso', torsoX, torsoY, torsoZ);
      applyBone('Head', headX, headY, headZ);
      applyBone('ArmLeftUpper', lArmX, 0, lArmZ);
      applyBone('ArmLeftForearm', lForeX, 0, lForeZ);
      applyBone('ArmRightUpper', rArmX, 0, rArmZ);
      applyBone('ArmRightForearm', rForeX, 0, rForeZ);
      applyBone('LegLeftUpper', lLegX, 0, 0.02);
      applyBone('LegLeftLower', lShinX, 0, 0);
      applyBone('LegRightUpper', rLegX, 0, -0.02);
      applyBone('LegRightLower', rShinX, 0, 0);

      // 5. Gentle floating drift of the 18 sharp emerald crystal splinters (stays faithful to artwork silhouette!)
      const speedMul = pal.hoverSpeed / 1.8;
      for (const s of shards) {
        const push = 1 + burstExtra;
        s.mesh.position.set(
          s.baseX * push + Math.sin(elapsed * 1.1 * speedMul + s.phase) * 0.025,
          s.baseY + Math.cos(elapsed * 1.35 * speedMul + s.phase) * 0.035 + rootY * 0.5,
          s.baseZ * push + Math.sin(elapsed * 0.9 * speedMul + s.phase) * 0.03,
        );
        s.mesh.rotateOnAxis(s.rotAxis, 0.35 * speedMul * dt);
      }

      if (shockProgress >= 0 && shockProgress <= 1) {
        const s = 0.6 + shockProgress * 5.2;
        shockRing.scale.set(s, s, 1);
        ringMat.opacity = (1 - shockProgress) * 0.8;
      } else {
        ringMat.opacity = damp(ringMat.opacity, 0, 10, dt);
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVis);
      ro.disconnect();
      envRT.dispose();
      shardGeo.dispose();
      shardMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      auraMat.dispose();
      eyeMatL.dispose();
      eyeMatR.dispose();
      glowTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={hostRef}
      data-testid="fitty-3d-stage"
      data-loaded={loaded ? 'true' : 'false'}
      data-charge={charge}
      data-move={move}
      data-face={face}
      onPointerDown={(e) => {
        dragRef.current = { active: true, startX: e.clientX, yaw: dragRef.current.yaw, moved: false };
      }}
      onPointerMove={(e) => {
        if (!dragRef.current.active) return;
        const dx = e.clientX - dragRef.current.startX;
        if (Math.abs(dx) > 6) dragRef.current.moved = true;
        dragRef.current.yaw = Math.max(-Math.PI, Math.min(Math.PI, dx * 0.012));
      }}
      onPointerUp={() => {
        const wasClick = !dragRef.current.moved;
        dragRef.current.active = false;
        if (wasClick) onTapRef.current?.();
      }}
      onPointerLeave={() => {
        dragRef.current.active = false;
      }}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        cursor: 'grab',
        touchAction: 'pan-y',
      }}
      className={className}
    />
  );
};

export default Fitty3DStage;
