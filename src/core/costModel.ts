import { voxelIndex, inBounds } from './cityGenerator.ts';
import { DEFAULT_DRONE } from './types.ts';
import type { CostWeights, DroneSpec, PathStepTelemetry, Vec3, WindConfig } from './types.ts';

export const CELL_HORIZONTAL_M = 12.0; // 1 grid X/Z cell = 12 meters
export const CELL_VERTICAL_M = 6.0;    // 1 grid Y cell = 6 meters
export const DRONE_MASS_KG = 2.4;      // 2.4 kg quadcopter
export const GRAVITY = 9.81;
export const NOMINAL_CRUISE_MPS = 11.5;

/**
 * Computes the local 3D wind vector (in m/s) at a given grid coordinate (x, y, z) and time offset.
 * Includes altitude wind shear (stronger winds aloft) and gentle spatial vortex variation.
 */
export function getWindVectorAt(
  x: number,
  y: number,
  z: number,
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  wind: WindConfig,
  timePhase: number = 0
): Vec3 {
  const rad = (wind.directionDeg * Math.PI) / 180;
  // Altitude wind shear profile (power-law boundary layer)
  const normY = Math.max(0.05, Math.min(1.0, y / Math.max(1, sizeY)));
  const shearFactor = 0.55 + 0.72 * Math.pow(normY, 0.6);

  // Subtle spatial swirl from urban canyon wake
  const swirlAngle =
    wind.turbulence *
    0.28 *
    Math.sin((x / Math.max(1, sizeX)) * Math.PI * 2.0 + timePhase * 0.4) *
    Math.cos((z / Math.max(1, sizeZ)) * Math.PI * 2.0 - timePhase * 0.3);

  const effectiveAngle = rad + swirlAngle;
  const speed = wind.speed * shearFactor;

  return {
    x: Math.sin(effectiveAngle) * speed,
    y: wind.turbulence * 0.35 * Math.sin((x + z) * 0.25 + timePhase),
    z: Math.cos(effectiveAngle) * speed,
  };
}

export interface StepMetrics {
  distanceM: number;
  energyWh: number;
  instantPowerW: number;
  flightTimeSec: number;
  headwindMpS: number;
  turnAngleDeg: number;
  risk: number;
  weightedCost: number;
}

/**
 * Shared cost & physical energy function used identically by A*, ACO, and Q-Learning.
 */
export function evaluateStepCost(
  from: Vec3,
  to: Vec3,
  prevFrom: Vec3 | null,
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  riskField: Float32Array,
  wind: WindConfig,
  weights: CostWeights,
  drone: DroneSpec = DEFAULT_DRONE
): StepMetrics {
  // Induced + profile hover baseline power scales with (mass)^(3/2) —
  // disk actuator theory for geometrically similar multirotors.
  const hoverPowerW = 195.0 * Math.pow(Math.max(0.2, drone.massKg / 2.4), 1.5);

  const dxM = (to.x - from.x) * CELL_HORIZONTAL_M;
  const dyM = (to.y - from.y) * CELL_VERTICAL_M;
  const dzM = (to.z - from.z) * CELL_HORIZONTAL_M;

  const distanceM = Math.hypot(dxM, dyM, dzM);
  if (distanceM < 1e-5) {
    return {
      distanceM: 0,
      energyWh: 0,
      instantPowerW: hoverPowerW,
      flightTimeSec: 0,
      headwindMpS: 0,
      turnAngleDeg: 0,
      risk: 0,
      weightedCost: 0,
    };
  }

  // Unit direction vector of drone movement
  const ux = dxM / distanceM;
  const uy = dyM / distanceM;
  const uz = dzM / distanceM;

  // Turn angle calculation (banking penalty)
  let turnAngleDeg = 0;
  let turnPenaltyFactor = 0;
  if (prevFrom) {
    const pdx = (from.x - prevFrom.x) * CELL_HORIZONTAL_M;
    const pdy = (from.y - prevFrom.y) * CELL_VERTICAL_M;
    const pdz = (from.z - prevFrom.z) * CELL_HORIZONTAL_M;
    const pLen = Math.hypot(pdx, pdy, pdz);
    if (pLen > 1e-4) {
      const dot = Math.max(-1, Math.min(1, (pdx * dxM + pdy * dyM + pdz * dzM) / (pLen * distanceM)));
      const angleRad = Math.acos(dot);
      turnAngleDeg = (angleRad * 180) / Math.PI;
      // Sharp turns require braking and re-accelerating
      turnPenaltyFactor = Math.pow(angleRad / Math.PI, 1.35);
    }
  }

  // Local wind at midpoint
  const midX = (from.x + to.x) * 0.5;
  const midY = (from.y + to.y) * 0.5;
  const midZ = (from.z + to.z) * 0.5;
  const windVec = getWindVectorAt(midX, midY, midZ, sizeX, sizeY, sizeZ, wind);

  // Tail/headwind projection along travel direction:
  // Positive tailwindDot means wind blows with the drone; negative means headwind.
  const tailwindDot = windVec.x * ux + windVec.y * uy + windVec.z * uz;
  const headwindMpS = -tailwindDot;

  // Effective ground speed (clamped so drone always makes forward progress against strong headwinds)
  const climbSlowdown = dyM > 0 ? 0.85 : dyM < 0 ? 0.95 : 1.0;
  const turnSlowdown = 1.0 - 0.28 * turnPenaltyFactor;
  const effectiveGroundSpeed = Math.max(
    4.2,
    Math.min(17.5, (drone.cruiseMps * climbSlowdown * turnSlowdown) + tailwindDot * 0.38)
  );

  const flightTimeSec = distanceM / effectiveGroundSpeed;

  // Airspeed vector = Ground velocity - Wind velocity
  const vxGround = ux * effectiveGroundSpeed;
  const vyGround = uy * effectiveGroundSpeed;
  const vzGround = uz * effectiveGroundSpeed;

  const vxAir = vxGround - windVec.x;
  const vyAir = vyGround - windVec.y;
  const vzAir = vzGround - windVec.z;
  const airspeedSq = vxAir * vxAir + vyAir * vyAir + vzAir * vzAir;

  // Physical Power Model (Watts):
  // 1. Induced + Profile hover baseline power: ~195 W at 2.4 kg (scaled above)
  // (hoverPowerW computed at function entry)
  // 2. Parasitic aerodynamic drag power: proportional to airspeed^2
  const dragPowerW = drone.dragFactor * airspeedSq;
  // 3. Potential energy climb/descent power:
  // Climbing requires m * g * vz / motor_efficiency (~0.68)
  // Descending reduces rotor thrust power by ~45% of potential rate
  let verticalPowerW = 0;
  if (dyM > 0) {
    const climbRate = dyM / flightTimeSec;
    verticalPowerW = (drone.massKg * GRAVITY * climbRate) / 0.64;
  } else if (dyM < 0) {
    const descentRate = Math.abs(dyM) / flightTimeSec;
    verticalPowerW = -Math.min(75.0, drone.massKg * GRAVITY * descentRate * 0.42);
  }
  // 4. Banking / angular momentum maneuver power — proportional to inertia (~mass)
  const turnPowerW = 48.0 * drone.massKg * turnPenaltyFactor;

  const instantPowerW = Math.max(95.0, hoverPowerW + dragPowerW + verticalPowerW + turnPowerW);
  const energyWh = (instantPowerW * flightTimeSec) / 3600.0;

  // Risk lookup at destination and midpoint
  const ix = Math.max(0, Math.min(sizeX - 1, Math.round(to.x)));
  const iy = Math.max(0, Math.min(sizeY - 1, Math.round(to.y)));
  const iz = Math.max(0, Math.min(sizeZ - 1, Math.round(to.z)));
  const mx = Math.max(0, Math.min(sizeX - 1, Math.round(midX)));
  const my = Math.max(0, Math.min(sizeY - 1, Math.round(midY)));
  const mz = Math.max(0, Math.min(sizeZ - 1, Math.round(midZ)));

  const rTo = inBounds(ix, iy, iz, sizeX, sizeY, sizeZ)
    ? riskField[voxelIndex(ix, iy, iz, sizeX, sizeY, sizeZ)]
    : 0.5;
  const rMid = inBounds(mx, my, mz, sizeX, sizeY, sizeZ)
    ? riskField[voxelIndex(mx, my, mz, sizeX, sizeY, sizeZ)]
    : 0.5;
  const risk = Math.max(rTo, rMid);

  // Normalized dimensionless terms so weights [0..2] balance intuitively:
  // 1 grid step ~ 12m distance, ~0.09 Wh energy, risk in [0..1]
  const normDist = distanceM / CELL_HORIZONTAL_M;
  const normEnergy = energyWh / 0.085;
  const normRisk = risk * 2.4 * normDist;

  const weightedCost =
    weights.distance * normDist +
    weights.energy * normEnergy +
    weights.risk * normRisk;

  return {
    distanceM,
    energyWh,
    instantPowerW,
    flightTimeSec,
    headwindMpS,
    turnAngleDeg,
    risk,
    weightedCost,
  };
}

/**
 * Converts a grid coordinate to centered 3D world coordinates for rendering.
 */
export function gridToWorld(pt: Vec3, sizeX: number, sizeZ: number): Vec3 {
  return {
    x: pt.x - sizeX * 0.5 + 0.5,
    y: pt.y * (CELL_VERTICAL_M / CELL_HORIZONTAL_M),
    z: pt.z - sizeZ * 0.5 + 0.5,
  };
}

/**
 * Evaluates an entire sequence of 3D path points and produces rich telemetry for the UI and 3D tube shader.
 */
export function buildPathTelemetry(
  pathPoints: Vec3[],
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  terrainHeight: Uint8Array,
  riskField: Float32Array,
  wind: WindConfig,
  weights: CostWeights,
  batteryLimitWh: number,
  drone: DroneSpec = DEFAULT_DRONE
): {
  telemetry: PathStepTelemetry[];
  totalDistanceM: number;
  totalEnergyWh: number;
  totalCost: number;
  averageRisk: number;
  flightTimeSec: number;
  batteryRemainingPct: number;
  batteryExceeded: boolean;
} {
  if (pathPoints.length === 0) {
    return {
      telemetry: [],
      totalDistanceM: 0,
      totalEnergyWh: 0,
      totalCost: 0,
      averageRisk: 0,
      flightTimeSec: 0,
      batteryRemainingPct: 100,
      batteryExceeded: false,
    };
  }

  const hoverPowerW = 195.0 * Math.pow(Math.max(0.2, drone.massKg / 2.4), 1.5);

  const telemetry: PathStepTelemetry[] = [];
  let cumulativeDistanceM = 0;
  let cumulativeEnergyWh = 0;
  let totalCost = 0;
  let riskSum = 0;
  let elapsedTimeSec = 0;

  const rawRates: number[] = [0]; // Wh per meter for local intensity normalization

  for (let i = 0; i < pathPoints.length; i++) {
    const pt = pathPoints[i];
    const tx = Math.max(0, Math.min(sizeX - 1, Math.round(pt.x)));
    const tz = Math.max(0, Math.min(sizeZ - 1, Math.round(pt.z)));
    const terrCells = terrainHeight[tx + tz * sizeX] ?? 1;
    const altitudeM = pt.y * CELL_VERTICAL_M;
    const terrainClearanceM = Math.max(0, (pt.y - terrCells) * CELL_VERTICAL_M);

    if (i === 0) {
      const idx = voxelIndex(
        tx,
        Math.max(0, Math.min(sizeY - 1, Math.round(pt.y))),
        tz,
        sizeX,
        sizeY,
        sizeZ
      );
      const r0 = riskField[idx] ?? 0;
      telemetry.push({
        index: 0,
        point: pt,
        worldPos: gridToWorld(pt, sizeX, sizeZ),
        segmentDistanceM: 0,
        cumulativeDistanceM: 0,
        segmentEnergyWh: 0,
        cumulativeEnergyWh: 0,
        instantPowerW: hoverPowerW,
        localEnergyIntensity: 0.25,
        altitudeM,
        terrainClearanceM,
        headwindMpS: 0,
        turnAngleDeg: 0,
        riskLevel: r0,
        batteryRemainingPct: 100,
        elapsedTimeSec: 0,
      });
      continue;
    }

    const prev = pathPoints[i - 1];
    const prevPrev = i >= 2 ? pathPoints[i - 2] : null;
    const step = evaluateStepCost(prev, pt, prevPrev, sizeX, sizeY, sizeZ, riskField, wind, weights, drone);

    cumulativeDistanceM += step.distanceM;
    cumulativeEnergyWh += step.energyWh;
    totalCost += step.weightedCost;
    riskSum += step.risk;
    elapsedTimeSec += step.flightTimeSec;

    const rateWhPerM = step.distanceM > 0.01 ? step.energyWh / step.distanceM : 0.007;
    rawRates.push(rateWhPerM);

    const remainingPct = Math.max(0, Math.min(100, (1 - cumulativeEnergyWh / Math.max(0.1, batteryLimitWh)) * 100));

    telemetry.push({
      index: i,
      point: pt,
      worldPos: gridToWorld(pt, sizeX, sizeZ),
      segmentDistanceM: step.distanceM,
      cumulativeDistanceM,
      segmentEnergyWh: step.energyWh,
      cumulativeEnergyWh,
      instantPowerW: step.instantPowerW,
      localEnergyIntensity: 0.3, // filled below
      altitudeM,
      terrainClearanceM,
      headwindMpS: step.headwindMpS,
      turnAngleDeg: step.turnAngleDeg,
      riskLevel: step.risk,
      batteryRemainingPct: remainingPct,
      elapsedTimeSec,
    });
  }

  // Normalize localEnergyIntensity across [0..1] for smooth tube color mapping
  for (let i = 0; i < telemetry.length; i++) {
    const rate = i === 0 ? (rawRates[1] ?? 0.007) : rawRates[i];
    // Typical rate is between 0.0045 Wh/m (tailwind glide) and 0.0145 Wh/m (steep headwind climb)
    const norm = Math.max(0, Math.min(1, (rate - 0.0042) / 0.0105));
    telemetry[i].localEnergyIntensity = norm;
  }

  const batteryRemainingPct = Math.max(
    0,
    Math.min(100, (1 - cumulativeEnergyWh / Math.max(0.1, batteryLimitWh)) * 100)
  );

  return {
    telemetry,
    totalDistanceM: cumulativeDistanceM,
    totalEnergyWh: cumulativeEnergyWh,
    totalCost,
    averageRisk: pathPoints.length > 1 ? riskSum / (pathPoints.length - 1) : 0,
    flightTimeSec: elapsedTimeSec,
    batteryRemainingPct,
    batteryExceeded: cumulativeEnergyWh > batteryLimitWh,
  };
}
