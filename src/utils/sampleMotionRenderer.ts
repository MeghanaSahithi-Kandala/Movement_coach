import { MovementId } from '../types/coaching';
import { getMovementById } from '../data/movements';

interface Point {
  x: number;
  y: number;
}

interface SkeletonPose {
  head: Point;
  neck: Point;
  shoulderL: Point;
  shoulderR: Point;
  elbowL: Point;
  elbowR: Point;
  wristL: Point;
  wristR: Point;
  hip: Point;
  hipL: Point;
  hipR: Point;
  kneeL: Point;
  kneeR: Point;
  ankleL: Point;
  ankleR: Point;
  toeL: Point;
  toeR: Point;
  phaseLabel: string;
  keyAngleLabel: string;
  keyAngleDeg: number;
  keyAngleVertex: Point;
  keyAngleA: Point;
  keyAngleB: Point;
  isFrontView: boolean;
}

export interface SampleRenderOptions {
  showGuides: boolean;
  showKinematics: boolean;
  showFramingZone?: boolean;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeInOut(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function degBetween(vertex: Point, a: Point, b: Point): number {
  const v1x = a.x - vertex.x;
  const v1y = a.y - vertex.y;
  const v2x = b.x - vertex.x;
  const v2y = b.y - vertex.y;
  const dot = v1x * v2x + v1y * v2y;
  const m1 = Math.hypot(v1x, v1y) || 1;
  const m2 = Math.hypot(v2x, v2y) || 1;
  const cos = Math.max(-1, Math.min(1, dot / (m1 * m2)));
  return Math.round((Math.acos(cos) * 180) / Math.PI);
}

/**
 * Computes normalized (0..1) anatomical joint coordinates for each movement.
 * Floor plane sits around y = 0.85, head near y = 0.17 when standing tall.
 */
function computePose(movementId: MovementId, cycleT: number): SkeletonPose {
  const floorY = 0.85;

  if (movementId === 'squat') {
    // 0..0.12 standing, 0.12..0.46 descent, 0.46..0.58 bottom pause, 0.58..0.90 ascent, 0.90..1.0 standing
    let depth = 0;
    let phaseLabel = 'Setup';
    if (cycleT < 0.12) {
      depth = 0;
      phaseLabel = 'Setup';
    } else if (cycleT < 0.46) {
      depth = easeInOut((cycleT - 0.12) / 0.34);
      phaseLabel = 'Descent';
    } else if (cycleT < 0.58) {
      depth = 1;
      phaseLabel = 'Bottom';
    } else if (cycleT < 0.9) {
      depth = 1 - easeInOut((cycleT - 0.58) / 0.32);
      phaseLabel = 'Ascent';
    } else {
      depth = 0;
      phaseLabel = 'Setup';
    }

    // 45-degree front-side angle facing right
    const ankleL = { x: 0.47, y: floorY - 0.015 };
    const ankleR = { x: 0.54, y: floorY };
    const toeL = { x: ankleL.x + 0.055, y: ankleL.y + 0.004 };
    const toeR = { x: ankleR.x + 0.058, y: ankleR.y + 0.004 };

    const kneeL = {
      x: lerp(0.48, 0.575, depth),
      y: lerp(0.675, 0.695, depth),
    };
    const kneeR = {
      x: lerp(0.545, 0.635, depth),
      y: lerp(0.685, 0.705, depth),
    };

    const hip = {
      x: lerp(0.49, 0.385, depth),
      y: lerp(0.505, 0.69, depth),
    };
    const hipL = { x: hip.x - 0.022, y: hip.y - 0.006 };
    const hipR = { x: hip.x + 0.022, y: hip.y + 0.006 };

    const torsoTilt = lerp(0.02, 0.12, depth);
    const neck = {
      x: hip.x + torsoTilt,
      y: hip.y - lerp(0.245, 0.215, depth),
    };
    const head = {
      x: neck.x + lerp(0.012, 0.025, depth),
      y: neck.y - 0.068,
    };

    const shoulderL = { x: neck.x - 0.022, y: neck.y + 0.015 };
    const shoulderR = { x: neck.x + 0.026, y: neck.y + 0.024 };

    // Arms rise forward for balance as depth increases
    const elbowL = {
      x: lerp(shoulderL.x - 0.01, shoulderL.x + 0.125, depth),
      y: lerp(shoulderL.y + 0.115, shoulderL.y + 0.02, depth),
    };
    const elbowR = {
      x: lerp(shoulderR.x + 0.01, shoulderR.x + 0.13, depth),
      y: lerp(shoulderR.y + 0.115, shoulderR.y + 0.022, depth),
    };
    const wristL = {
      x: lerp(elbowL.x + 0.01, elbowL.x + 0.12, depth),
      y: lerp(elbowL.y + 0.105, elbowL.y - 0.005, depth),
    };
    const wristR = {
      x: lerp(elbowR.x + 0.015, elbowR.x + 0.125, depth),
      y: lerp(elbowR.y + 0.105, elbowR.y - 0.005, depth),
    };

    return {
      head,
      neck,
      shoulderL,
      shoulderR,
      elbowL,
      elbowR,
      wristL,
      wristR,
      hip,
      hipL,
      hipR,
      kneeL,
      kneeR,
      ankleL,
      ankleR,
      toeL,
      toeR,
      phaseLabel,
      keyAngleLabel: 'Knee angle',
      keyAngleDeg: degBetween(kneeR, hipR, ankleR),
      keyAngleVertex: kneeR,
      keyAngleA: hipR,
      keyAngleB: ankleR,
      isFrontView: false,
    };
  }

  if (movementId === 'jump_landing') {
    // 0..0.18 countermovement load, 0.18..0.48 airborne arc, 0.48..0.64 soft landing absorption, 0.64..0.88 stick hold, 0.88..1.0 stand tall
    let crouch = 0;
    let jumpLift = 0;
    let armSwing = 0; // -1 back, +1 up/forward
    let phaseLabel = 'Load';

    if (cycleT < 0.18) {
      const p = easeInOut(cycleT / 0.18);
      crouch = p * 0.65;
      armSwing = -p;
      phaseLabel = 'Load';
    } else if (cycleT < 0.48) {
      const p = (cycleT - 0.18) / 0.3;
      jumpLift = Math.sin(p * Math.PI) * 0.17;
      crouch = Math.sin(p * Math.PI) * 0.25;
      armSwing = lerp(-0.5, 1.0, Math.sin(p * Math.PI));
      phaseLabel = 'Airborne';
    } else if (cycleT < 0.64) {
      const p = easeInOut((cycleT - 0.48) / 0.16);
      crouch = lerp(0.15, 0.85, p);
      armSwing = lerp(0.4, 0.65, p);
      phaseLabel = 'Absorption';
    } else if (cycleT < 0.86) {
      crouch = 0.85;
      armSwing = 0.65;
      phaseLabel = 'Stick & Hold';
    } else {
      const p = easeInOut((cycleT - 0.86) / 0.14);
      crouch = lerp(0.85, 0, p);
      armSwing = lerp(0.65, 0, p);
      phaseLabel = 'Reset';
    }

    // Front-facing athletic view showing knee tracking symmetry
    const stanceHalf = 0.088;
    const baseFootY = floorY - jumpLift;
    const ankleL = { x: 0.5 - stanceHalf, y: baseFootY };
    const ankleR = { x: 0.5 + stanceHalf, y: baseFootY };
    const toeL = { x: ankleL.x - 0.015, y: baseFootY + 0.012 };
    const toeR = { x: ankleR.x + 0.015, y: baseFootY + 0.012 };

    const kneeDrop = crouch * 0.045;
    const kneeSpread = stanceHalf + crouch * 0.014;
    const kneeL = { x: 0.5 - kneeSpread, y: baseFootY - 0.17 + kneeDrop };
    const kneeR = { x: 0.5 + kneeSpread, y: baseFootY - 0.17 + kneeDrop };

    const hipY = baseFootY - lerp(0.35, 0.23, crouch);
    const hip = { x: 0.5, y: hipY };
    const hipL = { x: 0.5 - 0.062, y: hipY };
    const hipR = { x: 0.5 + 0.062, y: hipY };

    const torsoLen = lerp(0.24, 0.19, crouch);
    const neck = { x: 0.5, y: hipY - torsoLen };
    const head = { x: 0.5, y: neck.y - 0.068 };

    const shoulderL = { x: 0.5 - 0.095, y: neck.y + 0.018 };
    const shoulderR = { x: 0.5 + 0.095, y: neck.y + 0.018 };

    const armYOffset = lerp(0.11, -0.07, (armSwing + 1) / 2);
    const elbowL = { x: shoulderL.x - 0.035 - crouch * 0.02, y: shoulderL.y + armYOffset };
    const elbowR = { x: shoulderR.x + 0.035 + crouch * 0.02, y: shoulderR.y + armYOffset };
    const wristL = {
      x: elbowL.x + (armSwing > 0 ? 0.03 : -0.02),
      y: elbowL.y + (armSwing > 0.5 ? -0.08 : 0.07),
    };
    const wristR = {
      x: elbowR.x - (armSwing > 0 ? 0.03 : -0.02),
      y: elbowR.y + (armSwing > 0.5 ? -0.08 : 0.07),
    };

    return {
      head,
      neck,
      shoulderL,
      shoulderR,
      elbowL,
      elbowR,
      wristL,
      wristR,
      hip,
      hipL,
      hipR,
      kneeL,
      kneeR,
      ankleL,
      ankleR,
      toeL,
      toeR,
      phaseLabel,
      keyAngleLabel: 'Knee stack',
      keyAngleDeg: degBetween(kneeR, hipR, ankleR),
      keyAngleVertex: kneeR,
      keyAngleA: hipR,
      keyAngleB: ankleR,
      isFrontView: true,
    };
  }

  if (movementId === 'lunge') {
    // 0..0.22 step out, 0.22..0.52 lower, 0.52..0.68 hold, 0.68..0.94 push back, 0.94..1.0 stand
    let stride = 0;
    let drop = 0;
    let phaseLabel = 'Step Out';

    if (cycleT < 0.22) {
      stride = easeInOut(cycleT / 0.22);
      drop = stride * 0.22;
      phaseLabel = 'Step Out';
    } else if (cycleT < 0.52) {
      stride = 1;
      drop = lerp(0.22, 1, easeInOut((cycleT - 0.22) / 0.3));
      phaseLabel = 'Lower';
    } else if (cycleT < 0.68) {
      stride = 1;
      drop = 1;
      phaseLabel = 'Split Hold';
    } else if (cycleT < 0.94) {
      const p = easeInOut((cycleT - 0.68) / 0.26);
      drop = 1 - p;
      stride = 1 - Math.max(0, (p - 0.35) / 0.65);
      phaseLabel = 'Push Back';
    } else {
      stride = 0;
      drop = 0;
      phaseLabel = 'Setup';
    }

    // Side profile facing right
    const ankleBack = { x: lerp(0.45, 0.32, stride), y: floorY - stride * 0.02 };
    const toeBack = { x: ankleBack.x + 0.035, y: floorY + 0.003 };

    const ankleFront = { x: lerp(0.48, 0.66, stride), y: floorY };
    const toeFront = { x: ankleFront.x + 0.06, y: floorY + 0.004 };

    const hip = {
      x: lerp(0.465, 0.505, stride),
      y: lerp(0.50, 0.655, drop),
    };
    const hipL = { x: hip.x - 0.01, y: hip.y };
    const hipR = { x: hip.x + 0.01, y: hip.y };

    const kneeFront = {
      x: lerp(0.49, 0.665, stride),
      y: lerp(0.68, 0.665, drop),
    };
    const kneeBack = {
      x: lerp(0.455, 0.485, stride),
      y: lerp(0.68, 0.805, drop),
    };

    const neck = {
      x: hip.x + lerp(0.008, 0.018, drop),
      y: hip.y - 0.245,
    };
    const head = { x: neck.x + 0.01, y: neck.y - 0.068 };

    const shoulderL = { x: neck.x - 0.012, y: neck.y + 0.015 };
    const shoulderR = { x: neck.x + 0.014, y: neck.y + 0.02 };

    // Hands relaxed at sides / hips for posture visibility
    const elbowL = { x: shoulderL.x - 0.025, y: shoulderL.y + 0.115 };
    const elbowR = { x: shoulderR.x - 0.015, y: shoulderR.y + 0.118 };
    const wristL = { x: hip.x - 0.015, y: hip.y + 0.03 };
    const wristR = { x: hip.x + 0.02, y: hip.y + 0.035 };

    return {
      head,
      neck,
      shoulderL,
      shoulderR,
      elbowL,
      elbowR,
      wristL,
      wristR,
      hip,
      hipL,
      hipR,
      kneeL: kneeBack,
      kneeR: kneeFront,
      ankleL: ankleBack,
      ankleR: ankleFront,
      toeL: toeBack,
      toeR: toeFront,
      phaseLabel,
      keyAngleLabel: 'Front knee',
      keyAngleDeg: degBetween(kneeFront, hipR, ankleFront),
      keyAngleVertex: kneeFront,
      keyAngleA: hipR,
      keyAngleB: ankleFront,
      isFrontView: false,
    };
  }

  if (movementId === 'running') {
    // Continuous side-profile running gait cycle (facing right)
    const omega = cycleT * Math.PI * 2;
    const bounce = Math.abs(Math.sin(omega)) * 0.032;

    let phaseLabel = 'Mid-Strike';
    if (cycleT < 0.25) phaseLabel = 'Mid-Strike';
    else if (cycleT < 0.5) phaseLabel = 'Mid-Stance';
    else if (cycleT < 0.75) phaseLabel = 'Push-Off';
    else phaseLabel = 'Recovery';

    const hip = { x: 0.49, y: 0.49 - bounce };
    const hipL = { x: hip.x - 0.008, y: hip.y };
    const hipR = { x: hip.x + 0.008, y: hip.y };

    // Slight athletic forward lean from ankles
    const neck = { x: hip.x + 0.055, y: hip.y - 0.235 };
    const head = { x: neck.x + 0.018, y: neck.y - 0.065 };
    const shoulderL = { x: neck.x - 0.01, y: neck.y + 0.015 };
    const shoulderR = { x: neck.x + 0.012, y: neck.y + 0.02 };

    // Left & Right leg cyclic kinematics (180 degrees out of phase)
    const legPos = (phase: number) => {
      const thighAngle = Math.sin(phase) * 0.62 + 0.14; // rad from vertical
      const kneeBend = Math.max(0.18, (Math.cos(phase - 0.9) + 1) * 0.78);
      const thighLen = 0.185;
      const shinLen = 0.182;

      const knee = {
        x: hip.x + Math.sin(thighAngle) * thighLen,
        y: hip.y + Math.cos(thighAngle) * thighLen,
      };
      const shinAngle = thighAngle - kneeBend;
      const rawAnkle = {
        x: knee.x + Math.sin(shinAngle) * shinLen,
        y: knee.y + Math.cos(shinAngle) * shinLen,
      };
      const clampedY = Math.min(floorY, rawAnkle.y);
      const ankle = { x: rawAnkle.x, y: clampedY };
      const toe = { x: ankle.x + 0.052, y: Math.min(floorY + 0.004, ankle.y + 0.015) };
      return { knee, ankle, toe };
    };

    const legR = legPos(omega);
    const legL = legPos(omega + Math.PI);

    // Opposite arm swing
    const armPos = (shoulder: Point, phase: number) => {
      const swing = Math.sin(phase) * 0.55;
      const upperLen = 0.12;
      const foreLen = 0.11;
      const elbow = {
        x: shoulder.x + Math.sin(swing) * upperLen,
        y: shoulder.y + Math.cos(swing) * upperLen,
      };
      const foreAngle = swing + 1.35;
      const wrist = {
        x: elbow.x + Math.sin(foreAngle) * foreLen,
        y: elbow.y + Math.cos(foreAngle) * foreLen,
      };
      return { elbow, wrist };
    };

    const armR = armPos(shoulderR, omega + Math.PI);
    const armL = armPos(shoulderL, omega);

    return {
      head,
      neck,
      shoulderL,
      shoulderR,
      elbowL: armL.elbow,
      elbowR: armR.elbow,
      wristL: armL.wrist,
      wristR: armR.wrist,
      hip,
      hipL,
      hipR,
      kneeL: legL.knee,
      kneeR: legR.knee,
      ankleL: legL.ankle,
      ankleR: legR.ankle,
      toeL: legL.toe,
      toeR: legR.toe,
      phaseLabel,
      keyAngleLabel: 'Drive knee',
      keyAngleDeg: degBetween(legR.knee, hipR, legR.ankle),
      keyAngleVertex: legR.knee,
      keyAngleA: hipR,
      keyAngleB: legR.ankle,
      isFrontView: false,
    };
  }

  // General Movement: full-body overhead reach + controlled hip-hinge athletic flow
  let reach = 0;
  let hinge = 0;
  let phaseLabel = 'Start Position';

  if (cycleT < 0.32) {
    reach = easeInOut(cycleT / 0.32);
    phaseLabel = cycleT < 0.1 ? 'Start Position' : 'Full Extension';
  } else if (cycleT < 0.44) {
    reach = 1;
    phaseLabel = 'Full Extension';
  } else if (cycleT < 0.72) {
    const p = easeInOut((cycleT - 0.44) / 0.28);
    reach = 1 - p;
    hinge = Math.sin(p * Math.PI);
    phaseLabel = 'Transition';
  } else {
    const p = easeInOut((cycleT - 0.72) / 0.28);
    hinge = (1 - p) * 0.25;
    phaseLabel = 'Balanced Finish';
  }

  const ankleL = { x: 0.43, y: floorY };
  const ankleR = { x: 0.57, y: floorY };
  const toeL = { x: ankleL.x - 0.015, y: floorY + 0.01 };
  const toeR = { x: ankleR.x + 0.015, y: floorY + 0.01 };

  const kneeL = { x: 0.425 - hinge * 0.015, y: floorY - 0.175 + hinge * 0.025 };
  const kneeR = { x: 0.575 + hinge * 0.015, y: floorY - 0.175 + hinge * 0.025 };

  const hipY = floorY - 0.35 + hinge * 0.075;
  const hip = { x: 0.5, y: hipY };
  const hipL = { x: 0.445, y: hipY };
  const hipR = { x: 0.555, y: hipY };

  const neck = { x: 0.5, y: hipY - lerp(0.245, 0.205, hinge) };
  const head = { x: 0.5, y: neck.y - 0.068 };

  const shoulderL = { x: 0.41, y: neck.y + 0.018 };
  const shoulderR = { x: 0.59, y: neck.y + 0.018 };

  const armAngle = lerp(0.18, 2.95, reach); // radians from downward
  const armOut = hinge * 0.55;
  const elbowL = {
    x: shoulderL.x - Math.sin(armAngle + armOut) * 0.115,
    y: shoulderL.y + Math.cos(armAngle + armOut) * 0.115,
  };
  const elbowR = {
    x: shoulderR.x + Math.sin(armAngle + armOut) * 0.115,
    y: shoulderR.y + Math.cos(armAngle + armOut) * 0.115,
  };
  const wristL = {
    x: elbowL.x - Math.sin(armAngle * 0.98) * 0.11,
    y: elbowL.y + Math.cos(armAngle * 0.98) * 0.11,
  };
  const wristR = {
    x: elbowR.x + Math.sin(armAngle * 0.98) * 0.11,
    y: elbowR.y + Math.cos(armAngle * 0.98) * 0.11,
  };

  return {
    head,
    neck,
    shoulderL,
    shoulderR,
    elbowL,
    elbowR,
    wristL,
    wristR,
    hip,
    hipL,
    hipR,
    kneeL,
    kneeR,
    ankleL,
    ankleR,
    toeL,
    toeR,
    phaseLabel,
    keyAngleLabel: 'Reach angle',
    keyAngleDeg: degBetween(shoulderR, hipR, elbowR),
    keyAngleVertex: shoulderR,
    keyAngleA: hipR,
    keyAngleB: elbowR,
    isFrontView: true,
  };
}

function drawLimb(
  ctx: CanvasRenderingContext2D,
  a: Point,
  b: Point,
  width: number,
  color: string
) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

export function drawSampleMovementFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  movementId: MovementId,
  timeSec: number,
  options: SampleRenderOptions
): { phaseLabel: string; keyAngleLabel: string; keyAngleDeg: number } {
  const movement = getMovementById(movementId);
  const cycleT = ((timeSec % movement.cycleDurationSec) + movement.cycleDurationSec) % movement.cycleDurationSec / movement.cycleDurationSec;

  const pose = computePose(movementId, cycleT);

  // Maintain uniform aspect scaling inside any viewport size
  const stageSize = Math.min(width, height * 0.94);
  const offsetX = (width - stageSize) / 2;
  const offsetY = (height - stageSize) / 2;

  const toPx = (p: Point): Point => ({
    x: offsetX + p.x * stageSize,
    y: offsetY + p.y * stageSize,
  });

  // 1. Studio backdrop gradient (deep calibrated charcoal studio)
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#161B21');
  bg.addColorStop(0.74, '#11151A');
  bg.addColorStop(1, '#0C0F13');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle floor horizon & calibration grid
  const floorPxY = offsetY + 0.858 * stageSize;
  const floorGrad = ctx.createLinearGradient(0, floorPxY, 0, height);
  floorGrad.addColorStop(0, '#1E242D');
  floorGrad.addColorStop(1, '#12161C');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, floorPxY, width, height - floorPxY);

  // Perspective floor lines
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, floorPxY);
  ctx.lineTo(width, floorPxY);
  ctx.stroke();

  const vanishX = width / 2;
  const vanishY = floorPxY - stageSize * 0.24;
  for (let i = -4; i <= 4; i++) {
    ctx.beginPath();
    ctx.moveTo(vanishX + i * (stageSize * 0.12), floorPxY);
    ctx.lineTo(vanishX + i * (stageSize * 0.24), height);
    ctx.stroke();
  }
  ctx.restore();

  // 2. Alignment Guides (plumb line & horizontal reference lines)
  if (options.showGuides) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.setLineDash([5, 6]);
    ctx.lineWidth = 1;

    // Vertical center plumb line
    ctx.beginPath();
    ctx.moveTo(width / 2, offsetY + stageSize * 0.08);
    ctx.lineTo(width / 2, floorPxY + 10);
    ctx.stroke();

    // Hip & knee horizontal reference guides
    const hipLineY = offsetY + 0.51 * stageSize;
    ctx.beginPath();
    ctx.moveTo(offsetX + stageSize * 0.14, hipLineY);
    ctx.lineTo(offsetX + stageSize * 0.86, hipLineY);
    ctx.stroke();

    ctx.restore();
  }

  // 3. Soft ground shadow directly under athlete
  const pAnkleL = toPx(pose.ankleL);
  const pAnkleR = toPx(pose.ankleR);
  const shadowCenterX = (pAnkleL.x + pAnkleR.x) / 2;
  const footLift = Math.max(0, floorPxY - Math.max(pAnkleL.y, pAnkleR.y));
  const shadowScale = Math.max(0.55, 1 - footLift / (stageSize * 0.28));
  ctx.save();
  ctx.fillStyle = `rgba(0, 0, 0, ${0.42 * shadowScale})`;
  ctx.beginPath();
  ctx.ellipse(
    shadowCenterX,
    floorPxY + 4,
    stageSize * 0.15 * shadowScale,
    stageSize * 0.022 * shadowScale,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.restore();

  // Convert pose points to pixels
  const head = toPx(pose.head);
  const neck = toPx(pose.neck);
  const shoulderL = toPx(pose.shoulderL);
  const shoulderR = toPx(pose.shoulderR);
  const elbowL = toPx(pose.elbowL);
  const elbowR = toPx(pose.elbowR);
  const wristL = toPx(pose.wristL);
  const wristR = toPx(pose.wristR);
  const hipL = toPx(pose.hipL);
  const hipR = toPx(pose.hipR);
  const kneeL = toPx(pose.kneeL);
  const kneeR = toPx(pose.kneeR);
  const ankleL = toPx(pose.ankleL);
  const ankleR = toPx(pose.ankleR);
  const toeL = toPx(pose.toeL);
  const toeR = toPx(pose.toeR);

  const unit = stageSize / 400;

  // 4. Sculpted anatomical athlete figure (back limbs shaded deeper for clear depth!)
  const backLimbColor = '#6B7785';
  const frontLimbColor = '#DCE3EB';
  const torsoColor = '#B6C2CF';
  const shoeBackColor = '#4D5763';
  const shoeFrontColor = '#F2F5F8';

  // Far-side arm & leg
  drawLimb(ctx, shoulderL, elbowL, 14 * unit, backLimbColor);
  drawLimb(ctx, elbowL, wristL, 11 * unit, backLimbColor);
  drawLimb(ctx, hipL, kneeL, 22 * unit, backLimbColor);
  drawLimb(ctx, kneeL, ankleL, 16 * unit, backLimbColor);
  drawLimb(ctx, ankleL, toeL, 12 * unit, shoeBackColor);

  // Torso polygon
  ctx.save();
  ctx.fillStyle = torsoColor;
  ctx.beginPath();
  if (pose.isFrontView) {
    ctx.moveTo(shoulderL.x - 4 * unit, shoulderL.y - 4 * unit);
    ctx.lineTo(shoulderR.x + 4 * unit, shoulderR.y - 4 * unit);
    ctx.lineTo(hipR.x + 4 * unit, hipR.y + 6 * unit);
    ctx.lineTo(hipL.x - 4 * unit, hipL.y + 6 * unit);
  } else {
    const midShoulder = { x: (shoulderL.x + shoulderR.x) / 2, y: (shoulderL.y + shoulderR.y) / 2 };
    const midHip = { x: (hipL.x + hipR.x) / 2, y: (hipL.y + hipR.y) / 2 };
    drawLimb(ctx, midShoulder, midHip, 32 * unit, torsoColor);
  }
  ctx.closePath();
  if (pose.isFrontView) ctx.fill();
  ctx.restore();

  // Neck + Head
  drawLimb(ctx, neck, head, 12 * unit, frontLimbColor);
  ctx.save();
  ctx.fillStyle = frontLimbColor;
  ctx.beginPath();
  ctx.arc(head.x, head.y, 18 * unit, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Near-side leg & arm
  drawLimb(ctx, hipR, kneeR, 23 * unit, frontLimbColor);
  drawLimb(ctx, kneeR, ankleR, 17 * unit, frontLimbColor);
  drawLimb(ctx, ankleR, toeR, 13 * unit, shoeFrontColor);
  drawLimb(ctx, shoulderR, elbowR, 15 * unit, frontLimbColor);
  drawLimb(ctx, elbowR, wristR, 11.5 * unit, frontLimbColor);

  // 5. Kinematic landmarks & active joint angle arc
  if (options.showKinematics) {
    const joints = [shoulderR, hipR, kneeR, ankleR, elbowR];
    if (pose.isFrontView) {
      joints.push(shoulderL, hipL, kneeL, ankleL);
    }

    // Crisp kinematic trace line
    ctx.save();
    ctx.strokeStyle = 'rgba(232, 74, 39, 0.85)';
    ctx.lineWidth = Math.max(1.5, 2.2 * unit);
    ctx.beginPath();
    ctx.moveTo(shoulderR.x, shoulderR.y);
    ctx.lineTo(hipR.x, hipR.y);
    ctx.lineTo(kneeR.x, kneeR.y);
    ctx.lineTo(ankleR.x, ankleR.y);
    ctx.stroke();

    if (pose.isFrontView) {
      ctx.beginPath();
      ctx.moveTo(shoulderL.x, shoulderL.y);
      ctx.lineTo(hipL.x, hipL.y);
      ctx.lineTo(kneeL.x, kneeL.y);
      ctx.lineTo(ankleL.x, ankleL.y);
      ctx.stroke();
    }

    // Angle arc at key vertex
    const v = toPx(pose.keyAngleVertex);
    const a = toPx(pose.keyAngleA);
    const b = toPx(pose.keyAngleB);
    const ang1 = Math.atan2(a.y - v.y, a.x - v.x);
    const ang2 = Math.atan2(b.y - v.y, b.x - v.x);
    let diff = ang2 - ang1;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    ctx.beginPath();
    ctx.arc(v.x, v.y, 26 * unit, ang1, ang1 + diff, diff < 0);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(1.5, 2 * unit);
    ctx.stroke();

    // Joint dots
    for (const j of joints) {
      ctx.beginPath();
      ctx.arc(j.x, j.y, Math.max(3.5, 4.5 * unit), 0, Math.PI * 2);
      ctx.fillStyle = '#0E1114';
      ctx.fill();
      ctx.lineWidth = Math.max(1.8, 2.2 * unit);
      ctx.strokeStyle = '#E84A27';
      ctx.stroke();
    }
    ctx.restore();
  }

  return {
    phaseLabel: pose.phaseLabel,
    keyAngleLabel: pose.keyAngleLabel,
    keyAngleDeg: pose.keyAngleDeg,
  };
}
