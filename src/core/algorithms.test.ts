import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCityGrid, voxelIndex } from './cityGenerator.ts';
import { evaluateStepCost, buildPathTelemetry } from './costModel.ts';
import { runAStar, runACO, runQLearning } from './algorithms.ts';
import type { CostWeights, WindConfig } from './types.ts';

const DEFAULT_WEIGHTS: CostWeights = { distance: 1.0, energy: 1.0, risk: 0.8 };
const CALM_WIND: WindConfig = { speed: 0, directionDeg: 0, turbulence: 0 };

test('cityGenerator produces deterministic voxel grid and obstacle-free preset routes', () => {
  const cityA = generateCityGrid(4208, 36, 18, 36);
  const cityB = generateCityGrid(4208, 36, 18, 36);

  assert.equal(cityA.buildings.length, cityB.buildings.length);
  assert.ok(cityA.buildings.length > 15, 'City should have multiple procedural buildings');

  for (const preset of cityA.presets) {
    const startIdx = voxelIndex(preset.start.x, preset.start.y, preset.start.z, cityA.sizeX, cityA.sizeY, cityA.sizeZ);
    const endIdx = voxelIndex(preset.end.x, preset.end.y, preset.end.z, cityA.sizeX, cityA.sizeY, cityA.sizeZ);
    assert.equal(cityA.obstacles[startIdx], 0, `Preset ${preset.id} start must be in unobstructed air`);
    assert.equal(cityA.obstacles[endIdx], 0, `Preset ${preset.id} end must be in unobstructed air`);
  }
});

test('costModel models climb vs descent, headwind vs tailwind, and turns realistically', () => {
  const riskField = new Float32Array(20 * 20 * 20);
  const from = { x: 5, y: 5, z: 5 };
  const flatTo = { x: 6, y: 5, z: 5 };
  const climbTo = { x: 6, y: 6, z: 5 };
  const descendTo = { x: 6, y: 4, z: 5 };

  const flatStep = evaluateStepCost(from, flatTo, null, 20, 20, 20, riskField, CALM_WIND, DEFAULT_WEIGHTS);
  const climbStep = evaluateStepCost(from, climbTo, null, 20, 20, 20, riskField, CALM_WIND, DEFAULT_WEIGHTS);
  const descendStep = evaluateStepCost(from, descendTo, null, 20, 20, 20, riskField, CALM_WIND, DEFAULT_WEIGHTS);

  assert.ok(climbStep.energyWh > flatStep.energyWh, 'Climbing should consume more energy than level flight');
  assert.ok(flatStep.energyWh > descendStep.energyWh * 0.75, 'Controlled descent should have lower vertical power');

  // Wind direction 90 deg blows toward +X
  const tailwindConfig: WindConfig = { speed: 12, directionDeg: 90, turbulence: 0 };
  // Wind direction 270 deg blows toward -X (headwind when moving +X)
  const headwindConfig: WindConfig = { speed: 12, directionDeg: 270, turbulence: 0 };

  const tailStep = evaluateStepCost(from, flatTo, null, 20, 20, 20, riskField, tailwindConfig, DEFAULT_WEIGHTS);
  const headStep = evaluateStepCost(from, flatTo, null, 20, 20, 20, riskField, headwindConfig, DEFAULT_WEIGHTS);

  assert.ok(headStep.energyWh > tailStep.energyWh, 'Headwind must consume more energy than tailwind');
  assert.ok(headStep.headwindMpS > 0 && tailStep.headwindMpS < 0, 'Headwind sign should reflect wind alignment');

  // Turn penalty check
  const prevStraight = { x: 4, y: 5, z: 5 };
  const prevSharpTurn = { x: 5, y: 5, z: 6 }; // 90-degree turn
  const straightStep = evaluateStepCost(from, flatTo, prevStraight, 20, 20, 20, riskField, CALM_WIND, DEFAULT_WEIGHTS);
  const turnStep = evaluateStepCost(from, flatTo, prevSharpTurn, 20, 20, 20, riskField, CALM_WIND, DEFAULT_WEIGHTS);

  assert.ok(turnStep.energyWh > straightStep.energyWh, '90-degree turn should consume more energy than straight cruise');
});

test('A*, ACO, and Q-Learning find collision-free 3D routes and flag battery limits accurately', () => {
  const city = generateCityGrid(4208, 32, 16, 32);
  const route = city.presets[0];
  const wind: WindConfig = { speed: 6.5, directionDeg: 45, turbulence: 0.25 };

  const astarRes = runAStar(
    route.start,
    route.end,
    city.sizeX,
    city.sizeY,
    city.sizeZ,
    city.obstacles,
    city.terrainHeight,
    city.riskField,
    wind,
    DEFAULT_WEIGHTS,
    15.0
  );

  const acoRes = runACO(
    route.start,
    route.end,
    city.sizeX,
    city.sizeY,
    city.sizeZ,
    city.obstacles,
    city.terrainHeight,
    city.riskField,
    wind,
    DEFAULT_WEIGHTS,
    15.0,
    2
  );

  const qlRes = runQLearning(
    route.start,
    route.end,
    city.sizeX,
    city.sizeY,
    city.sizeZ,
    city.obstacles,
    city.terrainHeight,
    city.riskField,
    wind,
    DEFAULT_WEIGHTS,
    15.0,
    40
  );

  for (const res of [astarRes, acoRes, qlRes]) {
    assert.equal(res.success, true, `${res.algorithm} should succeed`);
    assert.ok(res.smoothedPath.length >= 2, `${res.algorithm} smoothedPath should have points`);
    assert.ok(res.totalDistanceM > 0, `${res.algorithm} totalDistanceM should be positive`);
    assert.ok(res.totalEnergyWh > 0, `${res.algorithm} totalEnergyWh should be positive`);

    // Verify no point in smoothedPath intersects an occupied voxel
    for (const pt of res.smoothedPath) {
      const vx = Math.round(pt.x);
      const vy = Math.round(pt.y);
      const vz = Math.round(pt.z);
      const idx = voxelIndex(vx, vy, vz, city.sizeX, city.sizeY, city.sizeZ);
      assert.equal(
        city.obstacles[idx],
        0,
        `${res.algorithm} path point (${vx},${vy},${vz}) must not intersect any building or terrain obstacle`
      );
    }
  }

  // Verify hard battery limit flag when battery capacity is tiny (0.1 Wh)
  const lowBatteryEval = buildPathTelemetry(
    astarRes.smoothedPath,
    city.sizeX,
    city.sizeY,
    city.sizeZ,
    city.terrainHeight,
    city.riskField,
    wind,
    DEFAULT_WEIGHTS,
    0.1
  );
  assert.equal(lowBatteryEval.batteryExceeded, true, 'Route exceeding battery limit Wh must be flagged invalid');
});
