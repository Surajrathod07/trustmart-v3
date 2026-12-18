import crypto from 'node:crypto';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import type {
  PufPoseId,
  PufPoseScoreBreakdown,
  PufQualityCheckResult,
} from '../../types/index.ts';
import {
  DEFAULT_PUF_CALIBRATION,
  PUF_ALGORITHM_VERSION,
  PUF_POSE_MAP,
} from './pufPoseCatalog.ts';

const CANONICAL_SIZE = 160;
const ROI_SIZE = 128;
const ROI_OFFSET = (CANONICAL_SIZE - ROI_SIZE) / 2; // 16
const MAX_KEYPOINTS = 48;

export interface DecodedLumaImage {
  width: number;
  height: number;
  imageSha256: string;
  luma160: Float32Array;
  roi128: Float32Array;
  cropPreviewDataUrl: string;
}

export interface PufKeypoint {
  x: number;
  y: number;
  angle: number;
  descriptorHex: string; // 16 hex chars = 64 bits
}

export interface PufFeatureBundle {
  algorithmVersion: string;
  keypoints: PufKeypoint[];
  lbpHistogram: number[]; // 16 spatial cells x 16 bins = 256
  hogDescriptor: number[]; // 16 spatial cells x 8 bins = 128
  structuralPatch16: number[]; // 256 zero-mean unit-norm floats
  reflectanceProfile: number[]; // 24 directional + radial reflectance floats
}

export interface PufReferenceStats {
  sharpnessScore: number;
  glareRatio: number;
  meanBrightness: number;
  contrastStd: number;
  estimatedPitchDeg: number;
  estimatedYawDeg: number;
  poseConsistencyScore: number;
  qualityScore: number;
}

export interface PufCalibrationConfig {
  weightGeometric: number;
  weightTexture: number;
  weightStructural: number;
  weightReflectance: number;
  passThreshold: number;
  inconclusiveThreshold: number;
  minSharpnessScore: number;
  maxGlareRatio: number;
}

// Deterministic 64 oriented sampling pairs within radius [-7..+7]
const BRIEF_PAIRS: ReadonlyArray<[number, number, number, number]> = (() => {
  const pairs: Array<[number, number, number, number]> = [];
  let seed = 0x5f3759df;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return ((seed >>> 16) / 65536) * 2 - 1; // [-1, 1)
  };
  for (let i = 0; i < 64; i++) {
    const x1 = Math.round(nextRand() * 6.5);
    const y1 = Math.round(nextRand() * 6.5);
    const x2 = Math.round(nextRand() * 6.5);
    const y2 = Math.round(nextRand() * 6.5);
    if (x1 === x2 && y1 === y2) {
      pairs.push([x1, y1, x2 + 2, y2 - 2]);
    } else {
      pairs.push([x1, y1, x2, y2]);
    }
  }
  return pairs;
})();

const POPCOUNT_BYTE = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let c = 0;
  let v = i;
  while (v) {
    c += v & 1;
    v >>= 1;
  }
  POPCOUNT_BYTE[i] = c;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function rgbaToLuma(rgba: Uint8Array, width: number, height: number): Float32Array {
  const luma = new Float32Array(width * height);
  for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
    luma[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }
  return luma;
}

function resizeLumaBilinear(
  src: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Float32Array {
  const dst = new Float32Array(dstW * dstH);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;

  for (let dy = 0; dy < dstH; dy++) {
    const sy = Math.min(srcH - 1, Math.max(0, (dy + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const wy = sy - y0;

    for (let dx = 0; dx < dstW; dx++) {
      const sx = Math.min(srcW - 1, Math.max(0, (dx + 0.5) * scaleX - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const wx = sx - x0;

      const v00 = src[y0 * srcW + x0];
      const v10 = src[y0 * srcW + x1];
      const v01 = src[y1 * srcW + x0];
      const v11 = src[y1 * srcW + x1];

      const top = v00 * (1 - wx) + v10 * wx;
      const bot = v01 * (1 - wx) + v11 * wx;
      dst[dy * dstW + dx] = top * (1 - wy) + bot * wy;
    }
  }
  return dst;
}

function encodePreviewDataUrl(roi128: Float32Array): string {
  const previewSize = 64;
  const luma64 = resizeLumaBilinear(roi128, ROI_SIZE, ROI_SIZE, previewSize, previewSize);
  const png = new PNG({ width: previewSize, height: previewSize });
  for (let i = 0; i < previewSize * previewSize; i++) {
    const v = clamp(Math.round(luma64[i]), 0, 255);
    const idx = i * 4;
    png.data[idx] = v;
    png.data[idx + 1] = v;
    png.data[idx + 2] = v;
    png.data[idx + 3] = 255;
  }
  const out = PNG.sync.write(png);
  return `data:image/png;base64,${out.toString('base64')}`;
}

export function decodeImageDataUrl(dataUrl: string): DecodedLumaImage {
  const match = /^data:image\/(jpeg|jpg|png);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) {
    throw new Error('Image must be a valid JPEG or PNG base64 data URL.');
  }

  const mimeSubtype = match[1].toLowerCase();
  const base64Body = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length < 64 || buffer.length > 4 * 1024 * 1024) {
    throw new Error('Image byte payload is invalid or exceeds 4 MB.');
  }

  const imageSha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  let width = 0;
  let height = 0;
  let rgba: Uint8Array;

  if (mimeSubtype === 'png') {
    const parsed = PNG.sync.read(buffer);
    width = parsed.width;
    height = parsed.height;
    rgba = parsed.data;
  } else {
    const parsed = jpeg.decode(buffer, { useTArray: true, formatAsRGBA: true });
    width = parsed.width;
    height = parsed.height;
    rgba = parsed.data;
  }

  if (width < 48 || height < 48 || width > 4096 || height > 4096) {
    throw new Error(`Image dimensions (${width}x${height}) must be between 48x48 and 4096x4096.`);
  }

  // Center square crop from raw camera frame to preserve aspect ratio of optical seal ROI
  const side = Math.min(width, height);
  const startX = Math.floor((width - side) / 2);
  const startY = Math.floor((height - side) / 2);
  const rawLuma = rgbaToLuma(rgba, width, height);
  const squareLuma = new Float32Array(side * side);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      squareLuma[y * side + x] = rawLuma[(startY + y) * width + (startX + x)];
    }
  }

  const luma160 = resizeLumaBilinear(squareLuma, side, side, CANONICAL_SIZE, CANONICAL_SIZE);
  const roi128 = new Float32Array(ROI_SIZE * ROI_SIZE);
  for (let y = 0; y < ROI_SIZE; y++) {
    for (let x = 0; x < ROI_SIZE; x++) {
      roi128[y * ROI_SIZE + x] =
        luma160[(y + ROI_OFFSET) * CANONICAL_SIZE + (x + ROI_OFFSET)];
    }
  }

  return {
    width,
    height,
    imageSha256,
    luma160,
    roi128,
    cropPreviewDataUrl: encodePreviewDataUrl(roi128),
  };
}

export function analyzeImageQuality(
  roi128: Float32Array,
  poseId: PufPoseId,
  calibration: Partial<PufCalibrationConfig> = {}
): PufQualityCheckResult {
  const minSharpness = calibration.minSharpnessScore ?? DEFAULT_PUF_CALIBRATION.minSharpnessScore;
  const maxGlare = calibration.maxGlareRatio ?? DEFAULT_PUF_CALIBRATION.maxGlareRatio;

  const n = ROI_SIZE * ROI_SIZE;
  let sum = 0;
  let saturatedCount = 0;
  for (let i = 0; i < n; i++) {
    const v = roi128[i];
    sum += v;
    if (v >= 248) saturatedCount++;
  }
  const meanBrightness = sum / n;
  const glareRatio = (saturatedCount / n) * 100;

  let varSum = 0;
  for (let i = 0; i < n; i++) {
    const d = roi128[i] - meanBrightness;
    varSum += d * d;
  }
  const contrastStd = Math.sqrt(varSum / n);

  // 2D Laplacian variance in interior [1..ROI_SIZE-2]
  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;
  for (let y = 1; y < ROI_SIZE - 1; y++) {
    for (let x = 1; x < ROI_SIZE - 1; x++) {
      const idx = y * ROI_SIZE + x;
      const lap =
        -4 * roi128[idx] +
        roi128[idx - 1] +
        roi128[idx + 1] +
        roi128[idx - ROI_SIZE] +
        roi128[idx + ROI_SIZE];
      lapSum += lap;
      lapSqSum += lap * lap;
      lapCount++;
    }
  }
  const lapMean = lapSum / lapCount;
  const lapVariance = Math.max(0, lapSqSum / lapCount - lapMean * lapMean);
  const sharpnessScore = clamp(Math.round(Math.sqrt(lapVariance) * 2.2), 0, 100);

  // Estimate directional luminance/gradient asymmetry as pitch/yaw proxy
  let leftEnergy = 0;
  let rightEnergy = 0;
  let topEnergy = 0;
  let bottomEnergy = 0;
  const half = ROI_SIZE / 2;

  for (let y = 1; y < ROI_SIZE - 1; y++) {
    for (let x = 1; x < ROI_SIZE - 1; x++) {
      const gx = Math.abs(roi128[y * ROI_SIZE + (x + 1)] - roi128[y * ROI_SIZE + (x - 1)]);
      const gy = Math.abs(roi128[(y + 1) * ROI_SIZE + x] - roi128[(y - 1) * ROI_SIZE + x]);
      const e = gx + gy;
      if (x < half) leftEnergy += e;
      else rightEnergy += e;
      if (y < half) topEnergy += e;
      else bottomEnergy += e;
    }
  }

  const horizTotal = leftEnergy + rightEnergy + 1e-6;
  const vertTotal = topEnergy + bottomEnergy + 1e-6;
  const yawNorm = (rightEnergy - leftEnergy) / horizTotal; // [-1, 1]
  const pitchNorm = (bottomEnergy - topEnergy) / vertTotal; // [-1, 1]

  const estimatedYawDeg = Math.round(clamp(yawNorm * 90, -45, 45));
  const estimatedPitchDeg = Math.round(clamp(pitchNorm * 90, -45, 45));

  const targetPose = PUF_POSE_MAP[poseId];
  // Compute pose consistency: penalize strong opposite tilt relative to target pose
  const yawDiff = Math.abs(estimatedYawDeg - targetPose.targetYaw);
  const pitchDiff = Math.abs(estimatedPitchDeg - targetPose.targetPitch);
  const poseConsistencyScore = clamp(
    Math.round(100 - (yawDiff + pitchDiff) * 0.65),
    15,
    100
  );

  let orientationLabel = '0° Center';
  if (Math.abs(estimatedYawDeg) >= Math.abs(estimatedPitchDeg) && Math.abs(estimatedYawDeg) >= 10) {
    orientationLabel =
      estimatedYawDeg < 0 ? `${estimatedYawDeg}° Left Tilt` : `+${estimatedYawDeg}° Right Tilt`;
  } else if (Math.abs(estimatedPitchDeg) >= 10) {
    orientationLabel =
      estimatedPitchDeg > 0
        ? `+${estimatedPitchDeg}° Forward Tilt`
        : `${estimatedPitchDeg}° Back Tilt`;
  }

  const reasons: string[] = [];
  if (sharpnessScore < minSharpness) {
    reasons.push(
      `Image focus/texture too blurry (sharpness ${sharpnessScore} < minimum ${minSharpness}).`
    );
  }
  if (glareRatio > maxGlare) {
    reasons.push(
      `Excessive specular glare (${glareRatio.toFixed(1)}% saturated pixels > ${maxGlare}% limit).`
    );
  }
  if (meanBrightness < 32) {
    reasons.push(`Underexposed capture (brightness ${Math.round(meanBrightness)}/255 < 32).`);
  } else if (meanBrightness > 232) {
    reasons.push(`Overexposed capture (brightness ${Math.round(meanBrightness)}/255 > 232).`);
  }
  if (contrastStd < 10) {
    reasons.push(`Insufficient surface contrast (RMS contrast ${contrastStd.toFixed(1)} < 10).`);
  }

  const brightnessScore =
    meanBrightness >= 55 && meanBrightness <= 205
      ? 100
      : clamp(100 - Math.abs(meanBrightness - 130) * 0.85, 10, 95);
  const glareScore = clamp(100 - glareRatio * 3.2, 0, 100);
  const contrastScore = clamp(contrastStd * 2.1, 0, 100);
  const qualityScore = clamp(
    Math.round(
      0.45 * sharpnessScore +
        0.25 * glareScore +
        0.15 * brightnessScore +
        0.15 * contrastScore
    ),
    0,
    100
  );

  return {
    passed: reasons.length === 0,
    qualityScore,
    sharpnessScore,
    glareRatio: Number(glareRatio.toFixed(2)),
    meanBrightness: Number(meanBrightness.toFixed(1)),
    contrastStd: Number(contrastStd.toFixed(2)),
    estimatedPitchDeg,
    estimatedYawDeg,
    orientationLabel,
    poseConsistencyScore,
    reasons,
  };
}

function lumaAt(roi128: Float32Array, x: number, y: number): number {
  const ix = clamp(Math.round(x), 0, ROI_SIZE - 1);
  const iy = clamp(Math.round(y), 0, ROI_SIZE - 1);
  return roi128[iy * ROI_SIZE + ix];
}

export function extractPufFeatures(roi128: Float32Array): PufFeatureBundle {
  // 1. Keypoints (Shi-Tomasi / Harris gradient corners) + Oriented 64-bit Binary Descriptors
  const cornerScore = new Float32Array(ROI_SIZE * ROI_SIZE);
  const gradX = new Float32Array(ROI_SIZE * ROI_SIZE);
  const gradY = new Float32Array(ROI_SIZE * ROI_SIZE);

  for (let y = 1; y < ROI_SIZE - 1; y++) {
    for (let x = 1; x < ROI_SIZE - 1; x++) {
      const idx = y * ROI_SIZE + x;
      gradX[idx] =
        -roi128[idx - ROI_SIZE - 1] +
        roi128[idx - ROI_SIZE + 1] -
        2 * roi128[idx - 1] +
        2 * roi128[idx + 1] -
        roi128[idx + ROI_SIZE - 1] +
        roi128[idx + ROI_SIZE + 1];
      gradY[idx] =
        -roi128[idx - ROI_SIZE - 1] -
        2 * roi128[idx - ROI_SIZE] -
        roi128[idx - ROI_SIZE + 1] +
        roi128[idx + ROI_SIZE - 1] +
        2 * roi128[idx + ROI_SIZE] +
        roi128[idx + ROI_SIZE + 1];
    }
  }

  for (let y = 10; y < ROI_SIZE - 10; y++) {
    for (let x = 10; x < ROI_SIZE - 10; x++) {
      let sxx = 0;
      let syy = 0;
      let sxy = 0;
      for (let wy = -2; wy <= 2; wy++) {
        for (let wx = -2; wx <= 2; wx++) {
          const i = (y + wy) * ROI_SIZE + (x + wx);
          const gx = gradX[i];
          const gy = gradY[i];
          sxx += gx * gx;
          syy += gy * gy;
          sxy += gx * gy;
        }
      }
      const det = sxx * syy - sxy * sxy;
      const trace = sxx + syy;
      cornerScore[y * ROI_SIZE + x] = det - 0.04 * trace * trace;
    }
  }

  const candidates: Array<{ x: number; y: number; score: number }> = [];
  const nmsRadius = 6;
  for (let y = 11; y < ROI_SIZE - 11; y++) {
    for (let x = 11; x < ROI_SIZE - 11; x++) {
      const s = cornerScore[y * ROI_SIZE + x];
      if (s <= 1e4) continue;
      let isMax = true;
      for (let wy = -nmsRadius; wy <= nmsRadius && isMax; wy++) {
        for (let wx = -nmsRadius; wx <= nmsRadius; wx++) {
          if (wx === 0 && wy === 0) continue;
          if (cornerScore[(y + wy) * ROI_SIZE + (x + wx)] > s) {
            isMax = false;
            break;
          }
        }
      }
      if (isMax) {
        candidates.push({ x, y, score: s });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const topCandidates = candidates.slice(0, MAX_KEYPOINTS);

  const keypoints: PufKeypoint[] = topCandidates.map((kp) => {
    let sumGx = 0;
    let sumGy = 0;
    for (let wy = -3; wy <= 3; wy++) {
      for (let wx = -3; wx <= 3; wx++) {
        const i = (kp.y + wy) * ROI_SIZE + (kp.x + wx);
        sumGx += gradX[i];
        sumGy += gradY[i];
      }
    }
    const angle = Math.atan2(sumGy, sumGx);
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);

    const bytes = new Uint8Array(8);
    for (let b = 0; b < 64; b++) {
      const [ox1, oy1, ox2, oy2] = BRIEF_PAIRS[b];
      const rx1 = kp.x + ox1 * cosA - oy1 * sinA;
      const ry1 = kp.y + ox1 * sinA + oy1 * cosA;
      const rx2 = kp.x + ox2 * cosA - oy2 * sinA;
      const ry2 = kp.y + ox2 * sinA + oy2 * cosA;
      if (lumaAt(roi128, rx1, ry1) < lumaAt(roi128, rx2, ry2)) {
        bytes[b >> 3] |= 1 << (b & 7);
      }
    }

    return {
      x: kp.x,
      y: kp.y,
      angle: Number(angle.toFixed(4)),
      descriptorHex: Buffer.from(bytes).toString('hex'),
    };
  });

  // 2. Spatial 2x2 x 64-bin LBP micro-texture histogram (256 floats)
  const lbpHistogram = new Array<number>(256).fill(0);
  const halfCell = ROI_SIZE / 2; // 64
  for (let y = 1; y < ROI_SIZE - 1; y++) {
    const cy = y < halfCell ? 0 : 1;
    for (let x = 1; x < ROI_SIZE - 1; x++) {
      const cx = x < halfCell ? 0 : 1;
      const c = roi128[y * ROI_SIZE + x];
      let code = 0;
      if (roi128[(y - 1) * ROI_SIZE + (x - 1)] >= c) code |= 1;
      if (roi128[(y - 1) * ROI_SIZE + x] >= c) code |= 2;
      if (roi128[(y - 1) * ROI_SIZE + (x + 1)] >= c) code |= 4;
      if (roi128[y * ROI_SIZE + (x + 1)] >= c) code |= 8;
      if (roi128[(y + 1) * ROI_SIZE + (x + 1)] >= c) code |= 16;
      if (roi128[(y + 1) * ROI_SIZE + x] >= c) code |= 32;
      if (roi128[(y + 1) * ROI_SIZE + (x - 1)] >= c) code |= 64;
      if (roi128[y * ROI_SIZE + (x - 1)] >= c) code |= 128;

      const cellIdx = cy * 2 + cx;
      const bin = code >> 2; // 64 bins per quadrant
      lbpHistogram[cellIdx * 64 + bin] += 1;
    }
  }
  const lbpSum = lbpHistogram.reduce((acc, v) => acc + v, 0) || 1;
  for (let i = 0; i < lbpHistogram.length; i++) {
    lbpHistogram[i] = Number((lbpHistogram[i] / lbpSum).toFixed(6));
  }

  // 3. Structural 4x4 x 8 HOG + 16x16 zero-mean normalized patch
  const cellSize = ROI_SIZE / 4; // 32
  const hogDescriptor = new Array<number>(128).fill(0);
  for (let y = 1; y < ROI_SIZE - 1; y++) {
    const cy = Math.min(3, Math.floor(y / cellSize));
    for (let x = 1; x < ROI_SIZE - 1; x++) {
      const cx = Math.min(3, Math.floor(x / cellSize));
      const idx = y * ROI_SIZE + x;
      const gx = gradX[idx];
      const gy = gradY[idx];
      const mag = Math.hypot(gx, gy);
      let theta = Math.atan2(gy, gx); // [-pi, pi]
      if (theta < 0) theta += Math.PI; // unsigned [0, pi)
      const bin = Math.min(7, Math.floor((theta / Math.PI) * 8));
      hogDescriptor[(cy * 4 + cx) * 8 + bin] += mag;
    }
  }
  const hogNorm = Math.hypot(...hogDescriptor) || 1;
  for (let i = 0; i < hogDescriptor.length; i++) {
    hogDescriptor[i] = Number((hogDescriptor[i] / hogNorm).toFixed(6));
  }

  const patch16Raw = resizeLumaBilinear(roi128, ROI_SIZE, ROI_SIZE, 16, 16);
  let patchMean = 0;
  for (let i = 0; i < 256; i++) patchMean += patch16Raw[i];
  patchMean /= 256;
  let patchSq = 0;
  for (let i = 0; i < 256; i++) {
    const d = patch16Raw[i] - patchMean;
    patchSq += d * d;
  }
  const patchStd = Math.sqrt(patchSq / 256) || 1;
  const structuralPatch16 = Array.from(patch16Raw, (v) =>
    Number(((v - patchMean) / patchStd).toFixed(5))
  );

  // 4. Directional Reflectance Anisotropy (16 grid luma contrast + 4 radial + 4 directional anisotropy)
  const grid16 = new Array<number>(16).fill(0);
  const gridCount = new Array<number>(16).fill(0);
  const rings = new Array<number>(4).fill(0);
  const ringCount = new Array<number>(4).fill(0);
  const dirEnergy = new Array<number>(4).fill(0);
  const center = ROI_SIZE / 2;

  for (let y = 0; y < ROI_SIZE; y++) {
    const cy = Math.min(3, Math.floor(y / cellSize));
    for (let x = 0; x < ROI_SIZE; x++) {
      const cx = Math.min(3, Math.floor(x / cellSize));
      const v = roi128[y * ROI_SIZE + x];
      const cell = cy * 4 + cx;
      grid16[cell] += v;
      gridCount[cell] += 1;

      const r = Math.hypot(x - center, y - center) / (center * Math.SQRT2);
      const rIdx = Math.min(3, Math.floor(r * 4));
      rings[rIdx] += v;
      ringCount[rIdx] += 1;

      if (x > 0 && x < ROI_SIZE - 1 && y > 0 && y < ROI_SIZE - 1) {
        const idx = y * ROI_SIZE + x;
        const gx = Math.abs(gradX[idx]);
        const gy = Math.abs(gradY[idx]);
        const diag1 = Math.abs(roi128[idx + ROI_SIZE + 1] - roi128[idx - ROI_SIZE - 1]);
        const diag2 = Math.abs(roi128[idx + ROI_SIZE - 1] - roi128[idx - ROI_SIZE + 1]);
        dirEnergy[0] += gx;
        dirEnergy[1] += gy;
        dirEnergy[2] += diag1;
        dirEnergy[3] += diag2;
      }
    }
  }

  for (let i = 0; i < 16; i++) grid16[i] = grid16[i] / (gridCount[i] || 1);
  for (let i = 0; i < 4; i++) rings[i] = rings[i] / (ringCount[i] || 1);

  const gMean = grid16.reduce((a, b) => a + b, 0) / 16;
  const gStd = Math.sqrt(grid16.reduce((a, b) => a + (b - gMean) ** 2, 0) / 16) || 1;
  const rMean = rings.reduce((a, b) => a + b, 0) / 4;
  const rStd = Math.sqrt(rings.reduce((a, b) => a + (b - rMean) ** 2, 0) / 4) || 1;
  const dMean = dirEnergy.reduce((a, b) => a + b, 0) / 4;
  const dStd = Math.sqrt(dirEnergy.reduce((a, b) => a + (b - dMean) ** 2, 0) / 4) || 1;

  const reflectanceProfile = [
    ...grid16.map((v) => Number(((v - gMean) / gStd).toFixed(5))),
    ...rings.map((v) => Number(((v - rMean) / rStd).toFixed(5))),
    ...dirEnergy.map((v) => Number(((v - dMean) / dStd).toFixed(5))),
  ];

  return {
    algorithmVersion: PUF_ALGORITHM_VERSION,
    keypoints,
    lbpHistogram,
    hogDescriptor,
    structuralPatch16,
    reflectanceProfile,
  };
}

function hammingDistanceHex(hexA: string, hexB: string): number {
  const bufA = Buffer.from(hexA, 'hex');
  const bufB = Buffer.from(hexB, 'hex');
  const len = Math.min(bufA.length, bufB.length);
  let dist = 0;
  for (let i = 0; i < len; i++) {
    dist += POPCOUNT_BYTE[bufA[i] ^ bufB[i]];
  }
  return dist;
}

function pearsonCorrelation(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < len; i++) {
    meanA += a[i];
    meanB += b[i];
  }
  meanA /= len;
  meanB /= len;

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    dot += da * db;
    normA += da * da;
    normB += db * db;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 1e-12 ? clamp(dot / denom, 0, 1) : 0;
}

function histogramIntersection(p: number[], q: number[]): number {
  const len = Math.min(p.length, q.length);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += Math.min(Math.max(0, p[i]), Math.max(0, q[i]));
  }
  return clamp(sum, 0, 1);
}

function bestShiftZncc(patchA: number[], patchB: number[]): number {
  let best = 0;
  const size = 16;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      let dot = 0;
      let normA = 0;
      let normB = 0;
      let count = 0;
      for (let y = 0; y < size; y++) {
        const y2 = y + dy;
        if (y2 < 0 || y2 >= size) continue;
        for (let x = 0; x < size; x++) {
          const x2 = x + dx;
          if (x2 < 0 || x2 >= size) continue;
          const va = patchA[y * size + x];
          const vb = patchB[y2 * size + x2];
          dot += va * vb;
          normA += va * va;
          normB += vb * vb;
          count++;
        }
      }
      if (count > 100 && normA > 1e-9 && normB > 1e-9) {
        const corr = dot / (Math.sqrt(normA) * Math.sqrt(normB));
        if (corr > best) best = corr;
      }
    }
  }
  return clamp(best, 0, 1);
}

function computeGeometricMatch(
  challengeKps: PufKeypoint[],
  templateKps: PufKeypoint[]
): { score: number; aligned: boolean } {
  if (challengeKps.length < 4 || templateKps.length < 4) {
    return { score: 0, aligned: false };
  }

  // Hamming matches with Lowe ratio test + strict distance threshold + spatial gating
  const candidatePairs: Array<{ dx: number; dy: number; dist: number }> = [];
  for (let ci = 0; ci < challengeKps.length; ci++) {
    const ck = challengeKps[ci];
    let bestIdx = -1;
    let bestDist = 999;
    let secondDist = 999;
    for (let ti = 0; ti < templateKps.length; ti++) {
      const tk = templateKps[ti];
      const d = hammingDistanceHex(ck.descriptorHex, tk.descriptorHex);
      if (d < bestDist) {
        secondDist = bestDist;
        bestDist = d;
        bestIdx = ti;
      } else if (d < secondDist) {
        secondDist = d;
      }
    }

    if (
      bestIdx >= 0 &&
      bestDist <= 16 &&
      (bestDist <= 8 || bestDist <= secondDist * 0.85)
    ) {
      const tk = templateKps[bestIdx];
      const spatialDist = Math.hypot(ck.x - tk.x, ck.y - tk.y);
      if (spatialDist <= 16) {
        candidatePairs.push({ dx: ck.x - tk.x, dy: ck.y - tk.y, dist: bestDist });
      }
    }
  }

  if (candidatePairs.length === 0) {
    return { score: 0, aligned: false };
  }

  // 2D translation consensus (RANSAC mode within 4px radius)
  let bestInliers: Array<{ dx: number; dy: number; dist: number }> = [];
  for (const seed of candidatePairs) {
    const inliers = candidatePairs.filter(
      (p) => Math.hypot(p.dx - seed.dx, p.dy - seed.dy) <= 4.5
    );
    if (inliers.length > bestInliers.length) {
      bestInliers = inliers;
    }
  }

  const minKps = Math.min(challengeKps.length, templateKps.length);
  const inlierRatio = bestInliers.length / Math.max(1, minKps);
  const avgDist =
    bestInliers.reduce((acc, p) => acc + p.dist, 0) / Math.max(1, bestInliers.length);
  const bitAgreement = clamp(1 - avgDist / 24, 0, 1);

  const rawScore = clamp(
    Math.round((0.7 * Math.min(1, inlierRatio * 1.8) + 0.3 * bitAgreement) * 1000),
    0,
    1000
  );
  const aligned = bestInliers.length >= 4 && rawScore >= 400;
  return { score: rawScore, aligned };
}

export function scoreFeaturePair(
  challenge: PufFeatureBundle,
  template: PufFeatureBundle,
  calibration: Partial<PufCalibrationConfig> = {}
): {
  overallPoseScore: number;
  geometricScore: number;
  textureScore: number;
  structuralScore: number;
  reflectanceScore: number;
  geometryStatus: 'ALIGNED' | 'MISALIGNED';
} {
  const wGeo = calibration.weightGeometric ?? DEFAULT_PUF_CALIBRATION.weightGeometric;
  const wTex = calibration.weightTexture ?? DEFAULT_PUF_CALIBRATION.weightTexture;
  const wStr = calibration.weightStructural ?? DEFAULT_PUF_CALIBRATION.weightStructural;
  const wRef = calibration.weightReflectance ?? DEFAULT_PUF_CALIBRATION.weightReflectance;
  const wSum = wGeo + wTex + wStr + wRef || 100;

  const geo = computeGeometricMatch(challenge.keypoints, template.keypoints);

  const histInt = histogramIntersection(challenge.lbpHistogram, template.lbpHistogram);
  const textureScore = clamp(Math.round(((histInt - 0.3) / 0.7) * 1000), 0, 1000);

  const hogCorr = pearsonCorrelation(challenge.hogDescriptor, template.hogDescriptor);
  const znccSim = bestShiftZncc(challenge.structuralPatch16, template.structuralPatch16);
  const combinedStruct = 0.45 * hogCorr + 0.55 * znccSim;
  const structuralScore = clamp(Math.round(combinedStruct * 1000), 0, 1000);

  const reflCorr = pearsonCorrelation(
    challenge.reflectanceProfile,
    template.reflectanceProfile
  );
  const reflectanceScore = clamp(Math.round(reflCorr * 1000), 0, 1000);

  const overallPoseScore = clamp(
    Math.round(
      (wGeo * geo.score +
        wTex * textureScore +
        wStr * structuralScore +
        wRef * reflectanceScore) /
        wSum
    ),
    0,
    1000
  );

  return {
    overallPoseScore,
    geometricScore: geo.score,
    textureScore,
    structuralScore,
    reflectanceScore,
    geometryStatus: geo.aligned ? 'ALIGNED' : 'MISALIGNED',
  };
}

export function matchChallengeAgainstPoseTemplates(params: {
  poseId: PufPoseId;
  imageDataUrl: string;
  poseTemplates: Array<{
    sampleIndex: number;
    featureBundle: PufFeatureBundle;
    referenceStats: PufReferenceStats;
  }>;
  calibration?: Partial<PufCalibrationConfig>;
}): {
  imageSha256: string;
  quality: PufQualityCheckResult;
  breakdown: PufPoseScoreBreakdown;
} {
  const decoded = decodeImageDataUrl(params.imageDataUrl);
  const quality = analyzeImageQuality(decoded.roi128, params.poseId, params.calibration);
  const challengeFeatures = extractPufFeatures(decoded.roi128);

  if (params.poseTemplates.length === 0) {
    throw new Error(`No reference templates registered for pose ${params.poseId}.`);
  }

  let bestTemplate = params.poseTemplates[0];
  let bestMatch = scoreFeaturePair(
    challengeFeatures,
    bestTemplate.featureBundle,
    params.calibration
  );

  for (let i = 1; i < params.poseTemplates.length; i++) {
    const candidate = params.poseTemplates[i];
    const match = scoreFeaturePair(
      challengeFeatures,
      candidate.featureBundle,
      params.calibration
    );
    if (match.overallPoseScore > bestMatch.overallPoseScore) {
      bestMatch = match;
      bestTemplate = candidate;
    }
  }

  // Pose alignment passes if orientation does not starkly contradict expected direction
  const poseAligned = quality.poseConsistencyScore >= 40;

  return {
    imageSha256: decoded.imageSha256,
    quality,
    breakdown: {
      poseId: params.poseId,
      sampleIndexMatched: bestTemplate.sampleIndex,
      overallPoseScore: bestMatch.overallPoseScore,
      geometricScore: bestMatch.geometricScore,
      textureScore: bestMatch.textureScore,
      structuralScore: bestMatch.structuralScore,
      reflectanceScore: bestMatch.reflectanceScore,
      geometryStatus: bestMatch.geometryStatus,
      qualityStatus: quality.passed ? 'PASSED' : 'INSUFFICIENT',
      poseAligned,
      sharpnessScore: quality.sharpnessScore,
      glareRatio: quality.glareRatio,
      meanBrightness: quality.meanBrightness,
      estimatedPitchDeg: quality.estimatedPitchDeg,
      estimatedYawDeg: quality.estimatedYawDeg,
    },
  };
}

export function computePufTemplateCommitment(params: {
  sealCode: string;
  productUnitId: string;
  algorithmVersion: string;
  templates: Array<{
    poseId: PufPoseId;
    sampleIndex: number;
    imageSha256: string;
    featureDescriptorsJson: string;
    referenceStatisticsJson: string;
  }>;
}): string {
  const sorted = [...params.templates].sort((a, b) => {
    const poseCmp = a.poseId.localeCompare(b.poseId);
    return poseCmp !== 0 ? poseCmp : a.sampleIndex - b.sampleIndex;
  });

  const canonical = JSON.stringify({
    sealCode: params.sealCode,
    productUnitId: params.productUnitId,
    algorithmVersion: params.algorithmVersion,
    templates: sorted.map((t) => ({
      poseId: t.poseId,
      sampleIndex: t.sampleIndex,
      imageSha256: t.imageSha256,
      featureHash: crypto.createHash('sha256').update(t.featureDescriptorsJson).digest('hex'),
      statsHash: crypto.createHash('sha256').update(t.referenceStatisticsJson).digest('hex'),
    })),
  });

  return crypto.createHash('sha256').update(canonical).digest('hex');
}
