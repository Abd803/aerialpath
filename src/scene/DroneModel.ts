import * as THREE from 'three';

export interface ProceduralDroneRig {
  root: THREE.Group;
  bodyTiltGroup: THREE.Group;
  rotors: THREE.Object3D[];
  contactShadow: THREE.Mesh;
  trailLine: THREE.Line;
  updateTrail: (currentPos: THREE.Vector3, reset?: boolean) => void;
  dispose: () => void;
}

/**
 * Generates a soft radial gradient CanvasTexture for the drone's ground contact shadow.
 */
function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
    grad.addColorStop(0, 'rgba(20, 18, 15, 0.55)');
    grad.addColorStop(0.5, 'rgba(20, 18, 15, 0.22)');
    grad.addColorStop(1, 'rgba(20, 18, 15, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a multi-part procedural quadcopter (11 distinct architectural/mechanical sub-parts)
 * with varied PBR roughness/metalness, spinning rotors, downward navigation light,
 * fading flight trail, and ground contact shadow.
 */
export function createProceduralDrone(): ProceduralDroneRig {
  const root = new THREE.Group();
  const bodyTiltGroup = new THREE.Group();
  root.add(bodyTiltGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  // Materials with deliberate >= 0.25 roughness contrast across adjacent parts
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x262624,
    roughness: 0.72,
    metalness: 0.22,
  });
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x141413,
    roughness: 0.14,
    metalness: 0.85,
    clearcoat: 1.0,
    clearcoatRoughness: 0.1,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0xd6d3cd,
    roughness: 0.26,
    metalness: 0.88,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xd97706, // Warm amber/terracotta accent
    roughness: 0.38,
    metalness: 0.3,
    emissive: 0xd97706,
    emissiveIntensity: 0.35,
  });
  const rotorBladeMat = new THREE.MeshStandardMaterial({
    color: 0x1c1917,
    roughness: 0.35,
    metalness: 0.55,
  });
  const rotorBlurMat = new THREE.MeshBasicMaterial({
    color: 0xe7e5e4,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  materials.push(hullMat, canopyMat, titaniumMat, accentMat, rotorBladeMat, rotorBlurMat);

  // 1. Primary Silhouette: Extruded beveled aerodynamic central fuselage
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 0.38);
  hullShape.lineTo(0.22, 0.18);
  hullShape.lineTo(0.24, -0.24);
  hullShape.lineTo(0.14, -0.40);
  hullShape.lineTo(-0.14, -0.40);
  hullShape.lineTo(-0.24, -0.24);
  hullShape.lineTo(-0.22, 0.18);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    steps: 1,
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 3,
  });
  hullGeo.rotateX(Math.PI * 0.5);
  hullGeo.translate(0, 0.07, 0);
  geometries.push(hullGeo);

  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.castShadow = true;
  bodyTiltGroup.add(hullMesh);

  // 2. Secondary Read: Glossy sensor canopy dome on top
  const canopyGeo = new THREE.SphereGeometry(0.17, 24, 16);
  canopyGeo.scale(1.0, 0.45, 1.55);
  canopyGeo.translate(0, 0.11, 0.03);
  geometries.push(canopyGeo);

  const canopyMesh = new THREE.Mesh(canopyGeo, canopyMat);
  bodyTiltGroup.add(canopyMesh);

  // 3. Underslung LiPo Battery Pack + Accent Trim
  const batteryGeo = new THREE.BoxGeometry(0.24, 0.09, 0.42);
  geometries.push(batteryGeo);
  const batteryMesh = new THREE.Mesh(batteryGeo, titaniumMat);
  batteryMesh.position.set(0, -0.05, -0.02);
  bodyTiltGroup.add(batteryMesh);

  const trimGeo = new THREE.BoxGeometry(0.26, 0.025, 0.36);
  geometries.push(trimGeo);
  const trimMesh = new THREE.Mesh(trimGeo, accentMat);
  trimMesh.position.set(0, 0.02, 0.0);
  bodyTiltGroup.add(trimMesh);

  // 4. LatheGeometry Gimbal Camera Turret at nose
  const lathePts = [
    new THREE.Vector2(0.0, -0.06),
    new THREE.Vector2(0.055, -0.05),
    new THREE.Vector2(0.065, 0.0),
    new THREE.Vector2(0.05, 0.05),
    new THREE.Vector2(0.0, 0.06),
  ];
  const gimbalGeo = new THREE.LatheGeometry(lathePts, 20);
  geometries.push(gimbalGeo);
  const gimbalMesh = new THREE.Mesh(gimbalGeo, titaniumMat);
  gimbalMesh.position.set(0, -0.06, 0.28);
  bodyTiltGroup.add(gimbalMesh);

  // 5. Landing Skids (Left & Right tubular struts)
  const skidGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.56, 8);
  skidGeo.rotateX(Math.PI * 0.5);
  geometries.push(skidGeo);
  for (const side of [-1, 1]) {
    const skid = new THREE.Mesh(skidGeo, hullMat);
    skid.position.set(side * 0.19, -0.14, 0);
    bodyTiltGroup.add(skid);
  }

  // 6-9. Four Swept Carbon Rotor Arms + Motor Bells + Shrouds + Spinning Blades
  const armPositions: [number, number, number][] = [
    [0.42, 0.04, 0.38],   // Front-Right
    [-0.42, 0.04, 0.38],  // Front-Left
    [0.42, 0.04, -0.38],  // Rear-Right
    [-0.42, 0.04, -0.38], // Rear-Left
  ];

  const armGeo = new THREE.CylinderGeometry(0.022, 0.028, 0.52, 10);
  const motorBellGeo = new THREE.CylinderGeometry(0.06, 0.065, 0.08, 16);
  const shroudGeo = new THREE.TorusGeometry(0.25, 0.016, 8, 28);
  shroudGeo.rotateX(Math.PI * 0.5);
  const bladeGeo = new THREE.BoxGeometry(0.44, 0.008, 0.042);
  const blurDiscGeo = new THREE.CircleGeometry(0.23, 24);
  blurDiscGeo.rotateX(-Math.PI * 0.5);

  geometries.push(armGeo, motorBellGeo, shroudGeo, bladeGeo, blurDiscGeo);

  const rotors: THREE.Object3D[] = [];

  armPositions.forEach(([rx, ry, rz]) => {
    // Swept arm from fuselage to motor mount
    const arm = new THREE.Mesh(armGeo, hullMat);
    arm.position.set(rx * 0.55, ry * 0.5, rz * 0.55);
    arm.lookAt(new THREE.Vector3(rx, ry, rz));
    arm.rotateX(Math.PI * 0.5);
    bodyTiltGroup.add(arm);

    // Machined motor bell
    const bell = new THREE.Mesh(motorBellGeo, titaniumMat);
    bell.position.set(rx, ry + 0.02, rz);
    bodyTiltGroup.add(bell);

    // Protective outer rotor shroud ring
    const shroud = new THREE.Mesh(shroudGeo, hullMat);
    shroud.position.set(rx, ry + 0.04, rz);
    bodyTiltGroup.add(shroud);

    // Spinning rotor assembly
    const rotorHub = new THREE.Group();
    rotorHub.position.set(rx, ry + 0.065, rz);

    const blade1 = new THREE.Mesh(bladeGeo, rotorBladeMat);
    const blade2 = new THREE.Mesh(bladeGeo, rotorBladeMat);
    blade2.rotation.y = Math.PI * 0.5;
    const blurDisc = new THREE.Mesh(blurDiscGeo, rotorBlurMat);
    blurDisc.position.y = 0.005;

    rotorHub.add(blade1, blade2, blurDisc);
    bodyTiltGroup.add(rotorHub);
    rotors.push(rotorHub);
  });

  // 10. Soft downward illumination light
  const droneLight = new THREE.PointLight(0xfbbf24, 1.4, 6.5, 1.8);
  droneLight.position.set(0, -0.18, 0);
  bodyTiltGroup.add(droneLight);

  // 11. Contact shadow disc projected onto terrain/rooftop below drone
  const shadowTex = createContactShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(1.7, 1.7);
  shadowGeo.rotateX(-Math.PI * 0.5);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  geometries.push(shadowGeo);
  materials.push(shadowMat);
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);

  // 12. Fading 3D trajectory trail line
  const maxTrailPts = 90;
  const trailPositions = new Float32Array(maxTrailPts * 3);
  const trailColors = new Float32Array(maxTrailPts * 3);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
  geometries.push(trailGeo);

  const trailMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
  });
  materials.push(trailMat);

  const trailLine = new THREE.Line(trailGeo, trailMat);
  trailLine.frustumCulled = false;

  const history: THREE.Vector3[] = [];
  const updateTrail = (currentPos: THREE.Vector3, reset = false) => {
    if (reset) {
      history.length = 0;
    }
    if (history.length === 0 || history[0].distanceToSquared(currentPos) > 0.02) {
      history.unshift(currentPos.clone());
      if (history.length > maxTrailPts) history.pop();
    }

    const posAttr = trailGeo.getAttribute('position') as THREE.BufferAttribute;
    const colAttr = trailGeo.getAttribute('color') as THREE.BufferAttribute;
    const len = history.length;

    for (let i = 0; i < maxTrailPts; i++) {
      const pt = history[Math.min(i, Math.max(0, len - 1))] || currentPos;
      posAttr.setXYZ(i, pt.x, pt.y, pt.z);
      const fade = len > 1 ? Math.max(0, 1 - i / len) : 0;
      // Warm amber-gold fading into soft alabaster
      colAttr.setXYZ(i, 0.92 * fade, 0.52 * fade, 0.12 * fade);
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    shadowTex.dispose();
  };

  return {
    root,
    bodyTiltGroup,
    rotors,
    contactShadow,
    trailLine,
    updateTrail,
    dispose,
  };
}
