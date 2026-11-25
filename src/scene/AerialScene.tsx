import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CELL_HORIZONTAL_M, CELL_VERTICAL_M, getWindVectorAt, gridToWorld } from '../core/costModel.ts';
import { AlgorithmResult, AlgorithmType, CityGridData, Vec3 } from '../core/types.ts';
import { useLabStore } from '../store/useLabStore.ts';
import { createProceduralDrone, ProceduralDroneRig } from './DroneModel.ts';

// Pre-allocated module-level math scratch objects for zero GC inside requestAnimationFrame
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

const Y_SCALE = CELL_VERTICAL_M / CELL_HORIZONTAL_M; // 0.5 world units per vertical voxel cell

/**
 * Generates a subtle procedural travertine/architectural concrete CanvasTexture
 */
function createArchitecturalTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f6f7f8';
    ctx.fillRect(0, 0, 256, 256);

    // Subtle architectural facade fenestration & stone joint lines
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 2;
    for (let y = 0; y < 256; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
    for (let x = 0; x < 256; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }

    // Subtle recessed window bands
    ctx.fillStyle = 'rgba(15, 23, 42, 0.045)';
    for (let y = 6; y < 256; y += 32) {
      ctx.fillRect(6, y, 52, 18);
      ctx.fillRect(70, y, 52, 18);
      ctx.fillRect(134, y, 52, 18);
      ctx.fillRect(198, y, 52, 18);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Maps local energy intensity [0..1] to a refined architectural thermal color:
 * 0.0 = Low energy / tailwind glide (Teal Emerald #0d9488)
 * 0.5 = Nominal cruise (Warm Amber #d97706)
 * 1.0 = High power climb / headwind (Terracotta Crimson #dc2626)
 */
function setEnergyColor(target: THREE.Color, intensity: number): void {
  const t = Math.max(0, Math.min(1, intensity));
  if (t < 0.5) {
    const u = t * 2;
    target.setRGB(
      0.05 + u * (0.85 - 0.05),
      0.58 + u * (0.47 - 0.58),
      0.53 + u * (0.04 - 0.53)
    );
  } else {
    const u = (t - 0.5) * 2;
    target.setRGB(
      0.85 + u * (0.86 - 0.85),
      0.47 + u * (0.15 - 0.47),
      0.04 + u * (0.15 - 0.04)
    );
  }
}

export const AerialScene: React.FC = () => {
  const canvasMountRef = useRef<HTMLDivElement>(null);

  // Store latest state in ref so the 60fps animation loop reads live state without tearing down WebGL
  const stateRef = useRef(useLabStore.getState());
  useEffect(() => {
    const unsub = useLabStore.subscribe((nextState) => {
      stateRef.current = nextState;
    });
    return unsub;
  }, []);

  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    // 1. Initialize Renderer, Scene, Camera
    const renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });

    const gl = renderer.getContext();
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    const unmaskedRenderer = debugExt ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL)) : '';
    const isHeadless =
      navigator.webdriver ||
      /HeadlessChrome|SwiftShader|llvmpipe|Software/i.test(navigator.userAgent + ' ' + unmaskedRenderer);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isHeadless ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = !isHeadless;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const skyHorizonColor = new THREE.Color(0xf5f7f9);
    scene.background = skyHorizonColor;
    scene.fog = new THREE.FogExp2(0xf5f7f9, 0.0115);

    // Studio Environment Reflection (RoomEnvironment + PMREMGenerator on hardware GPUs)
    if (!isHeadless) {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      pmremGenerator.dispose();
    }

    const camera = new THREE.PerspectiveCamera(
      46,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.2,
      220
    );
    camera.position.set(24, 18, 28);

    // OrbitControls for free inspection & user drag detection
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 4;
    controls.maxDistance = 85;

    let pointerDownPos = { x: 0, y: 0 };
    let isDragging = false;

    const onControlStart = () => {
      // If user drags while in chase/side/top/intro mode, smoothly switch to orbit and show "Resume Follow"
      const st = stateRef.current;
      if (st.cameraMode !== 'orbit') {
        st.detachCameraToOrbit();
      }
    };
    controls.addEventListener('start', onControlStart);

    // 2. Golden-Hour 3-Point Architectural Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0xd6d3d1, 0.72);
    hemiLight.position.set(0, 45, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.1);
    keyLight.position.set(34, 42, 26);
    keyLight.castShadow = !isHeadless;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    const shadowBound = 28;
    keyLight.shadow.camera.left = -shadowBound;
    keyLight.shadow.camera.right = shadowBound;
    keyLight.shadow.camera.top = shadowBound;
    keyLight.shadow.camera.bottom = -shadowBound;
    keyLight.shadow.camera.near = 5;
    keyLight.shadow.camera.far = 110;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xc7d2fe, 0.65);
    rimLight.position.set(-28, 24, -26);
    scene.add(rimLight);

    // 3. Surrounding Coastal Water / Horizon Base Plane (so city never floats in an empty void)
    const waterGeo = new THREE.PlaneGeometry(360, 360);
    waterGeo.rotateX(-Math.PI * 0.5);
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0xd7e3ec,
      roughness: 0.25,
      metalness: 0.15,
    });
    const waterPlane = new THREE.Mesh(waterGeo, waterMat);
    waterPlane.position.y = 0.12;
    waterPlane.receiveShadow = !isHeadless;
    scene.add(waterPlane);

    // Subtle architectural plinth beneath city grid
    const plinthGeo = new THREE.BoxGeometry(46, 0.6, 46);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0xe8ecef,
      roughness: 0.85,
      metalness: 0.05,
    });
    const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
    plinthMesh.position.y = -0.2;
    plinthMesh.receiveShadow = !isHeadless;
    scene.add(plinthMesh);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const archTex = createArchitecturalTexture(maxAniso);

    // Groups for dynamic rebuilds
    const cityGroup = new THREE.Group();
    const pathGroup = new THREE.Group();
    const algoOverlayGroup = new THREE.Group();
    const markersGroup = new THREE.Group();
    scene.add(cityGroup, pathGroup, algoOverlayGroup, markersGroup);

    // Interactable meshes for raycasting (click to pick Start/Destination & camera anti-clipping)
    let interactableMeshes: THREE.Object3D[] = [];
    let buildingObstacleMeshes: THREE.Object3D[] = [];

    // 4. Build Procedural City Meshes (InstancedMesh for terrain + multi-part building masses)
    let currentCitySeed = -1;
    const rebuildCityMeshes = (city: CityGridData) => {
      while (cityGroup.children.length > 0) {
        const ch = cityGroup.children[0] as THREE.Mesh;
        cityGroup.remove(ch);
      }
      interactableMeshes = [];
      buildingObstacleMeshes = [];

      const { sizeX, sizeZ, terrainHeight, districtMap, buildings } = city;
      plinthMesh.scale.set((sizeX + 2) / 46, 1, (sizeZ + 2) / 46);

      // A. Terrain InstancedMesh
      const terrainCellGeo = new THREE.BoxGeometry(1, 1, 1);
      const terrainMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.88,
        metalness: 0.05,
      });
      const terrainInst = new THREE.InstancedMesh(terrainCellGeo, terrainMat, sizeX * sizeZ);
      terrainInst.receiveShadow = !isHeadless;

      let tIdx = 0;
      for (let z = 0; z < sizeZ; z++) {
        for (let x = 0; x < sizeX; x++) {
          const cell = x + z * sizeX;
          const th = terrainHeight[cell];
          const dId = districtMap[cell];
          const hWorld = th * Y_SCALE;

          _dummy.position.set(x - sizeX * 0.5 + 0.5, hWorld * 0.5, z - sizeZ * 0.5 + 0.5);
          _dummy.scale.set(1, hWorld, 1);
          _dummy.rotation.set(0, 0, 0);
          _dummy.updateMatrix();
          terrainInst.setMatrixAt(tIdx, _dummy.matrix);

          if (dId === 0) {
            // Canal & waterfront promenade
            _color.setHex(th === 1 ? 0xcad8d5 : 0xdde3d5);
          } else if (x % 6 === 0 || z % 6 === 0) {
            // Streets & avenues
            _color.setHex(0xe2e6ea);
          } else {
            // Travertine city block base
            _color.setHex(0xeef0f2);
          }
          terrainInst.setColorAt(tIdx, _color);
          tIdx++;
        }
      }
      terrainInst.instanceMatrix.needsUpdate = true;
      if (terrainInst.instanceColor) terrainInst.instanceColor.needsUpdate = true;
      terrainInst.computeBoundingSphere();
      cityGroup.add(terrainInst);
      interactableMeshes.push(terrainInst);

      // B. Multi-Part Procedural Buildings (Primary Mass + Secondary Setback/Podium + Rooftop Accents)
      const primaryGeo = new THREE.BoxGeometry(1, 1, 1);
      const primaryMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: archTex,
        roughness: 0.62,
        metalness: 0.14,
      });

      const secondaryGeo = new THREE.BoxGeometry(1, 1, 1);
      const secondaryMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.35,
        metalness: 0.38,
      });

      const spireGeo = new THREE.CylinderGeometry(0.03, 0.12, 1, 8);
      const spireMat = new THREE.MeshStandardMaterial({
        color: 0x78716c,
        roughness: 0.25,
        metalness: 0.85,
      });

      const helipadGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.05, 20);
      const helipadMat = new THREE.MeshStandardMaterial({
        color: 0xd97706,
        roughness: 0.4,
        metalness: 0.3,
      });

      const bCount = buildings.length;
      const primaryInst = new THREE.InstancedMesh(primaryGeo, primaryMat, bCount);
      const secondaryInst = new THREE.InstancedMesh(secondaryGeo, secondaryMat, bCount);
      primaryInst.castShadow = !isHeadless;
      primaryInst.receiveShadow = !isHeadless;
      secondaryInst.castShadow = !isHeadless;
      secondaryInst.receiveShadow = !isHeadless;

      const spireBuildings = buildings.filter((b) => b.hasSpire);
      const helipadBuildings = buildings.filter((b) => b.hasHelipad);

      const spireInst = new THREE.InstancedMesh(spireGeo, spireMat, Math.max(1, spireBuildings.length));
      const helipadInst = new THREE.InstancedMesh(helipadGeo, helipadMat, Math.max(1, helipadBuildings.length));

      let spireIdx = 0;
      let heliIdx = 0;

      for (let i = 0; i < bCount; i++) {
        const b = buildings[i];
        const baseWorldY = b.baseY * Y_SCALE;
        const totalWorldH = b.height * Y_SCALE;
        const centerX = b.gridX + b.width * 0.5 - sizeX * 0.5;
        const centerZ = b.gridZ + b.depth * 0.5 - sizeZ * 0.5;

        // Primary tower mass (slightly inset by 0.08 so facades have crisp architectural separation)
        const mainH = b.style === 'stepped' ? totalWorldH * 0.78 : totalWorldH * 0.92;
        _dummy.position.set(centerX, baseWorldY + mainH * 0.5, centerZ);
        _dummy.scale.set(Math.max(0.5, b.width - 0.12), mainH, Math.max(0.5, b.depth - 0.12));
        _dummy.rotation.set(0, 0, 0);
        _dummy.updateMatrix();
        primaryInst.setMatrixAt(i, _dummy.matrix);

        // District architectural palette (soft limestone, warm travertine, alabaster, platinum slate)
        if (b.district === 'financial') {
          _color.setHSL(0.09, 0.12, 0.84 + b.colorTint * 0.04);
        } else if (b.district === 'tech') {
          _color.setHSL(0.56, 0.10, 0.85 + b.colorTint * 0.04);
        } else if (b.district === 'harbor') {
          _color.setHSL(0.06, 0.18, 0.78 + b.colorTint * 0.04);
        } else {
          _color.setHSL(0.08, 0.16, 0.87 + b.colorTint * 0.04);
        }
        primaryInst.setColorAt(i, _color);

        // Secondary upper crown / setback tier / mechanical penthouse (fits strictly inside voxel height)
        const crownH = totalWorldH - mainH;
        const crownScale = b.style === 'stepped' ? 0.68 : 0.55;
        _dummy.position.set(centerX, baseWorldY + mainH + crownH * 0.5, centerZ);
        _dummy.scale.set(
          Math.max(0.35, (b.width - 0.12) * crownScale),
          Math.max(0.08, crownH),
          Math.max(0.35, (b.depth - 0.12) * crownScale)
        );
        _dummy.updateMatrix();
        secondaryInst.setMatrixAt(i, _dummy.matrix);
        _color.offsetHSL(0, 0, -0.08);
        secondaryInst.setColorAt(i, _color);

        // Optional spire
        if (b.hasSpire) {
          const spireH = Y_SCALE * 0.9;
          _dummy.position.set(centerX, baseWorldY + totalWorldH + spireH * 0.5, centerZ);
          _dummy.scale.set(1, spireH, 1);
          _dummy.updateMatrix();
          spireInst.setMatrixAt(spireIdx++, _dummy.matrix);
        }

        // Optional helipad ring
        if (b.hasHelipad) {
          _dummy.position.set(centerX, baseWorldY + totalWorldH + 0.03, centerZ);
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
          helipadInst.setMatrixAt(heliIdx++, _dummy.matrix);
        }
      }

      primaryInst.instanceMatrix.needsUpdate = true;
      if (primaryInst.instanceColor) primaryInst.instanceColor.needsUpdate = true;
      primaryInst.computeBoundingSphere();

      secondaryInst.instanceMatrix.needsUpdate = true;
      if (secondaryInst.instanceColor) secondaryInst.instanceColor.needsUpdate = true;
      secondaryInst.computeBoundingSphere();

      spireInst.instanceMatrix.needsUpdate = true;
      spireInst.computeBoundingSphere();

      helipadInst.instanceMatrix.needsUpdate = true;
      helipadInst.computeBoundingSphere();

      cityGroup.add(primaryInst, secondaryInst);
      if (spireBuildings.length > 0) cityGroup.add(spireInst);
      if (helipadBuildings.length > 0) cityGroup.add(helipadInst);

      interactableMeshes.push(primaryInst, secondaryInst);
      buildingObstacleMeshes.push(primaryInst, secondaryInst);
    };

    // 5. Start & Destination Architectural Beacons
    const createEndpointBeacon = (hexColor: number) => {
      const group = new THREE.Group();
      const ringGeo = new THREE.TorusGeometry(0.55, 0.055, 12, 32);
      ringGeo.rotateX(Math.PI * 0.5);
      const ringMat = new THREE.MeshStandardMaterial({
        color: hexColor,
        roughness: 0.25,
        metalness: 0.5,
        emissive: hexColor,
        emissiveIntensity: 0.4,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);

      const coreGeo = new THREE.OctahedronGeometry(0.24, 0);
      const core = new THREE.Mesh(coreGeo, ringMat);
      core.position.y = 0.35;

      const stemGeo = new THREE.CylinderGeometry(0.025, 0.025, 1, 8);
      stemGeo.translate(0, -0.5, 0);
      const stemMat = new THREE.MeshBasicMaterial({
        color: hexColor,
        transparent: true,
        opacity: 0.45,
      });
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.name = 'stem';

      group.add(ring, core, stem);
      return group;
    };

    const startBeacon = createEndpointBeacon(0x0d9488); // Teal Start
    const endBeacon = createEndpointBeacon(0xd97706);   // Warm Amber Destination
    markersGroup.add(startBeacon, endBeacon);

    const updateBeacons = (start: Vec3, end: Vec3, city: CityGridData) => {
      const sWorld = gridToWorld(start, city.sizeX, city.sizeZ);
      const eWorld = gridToWorld(end, city.sizeX, city.sizeZ);
      startBeacon.position.set(sWorld.x, sWorld.y, sWorld.z);
      endBeacon.position.set(eWorld.x, eWorld.y, eWorld.z);

      const sStem = startBeacon.getObjectByName('stem');
      if (sStem) sStem.scale.set(1, sWorld.y, 1);
      const eStem = endBeacon.getObjectByName('stem');
      if (eStem) eStem.scale.set(1, eWorld.y, 1);
    };

    // 6. Drone Rig
    const droneRig: ProceduralDroneRig = createProceduralDrone();
    scene.add(droneRig.root);
    scene.add(droneRig.contactShadow);
    scene.add(droneRig.trailLine);

    // 7. Wind Flow Lines (Animated 3D Streamlines)
    const windStreamCount = 95;
    const windSegs = 6;
    const windPositions = new Float32Array(windStreamCount * windSegs * 2 * 3);
    const windGeo = new THREE.BufferGeometry();
    windGeo.setAttribute('position', new THREE.BufferAttribute(windPositions, 3));
    const windMat = new THREE.LineBasicMaterial({
      color: 0x78716c,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    const windLines = new THREE.LineSegments(windGeo, windMat);
    windLines.frustumCulled = false;
    scene.add(windLines);

    const windParticles: { x: number; y: number; z: number; speedMult: number }[] = [];
    for (let i = 0; i < windStreamCount; i++) {
      windParticles.push({
        x: (Math.random() - 0.5) * 42,
        y: 1.5 + Math.random() * 9.5,
        z: (Math.random() - 0.5) * 42,
        speedMult: 0.8 + Math.random() * 0.4,
      });
    }

    // 8. Route Tube & Algorithm Overlay Builder
    let lastResultRef: AlgorithmResult | null = null;
    let lastComparisonRef: Partial<Record<AlgorithmType, AlgorithmResult>> | null = null;
    let lastCompareMode = false;
    let activeFlightCurve: THREE.CatmullRomCurve3 | null = null;
    let exploredInstMesh: THREE.InstancedMesh | null = null;
    let exploredVoxelList: Vec3[] = [];
    let algoRevealStartTime = 0;

    const rebuildPathAndOverlays = (
      result: AlgorithmResult,
      city: CityGridData,
      compareMode: boolean,
      comparisonResults: Partial<Record<AlgorithmType, AlgorithmResult>>
    ) => {
      // Clear previous path & overlay meshes
      while (pathGroup.children.length > 0) {
        const obj = pathGroup.children[0] as THREE.Mesh;
        pathGroup.remove(obj);
        if (obj.geometry) obj.geometry.dispose();
      }
      while (algoOverlayGroup.children.length > 0) {
        const obj = algoOverlayGroup.children[0] as THREE.Mesh;
        algoOverlayGroup.remove(obj);
        if (obj.geometry) obj.geometry.dispose();
      }
      exploredInstMesh = null;

      if (result.smoothedPath.length < 2) return;

      const worldPts = result.smoothedPath.map((p) => {
        const w = gridToWorld(p, city.sizeX, city.sizeZ);
        return new THREE.Vector3(w.x, w.y, w.z);
      });

      activeFlightCurve = new THREE.CatmullRomCurve3(worldPts, false, 'centripetal', 0.25);

      // Primary Energy-Colored Smooth Tube
      const tubularSegments = Math.max(48, worldPts.length * 4);
      const tubeGeo = new THREE.TubeGeometry(activeFlightCurve, tubularSegments, 0.14, 10, false);
      const posAttr = tubeGeo.getAttribute('position');
      const vertexColors = new Float32Array(posAttr.count * 3);

      for (let i = 0; i < posAttr.count; i++) {
        // TubeGeometry orders vertices ring by ring along tubularSegments
        const ringIndex = Math.floor(i / 11);
        const u = Math.max(0, Math.min(1, ringIndex / tubularSegments));
        const telemIdx = Math.min(
          result.telemetry.length - 1,
          Math.floor(u * result.telemetry.length)
        );
        const intensity = result.telemetry[telemIdx]?.localEnergyIntensity ?? 0.35;
        setEnergyColor(_color, intensity);
        vertexColors[i * 3] = _color.r;
        vertexColors[i * 3 + 1] = _color.g;
        vertexColors[i * 3 + 2] = _color.b;
      }
      tubeGeo.setAttribute('color', new THREE.BufferAttribute(vertexColors, 3));

      const tubeMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.3,
        metalness: 0.2,
      });
      const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
      tubeMesh.castShadow = !isHeadless;
      pathGroup.add(tubeMesh);

      // Subtle vertical elevation drop-curtain lines from path to ground for spatial clarity
      const dropPositions: number[] = [];
      const sampleCount = 36;
      for (let s = 0; s <= sampleCount; s++) {
        const u = s / sampleCount;
        const pt = activeFlightCurve.getPointAt(u);
        const gx = Math.max(0, Math.min(city.sizeX - 1, Math.round(pt.x + city.sizeX * 0.5 - 0.5)));
        const gz = Math.max(0, Math.min(city.sizeZ - 1, Math.round(pt.z + city.sizeZ * 0.5 - 0.5)));
        const groundY = (city.terrainHeight[gx + gz * city.sizeX] ?? 1) * Y_SCALE;
        dropPositions.push(pt.x, pt.y, pt.z, pt.x, groundY, pt.z);
      }
      const dropGeo = new THREE.BufferGeometry();
      dropGeo.setAttribute('position', new THREE.Float32BufferAttribute(dropPositions, 3));
      const dropMat = new THREE.LineBasicMaterial({
        color: 0x57534e,
        transparent: true,
        opacity: 0.22,
      });
      pathGroup.add(new THREE.LineSegments(dropGeo, dropMat));

      // If Compare All is active, render secondary comparison paths in distinct muted hues
      if (compareMode) {
        const compColors: Record<AlgorithmType, number> = {
          astar: 0x0d9488,
          aco: 0xd97706,
          qlearning: 0x4f46e5,
          coverage: 0x0284c7,
        };
        (['astar', 'aco', 'qlearning'] as AlgorithmType[]).forEach((alg) => {
          if (alg === result.algorithm) return;
          const other = comparisonResults[alg];
          if (!other || other.smoothedPath.length < 2) return;
          const otherPts = other.smoothedPath.map((p) => {
            const w = gridToWorld(p, city.sizeX, city.sizeZ);
            return new THREE.Vector3(w.x, w.y, w.z);
          });
          const otherCurve = new THREE.CatmullRomCurve3(otherPts, false, 'centripetal', 0.25);
          const otherGeo = new THREE.TubeGeometry(otherCurve, 64, 0.065, 6, false);
          const otherMat = new THREE.MeshBasicMaterial({
            color: compColors[alg],
            transparent: true,
            opacity: 0.5,
          });
          pathGroup.add(new THREE.Mesh(otherGeo, otherMat));
        });
      }

      // Algorithm Visualization Overlay:
      // 1. Explored Frontier Voxels Wave (subtle architectural octahedral/box markers)
      exploredVoxelList = result.exploredVoxels.slice(0, 650);
      if (exploredVoxelList.length > 0) {
        const voxGeo = new THREE.BoxGeometry(0.22, 0.22 * Y_SCALE, 0.22);
        const voxMat = new THREE.MeshBasicMaterial({
          color: result.algorithm === 'astar' ? 0x0d9488 : result.algorithm === 'aco' ? 0xd97706 : 0x6366f1,
          transparent: true,
          opacity: 0.11,
          depthWrite: false,
        });
        exploredInstMesh = new THREE.InstancedMesh(voxGeo, voxMat, exploredVoxelList.length);
        exploredInstMesh.frustumCulled = false;
        algoOverlayGroup.add(exploredInstMesh);
      }

      // 2. Pheromone Trails (ACO) or Policy Gradient Filaments (Q-Learning)
      if (result.pheromoneEdges.length > 0) {
        const edgePos: number[] = [];
        const edgeCol: number[] = [];
        for (const edge of result.pheromoneEdges) {
          const wFrom = gridToWorld(edge.from, city.sizeX, city.sizeZ);
          const wTo = gridToWorld(edge.to, city.sizeX, city.sizeZ);
          edgePos.push(wFrom.x, wFrom.y, wFrom.z, wTo.x, wTo.y, wTo.z);
          const s = edge.strength;
          edgeCol.push(0.88 * s, 0.52 * s, 0.12 * s, 0.95 * s, 0.62 * s, 0.18 * s);
        }
        const pGeo = new THREE.BufferGeometry();
        pGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3));
        pGeo.setAttribute('color', new THREE.Float32BufferAttribute(edgeCol, 3));
        const pMat = new THREE.LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.48,
          depthWrite: false,
        });
        algoOverlayGroup.add(new THREE.LineSegments(pGeo, pMat));
      }

      algoRevealStartTime = performance.now();
    };

    // Initial build
    const initSt = stateRef.current;
    rebuildCityMeshes(initSt.city);
    currentCitySeed = initSt.seed;
    updateBeacons(initSt.startPoint, initSt.endPoint, initSt.city);
    rebuildPathAndOverlays(
      initSt.currentResult,
      initSt.city,
      initSt.compareMode,
      initSt.comparisonResults
    );
    lastResultRef = initSt.currentResult;
    lastComparisonRef = initSt.comparisonResults;
    lastCompareMode = initSt.compareMode;

    // Pre-compile shaders once
    renderer.compile(scene, camera);

    // 9. Raycasting for 3D Start/Destination Point Clicking
    const raycaster = new THREE.Raycaster();
    const pointerNDC = new THREE.Vector2();

    // Horizontal ground plane fallback so clicks on sky / water / horizon
    // still resolve to the nearest city grid cell instead of doing nothing.
    const pickPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const planeHitPt = new THREE.Vector3();

    const resolvePickPoint = (clientX: number, clientY: number): { x: number; y: number; z: number } | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNDC, camera);

      // Prefer a direct hit on terrain or building meshes
      const hits = raycaster.intersectObjects(interactableMeshes, false);
      if (hits.length > 0) {
        return { x: hits[0].point.x, y: hits[0].point.y, z: hits[0].point.z };
      }
      // Fallback: project the ray onto the ground plane (y = 0)
      if (raycaster.ray.intersectPlane(pickPlane, planeHitPt)) {
        return { x: planeHitPt.x, y: planeHitPt.y, z: planeHitPt.z };
      }
      return null;
    };

    // Floating live X/Y/Z coordinate readout while a picking mode is active
    const pickHint = document.createElement('div');
    pickHint.style.cssText =
      'position:fixed;pointer-events:none;z-index:15;display:none;padding:2px 8px;border-radius:6px;' +
      'background:rgba(15,23,42,0.88);color:#ffffff;font:600 10px/1.6 var(--font-sans, sans-serif);' +
      'font-variant-numeric:tabular-nums;white-space:nowrap;letter-spacing:0.02em;';
    container.appendChild(pickHint);

    const updatePickHint = (e: PointerEvent) => {
      if (stateRef.current.pickingMode === 'none') {
        pickHint.style.display = 'none';
        return;
      }
      const wp = resolvePickPoint(e.clientX, e.clientY);
      const st = stateRef.current;
      if (!wp) {
        pickHint.style.display = 'none';
        return;
      }
      const gx = Math.max(0, Math.min(st.city.sizeX - 1, Math.round(wp.x + st.city.sizeX * 0.5 - 0.5)));
      const gy = Math.max(1, Math.min(st.city.sizeY - 1, Math.round(wp.y / Y_SCALE) + 1));
      const gz = Math.max(0, Math.min(st.city.sizeZ - 1, Math.round(wp.z + st.city.sizeZ * 0.5 - 0.5)));
      pickHint.textContent = `${st.pickingMode === 'start' ? 'Departure' : 'Arrival'}  X ${gx} · Y ${gy} · Z ${gz}`;
      pickHint.style.display = 'block';
      pickHint.style.left = `${e.clientX + 14}px`;
      pickHint.style.top = `${e.clientY + 14}px`;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
      isDragging = false;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) {
        isDragging = true;
      }
      updatePickHint(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (isDragging || e.button !== 0) return;

      const hitPt = resolvePickPoint(e.clientX, e.clientY);
      if (!hitPt) return;
      const st = stateRef.current;
      const gx = Math.max(0, Math.min(st.city.sizeX - 1, Math.round(hitPt.x + st.city.sizeX * 0.5 - 0.5)));
      const gz = Math.max(0, Math.min(st.city.sizeZ - 1, Math.round(hitPt.z + st.city.sizeZ * 0.5 - 0.5)));
      const gy = Math.max(2, Math.round(hitPt.y / Y_SCALE) + 1);
      st.setPointFromWorldClick({ x: gx, y: gy, z: gz });
    };

    const domElem = renderer.domElement;
    domElem.addEventListener('pointerdown', onPointerDown);
    domElem.addEventListener('pointermove', onPointerMove);
    domElem.addEventListener('pointerup', onPointerUp);

    // 10. Main Animation Loop (Lossless 60fps on GPU, throttled in Headless CPU software renderer)
    const clock = new THREE.Clock();
    let animFrameId = 0;
    let lastProgressSyncTime = 0;
    let localProgress = initSt.flightProgress;
    let introElapsed = 0;
    let lastHeadlessRender = 0;

    const animate = (nowMs: number) => {
      animFrameId = requestAnimationFrame(animate);

      if (isHeadless && nowMs - lastHeadlessRender < 250) {
        return;
      }
      lastHeadlessRender = nowMs;

      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.getElapsedTime();
      const st = stateRef.current;

      // Check if city seed changed
      if (st.seed !== currentCitySeed) {
        currentCitySeed = st.seed;
        rebuildCityMeshes(st.city);
      }

      // Update beacons
      updateBeacons(st.startPoint, st.endPoint, st.city);

      // Check if path result or compare mode changed
      if (
        st.currentResult !== lastResultRef ||
        st.compareMode !== lastCompareMode ||
        st.comparisonResults !== lastComparisonRef
      ) {
        const pathChanged = st.currentResult !== lastResultRef;
        lastResultRef = st.currentResult;
        lastCompareMode = st.compareMode;
        lastComparisonRef = st.comparisonResults;
        rebuildPathAndOverlays(
          st.currentResult,
          st.city,
          st.compareMode,
          st.comparisonResults
        );
        if (pathChanged) {
          localProgress = 0;
          droneRig.updateTrail(droneRig.root.position, true);
        }
      }

      // Toggle visibility of Wind and Algorithm overlays
      windLines.visible = st.showWindField;
      algoOverlayGroup.visible = st.showAlgorithmOverlay;

      // Animate expanding A* / ACO explored voxel wave
      if (exploredInstMesh && st.showAlgorithmOverlay && exploredVoxelList.length > 0) {
        const waveProgress = Math.min(1, (nowMs - algoRevealStartTime) / 1400);
        const visibleCount = Math.floor(exploredVoxelList.length * waveProgress);
        for (let i = 0; i < exploredVoxelList.length; i++) {
          if (i <= visibleCount) {
            const v = exploredVoxelList[i];
            const w = gridToWorld(v, st.city.sizeX, st.city.sizeZ);
            const pulse = 0.85 + 0.15 * Math.sin(elapsed * 3.0 - i * 0.02);
            _dummy.position.set(w.x, w.y, w.z);
            _dummy.scale.setScalar(pulse);
          } else {
            _dummy.position.set(0, -100, 0);
            _dummy.scale.setScalar(0.001);
          }
          _dummy.updateMatrix();
          exploredInstMesh.setMatrixAt(i, _dummy.matrix);
        }
        exploredInstMesh.instanceMatrix.needsUpdate = true;
      }

      // Animate 3D Wind Streamlines
      if (st.showWindField) {
        const posAttr = windGeo.getAttribute('position') as THREE.BufferAttribute;
        let ptr = 0;
        for (let i = 0; i < windStreamCount; i++) {
          const p = windParticles[i];
          const gx = p.x + st.city.sizeX * 0.5;
          const gy = p.y / Y_SCALE;
          const gz = p.z + st.city.sizeZ * 0.5;
          const wVec = getWindVectorAt(
            gx,
            gy,
            gz,
            st.city.sizeX,
            st.city.sizeY,
            st.city.sizeZ,
            st.wind,
            elapsed
          );
          const stepScale = 0.022 * p.speedMult;
          p.x += wVec.x * stepScale;
          p.y += wVec.y * stepScale * 0.3;
          p.z += wVec.z * stepScale;

          const halfX = st.city.sizeX * 0.48;
          const halfZ = st.city.sizeZ * 0.48;
          if (p.x > halfX) p.x = -halfX;
          if (p.x < -halfX) p.x = halfX;
          if (p.z > halfZ) p.z = -halfZ;
          if (p.z < -halfZ) p.z = halfZ;

          const tailLen = Math.max(0.18, st.wind.speed * 0.045);
          for (let s = 0; s < windSegs; s++) {
            const f0 = s / windSegs;
            const f1 = (s + 1) / windSegs;
            posAttr.setXYZ(
              ptr++,
              p.x - wVec.x * tailLen * f0,
              p.y - wVec.y * tailLen * f0,
              p.z - wVec.z * tailLen * f0
            );
            posAttr.setXYZ(
              ptr++,
              p.x - wVec.x * tailLen * f1,
              p.y - wVec.y * tailLen * f1,
              p.z - wVec.z * tailLen * f1
            );
          }
        }
        posAttr.needsUpdate = true;
      }

      // Advance Drone Flight Along Active Curve
      if (st.isPlaying) {
        const flightDuration = Math.max(8, st.currentResult.flightTimeSec * 0.38);
        localProgress += (dt * st.playbackSpeed) / flightDuration;
        if (localProgress >= 1.0) {
          localProgress = 0.0;
          droneRig.updateTrail(droneRig.root.position, true);
        }
        // Throttle store updates to ~12Hz so React UI stays ultra-snappy
        if (nowMs - lastProgressSyncTime > 80) {
          lastProgressSyncTime = nowMs;
          st.setFlightProgress(localProgress);
        }
      } else {
        localProgress = st.flightProgress;
      }

      if (activeFlightCurve) {
        const u = Math.max(0.001, Math.min(0.999, localProgress));
        const pos = activeFlightCurve.getPointAt(u, _vecA);
        const tangent = activeFlightCurve.getTangentAt(u, _vecB).normalize();
        const lookAheadU = Math.min(0.999, u + 0.025);
        const nextTangent = activeFlightCurve.getTangentAt(lookAheadU, _vecC).normalize();

        droneRig.root.position.copy(pos);

        // Smooth heading orientation along horizontal tangent
        const targetYaw = Math.atan2(tangent.x, tangent.z);
        // Compute banking roll angle from curvature (cross product of tangent and nextTangent)
        const turnRate = tangent.x * nextTangent.z - tangent.z * nextTangent.x;
        const targetRoll = THREE.MathUtils.clamp(turnRate * 4.5, -0.48, 0.48);
        // Pitch forward slightly during cruise & climb
        const targetPitch = THREE.MathUtils.clamp(0.14 - tangent.y * 0.32, -0.25, 0.32);

        const dampFactor = 1 - Math.exp(-10 * dt);
        // Smooth quaternion slerp for yaw
        const currentYaw = droneRig.root.rotation.y;
        let diffYaw = targetYaw - currentYaw;
        while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
        while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
        droneRig.root.rotation.y = currentYaw + diffYaw * dampFactor;

        droneRig.bodyTiltGroup.rotation.z = THREE.MathUtils.lerp(
          droneRig.bodyTiltGroup.rotation.z,
          targetRoll,
          dampFactor
        );
        droneRig.bodyTiltGroup.rotation.x = THREE.MathUtils.lerp(
          droneRig.bodyTiltGroup.rotation.x,
          targetPitch,
          dampFactor
        );

        // Spin quadcopter rotors at high speed
        for (let r = 0; r < droneRig.rotors.length; r++) {
          const dir = r % 2 === 0 ? 1 : -1;
          droneRig.rotors[r].rotation.y += dir * dt * 42;
        }

        // Update trail and ground contact shadow directly below drone
        droneRig.updateTrail(pos, false);
        const gx = Math.max(0, Math.min(st.city.sizeX - 1, Math.round(pos.x + st.city.sizeX * 0.5 - 0.5)));
        const gz = Math.max(0, Math.min(st.city.sizeZ - 1, Math.round(pos.z + st.city.sizeZ * 0.5 - 0.5)));
        const terrY = (st.city.terrainHeight[gx + gz * st.city.sizeX] ?? 1) * Y_SCALE;
        droneRig.contactShadow.position.set(pos.x, terrY + 0.02, pos.z);
        const heightAboveGround = Math.max(0.2, pos.y - terrY);
        const shadowScale = THREE.MathUtils.clamp(1.2 - heightAboveGround * 0.08, 0.45, 1.25);
        droneRig.contactShadow.scale.setScalar(shadowScale);

        // 11. Camera Choreography with Exponential Damping & Anti-Clip Raycasting
        const camDamp = 1 - Math.exp(-4.8 * dt);

        if (st.cameraMode === 'intro') {
          // While the logo splash is on screen (introHold), freeze the
          // flyover on its opening frame so it plays in full after the
          // splash fades.
          if (!st.introHold) {
            introElapsed += dt;
          }
          const angle = introElapsed * 0.32;
          const radius = 26 - Math.min(8, introElapsed * 0.9);
          _targetCamPos.set(
            Math.cos(angle) * radius,
            14.5 - Math.min(4.5, introElapsed * 0.45),
            Math.sin(angle) * radius
          );
          _targetLookAt.set(pos.x * 0.35, 3.2, pos.z * 0.35);
          camera.position.lerp(_targetCamPos, camDamp);
          controls.target.lerp(_targetLookAt, camDamp);

          // Automatically transition from Intro Flyover to smooth Chase Cam after 6.5 seconds
          if (introElapsed > 6.5) {
            st.setCameraMode('chase', false);
          }
        } else if (st.cameraMode === 'chase') {
          // Glide behind and slightly above the drone along its velocity tangent, framing drone in center viewport
          const backDist = 3.8;
          const upDist = 1.45;
          _targetCamPos.set(
            pos.x - tangent.x * backDist,
            Math.max(2.0, pos.y + upDist - tangent.y * 0.8),
            pos.z - tangent.z * backDist
          );

          // Anti-clipping raycast from drone toward desired camera offset against building meshes
          _rayDir.copy(_targetCamPos).sub(pos);
          const desiredDist = _rayDir.length();
          if (desiredDist > 0.1 && buildingObstacleMeshes.length > 0) {
            _rayDir.normalize();
            raycaster.set(pos, _rayDir);
            raycaster.far = desiredDist;
            const clipHits = raycaster.intersectObjects(buildingObstacleMeshes, false);
            if (clipHits.length > 0 && clipHits[0].distance < desiredDist) {
              const safeDist = Math.max(1.2, clipHits[0].distance - 0.55);
              _targetCamPos.copy(pos).addScaledVector(_rayDir, safeDist);
              _targetCamPos.y += 0.6; // Lift slightly over obstacle
            }
          }

          _targetLookAt.set(
            pos.x + tangent.x * 1.6,
            pos.y - 0.25 + tangent.y * 0.8,
            pos.z + tangent.z * 1.6
          );
          camera.position.lerp(_targetCamPos, camDamp);
          controls.target.lerp(_targetLookAt, camDamp);
        } else if (st.cameraMode === 'side') {
          // Architectural side elevation view perpendicular to velocity
          const perpX = -tangent.z;
          const perpZ = tangent.x;
          _targetCamPos.set(pos.x + perpX * 9.5, Math.max(4.5, pos.y + 2.8), pos.z + perpZ * 9.5);
          _targetLookAt.copy(pos);
          camera.position.lerp(_targetCamPos, camDamp);
          controls.target.lerp(_targetLookAt, camDamp);
        } else if (st.cameraMode === 'top') {
          // Planimetric overhead tracking view
          _targetCamPos.set(pos.x * 0.5, 34, pos.z * 0.5 + 4);
          _targetLookAt.set(pos.x * 0.5, 2, pos.z * 0.5);
          camera.position.lerp(_targetCamPos, camDamp);
          controls.target.lerp(_targetLookAt, camDamp);
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };

    animFrameId = requestAnimationFrame(animate);

    // Responsive Resize Handler
    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(animFrameId);
      window.removeEventListener('resize', onResize);
      domElem.removeEventListener('pointerdown', onPointerDown);
      domElem.removeEventListener('pointermove', onPointerMove);
      domElem.removeEventListener('pointerup', onPointerUp);
      pickHint.remove();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      droneRig.dispose();
      waterGeo.dispose();
      waterMat.dispose();
      plinthGeo.dispose();
      plinthMat.dispose();
      archTex.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={canvasMountRef}
      data-testid="aerial-webgl-canvas"
      className="fixed inset-0 w-screen h-screen overflow-hidden cursor-grab active:cursor-grabbing"
    />
  );
};
