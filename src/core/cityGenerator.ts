import type { BuildingDescriptor, CityGridData, CityPresetRoute, DistrictType, Vec3 } from './types.ts';

/**
 * Deterministic Mulberry32 PRNG
 */
export function createPRNG(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 2D smooth value noise for terrain and district layout
 */
function hash2D(x: number, z: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);

  const n00 = hash2D(ix, iz, seed);
  const n10 = hash2D(ix + 1, iz, seed);
  const n01 = hash2D(ix, iz + 1, seed);
  const n11 = hash2D(ix + 1, iz + 1, seed);

  const nx0 = n00 * (1 - u) + n10 * u;
  const nx1 = n01 * (1 - u) + n11 * u;
  return nx0 * (1 - v) + nx1 * v;
}

export function fbm2D(x: number, z: number, seed: number): number {
  let total = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 3; i++) {
    total += smoothNoise2D(x * freq, z * freq, seed + i * 101) * amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return total;
}

export function voxelIndex(x: number, y: number, z: number, sizeX: number, sizeY: number, sizeZ: number): number {
  return x + z * sizeX + y * sizeX * sizeZ;
}

export function inBounds(x: number, y: number, z: number, sizeX: number, sizeY: number, sizeZ: number): boolean {
  return x >= 0 && x < sizeX && y >= 0 && y < sizeY && z >= 0 && z < sizeZ;
}

/**
 * Finds the nearest unobstructed air voxel above terrain or a rooftop near (targetX, targetZ)
 */
export function findSafeAirPoint(
  obstacles: Uint8Array,
  terrainHeight: Uint8Array,
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  prefX: number,
  prefY: number,
  prefZ: number
): Vec3 {
  const cx = Math.max(2, Math.min(sizeX - 3, Math.round(prefX)));
  const cz = Math.max(2, Math.min(sizeZ - 3, Math.round(prefZ)));
  const cy = Math.max(2, Math.min(sizeY - 3, Math.round(prefY)));

  // First check exact preferred voxel and vertical column above it
  for (let y = cy; y < sizeY - 1; y++) {
    const idx = voxelIndex(cx, y, cz, sizeX, sizeY, sizeZ);
    if (obstacles[idx] === 0) {
      return { x: cx, y, z: cz };
    }
  }

  // Spiral search outward for a clear voxel at or above terrain + 1
  for (let r = 1; r < Math.max(sizeX, sizeZ); r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 2 || nx >= sizeX - 2 || nz < 2 || nz >= sizeZ - 2) continue;
        const th = terrainHeight[nx + nz * sizeX];
        const startY = Math.max(th + 1, cy);
        for (let y = startY; y < sizeY - 1; y++) {
          const idx = voxelIndex(nx, y, nz, sizeX, sizeY, sizeZ);
          if (obstacles[idx] === 0) {
            return { x: nx, y, z: nz };
          }
        }
      }
    }
  }

  return { x: cx, y: sizeY - 2, z: cz };
}

/**
 * Generates a seeded procedural 3D city on a voxel grid.
 * The exact same obstacle grid drives both the 3D rendering and the pathfinding algorithms.
 */
export function generateCityGrid(
  seed: number = 4208,
  sizeX: number = 44,
  sizeY: number = 22,
  sizeZ: number = 44
): CityGridData {
  const rand = createPRNG(seed);
  const totalVoxels = sizeX * sizeY * sizeZ;
  const obstacles = new Uint8Array(totalVoxels);
  const terrainHeight = new Uint8Array(sizeX * sizeZ);
  const districtMap = new Uint8Array(sizeX * sizeZ);
  const riskField = new Float32Array(totalVoxels);
  const buildings: BuildingDescriptor[] = [];

  const centerX = sizeX * 0.5;
  const centerZ = sizeZ * 0.5;

  // 1. Generate terrain heights, river canal, and districts
  for (let z = 0; z < sizeZ; z++) {
    for (let x = 0; x < sizeX; x++) {
      const nx = x / sizeX;
      const nz = z / sizeZ;

      // Meandering canal through the city
      const canalCenterX = sizeX * (0.28 + 0.14 * Math.sin(nz * Math.PI * 1.8 + (seed % 7)));
      const distToCanal = Math.abs(x - canalCenterX);

      // Gentle hill toward the north-east terrace
      const hill = fbm2D(nx * 3.2, nz * 3.2, seed);
      const slope = Math.max(0, (nx - 0.55) * 2.5 + (0.45 - nz) * 2.0);

      let th = 1;
      if (distToCanal < 2.2) {
        th = 1; // Canal / water level
      } else {
        th = Math.max(1, Math.min(4, Math.round(1 + hill * 2.1 + slope * 1.1)));
      }

      const cellIdx = x + z * sizeX;
      terrainHeight[cellIdx] = th;

      // Mark terrain voxels as occupied (0 .. th - 1)
      for (let y = 0; y < th; y++) {
        obstacles[voxelIndex(x, y, z, sizeX, sizeY, sizeZ)] = 1;
      }

      // Assign districts:
      // 0 = park/canal, 1 = financial core, 2 = tech campus, 3 = residential terrace, 4 = harbor
      const distCenter = Math.hypot(x - centerX * 1.05, z - centerZ * 0.95) / (sizeX * 0.5);
      let districtId = 3;
      if (distToCanal < 3.2) {
        districtId = 0; // Waterfront park / canal promenade
      } else if (distCenter < 0.36) {
        districtId = 1; // Financial core (high-rise towers)
      } else if (x < centerX * 0.65 && z > centerZ * 1.05) {
        districtId = 4; // Harbor & industrial logistics
      } else if (x > centerX * 0.9 && z > centerZ * 0.85) {
        districtId = 2; // Tech campus
      } else {
        districtId = 3; // Residential terrace
      }
      districtMap[cellIdx] = districtId;
    }
  }

  // 2. Carve arterial avenues and cross streets (every 5-6 cells)
  const occupiedFootprint = new Uint8Array(sizeX * sizeZ);
  for (let z = 0; z < sizeZ; z++) {
    for (let x = 0; x < sizeX; x++) {
      const idx = x + z * sizeX;
      const isBorder = x < 2 || x >= sizeX - 2 || z < 2 || z >= sizeZ - 2;
      const isMajorAveX = Math.abs(x - Math.round(centerX)) <= 1;
      const isMajorAveZ = Math.abs(z - Math.round(centerZ)) <= 1;
      const isStreetGrid = x % 6 === 0 || z % 6 === 0;
      if (isBorder || isMajorAveX || isMajorAveZ || isStreetGrid || districtMap[idx] === 0) {
        occupiedFootprint[idx] = 1;
      }
    }
  }

  // 3. Place procedural buildings aligned to city blocks
  let buildingId = 1;
  for (let z = 2; z < sizeZ - 4; z++) {
    for (let x = 2; x < sizeX - 4; x++) {
      const cellIdx = x + z * sizeX;
      if (occupiedFootprint[cellIdx] !== 0) continue;

      const dId = districtMap[cellIdx];
      if (dId === 0) continue;

      // Determine building footprint (width x depth in cells, 2..4)
      const maxW = dId === 1 ? 3 : dId === 2 ? 4 : 3;
      const maxD = dId === 1 ? 3 : dId === 4 ? 4 : 3;
      const prefW = 2 + Math.floor(rand() * (maxW - 1));
      const prefD = 2 + Math.floor(rand() * (maxD - 1));

      let w = 1;
      let d = 1;
      // Expand width & depth while footprint is free and terrain is flat enough
      const baseTerr = terrainHeight[cellIdx];
      outerW: for (let testW = 1; testW <= prefW; testW++) {
        if (x + testW >= sizeX - 2) break;
        for (let dz = 0; dz < d; dz++) {
          const checkIdx = (x + testW - 1) + (z + dz) * sizeX;
          if (occupiedFootprint[checkIdx] !== 0 || terrainHeight[checkIdx] !== baseTerr) {
            break outerW;
          }
        }
        w = testW;
      }

      outerD: for (let testD = 1; testD <= prefD; testD++) {
        if (z + testD >= sizeZ - 2) break;
        for (let dx = 0; dx < w; dx++) {
          const checkIdx = (x + dx) + (z + testD - 1) * sizeX;
          if (occupiedFootprint[checkIdx] !== 0 || terrainHeight[checkIdx] !== baseTerr) {
            break outerD;
          }
        }
        d = testD;
      }

      // Small chance of open plaza / pocket courtyard
      if (rand() < 0.14) {
        occupiedFootprint[cellIdx] = 1;
        continue;
      }

      // Determine height based on district
      let height = 4;
      let district: DistrictType = 'residential';
      let style: BuildingDescriptor['style'] = 'terrace';

      if (dId === 1) {
        district = 'financial';
        const distFactor = 1 - Math.min(1, Math.hypot(x - centerX, z - centerZ) / (sizeX * 0.38));
        const maxTowerH = Math.max(8, sizeY - baseTerr - 3);
        height = Math.min(
          maxTowerH,
          Math.max(7, Math.round(8 + distFactor * (maxTowerH - 8) * (0.65 + 0.35 * rand())))
        );
        style = rand() > 0.45 ? 'stepped' : 'tower';
      } else if (dId === 2) {
        district = 'tech';
        height = Math.min(sizeY - baseTerr - 5, Math.max(4, Math.round(4 + rand() * 6)));
        style = 'podium';
      } else if (dId === 4) {
        district = 'harbor';
        height = Math.max(2, Math.round(2 + rand() * 3));
        style = 'warehouse';
      } else {
        district = 'residential';
        height = Math.min(sizeY - baseTerr - 6, Math.max(3, Math.round(3 + rand() * 5)));
        style = 'terrace';
      }

      const hasHelipad = district === 'financial' && w >= 2 && d >= 2 && height >= 10 && rand() > 0.55;
      const hasSpire = !hasHelipad && district === 'financial' && height >= 12 && rand() > 0.5;

      // Mark footprint as used (plus 1-cell breathing alley on south/east if possible)
      for (let dz = 0; dz < d; dz++) {
        for (let dx = 0; dx < w; dx++) {
          occupiedFootprint[(x + dx) + (z + dz) * sizeX] = 1;
          for (let y = baseTerr; y < Math.min(sizeY, baseTerr + height); y++) {
            obstacles[voxelIndex(x + dx, y, z + dz, sizeX, sizeY, sizeZ)] = 1;
          }
        }
      }

      // If building has a spire, mark the center column 1 voxel higher so drone also avoids spire
      if (hasSpire && baseTerr + height < sizeY - 1) {
        const sx = x + Math.floor(w / 2);
        const sz = z + Math.floor(d / 2);
        obstacles[voxelIndex(sx, baseTerr + height, sz, sizeX, sizeY, sizeZ)] = 1;
      }

      buildings.push({
        id: buildingId++,
        gridX: x,
        gridZ: z,
        width: w,
        depth: d,
        baseY: baseTerr,
        height,
        district,
        style,
        hasHelipad,
        hasSpire,
        colorTint: (rand() - 0.5) * 2 // -1 to +1
      });
    }
  }

  // 4. Compute 3D Aerodynamic & Obstacle Proximity Risk Field [0..1]
  // Voxels adjacent to buildings or very close to the ground carry higher risk due to wake turbulence and collision margin.
  for (let y = 0; y < sizeY; y++) {
    for (let z = 0; z < sizeZ; z++) {
      for (let x = 0; x < sizeX; x++) {
        const idx = voxelIndex(x, y, z, sizeX, sizeY, sizeZ);
        if (obstacles[idx] === 1) {
          riskField[idx] = 1.0;
          continue;
        }

        let maxNeighborRisk = 0;
        // Check 3x3x3 neighborhood
        for (let dy = -2; dy <= 2; dy++) {
          for (let dz = -2; dz <= 2; dz++) {
            for (let dx = -2; dx <= 2; dx++) {
              if (dx === 0 && dy === 0 && dz === 0) continue;
              const nx = x + dx;
              const ny = y + dy;
              const nz = z + dz;
              if (!inBounds(nx, ny, nz, sizeX, sizeY, sizeZ)) continue;
              if (obstacles[voxelIndex(nx, ny, nz, sizeX, sizeY, sizeZ)] === 1) {
                const distSq = dx * dx + dy * dy + dz * dz;
                const r = distSq <= 1 ? 0.78 : distSq <= 2 ? 0.55 : distSq <= 4 ? 0.32 : 0.16;
                if (r > maxNeighborRisk) maxNeighborRisk = r;
              }
            }
          }
        }
        riskField[idx] = maxNeighborRisk;
      }
    }
  }

  // 5. Build curated preset routes with guaranteed obstacle-free start & destination points
  const presets: CityPresetRoute[] = [
    {
      id: 'canyon-run',
      name: 'Harbor Pier → North Terrace',
      subtitle: 'Cross-city transit through the financial canyon',
      start: findSafeAirPoint(obstacles, terrainHeight, sizeX, sizeY, sizeZ, sizeX * 0.14, 3, sizeZ * 0.84),
      end: findSafeAirPoint(obstacles, terrainHeight, sizeX, sizeY, sizeZ, sizeX * 0.84, 6, sizeZ * 0.16),
    },
    {
      id: 'helipad-express',
      name: 'Canal Hub → Sky Tower Crest',
      subtitle: 'High-elevation climb from waterfront to downtown apex',
      start: findSafeAirPoint(obstacles, terrainHeight, sizeX, sizeY, sizeZ, sizeX * 0.25, 2, sizeZ * 0.22),
      end: findSafeAirPoint(obstacles, terrainHeight, sizeX, sizeY, sizeZ, sizeX * 0.52, Math.min(sizeY - 3, 15), sizeZ * 0.48),
    },
    {
      id: 'tech-corridor',
      name: 'Tech Campus → West Promenade',
      subtitle: 'Low-altitude aerodynamic corridor across the canal',
      start: findSafeAirPoint(obstacles, terrainHeight, sizeX, sizeY, sizeZ, sizeX * 0.82, 4, sizeZ * 0.78),
      end: findSafeAirPoint(obstacles, terrainHeight, sizeX, sizeY, sizeZ, sizeX * 0.16, 4, sizeZ * 0.35),
    },
  ];

  return {
    seed,
    sizeX,
    sizeY,
    sizeZ,
    obstacles,
    terrainHeight,
    districtMap,
    riskField,
    buildings,
    presets,
  };
}
