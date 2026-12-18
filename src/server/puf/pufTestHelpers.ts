import { PNG } from 'pngjs';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateSyntheticPufTextureDataUrl(options: {
  seed: number;
  width?: number;
  height?: number;
  shiftX?: number;
  shiftY?: number;
  brightnessOffset?: number;
  noiseLevel?: number;
  blurRadius?: number;
  glarePatch?: boolean;
  blankValue?: number;
  horizontalGradient?: number;
}): string {
  const width = options.width ?? 160;
  const height = options.height ?? 160;
  const rng = mulberry32(options.seed);

  const grid = new Float32Array(width * height);
  if (typeof options.blankValue === 'number') {
    grid.fill(options.blankValue);
  } else {
    const base = new Float32Array(width * height);
    for (let i = 0; i < base.length; i++) {
      base[i] = rng() * 255;
    }

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const v1 =
          128 +
          48 * Math.sin(x * 0.19 + y * 0.11 + (options.seed % 17)) +
          38 * Math.cos(x * 0.13 - y * 0.23 + (options.seed % 29)) +
          32 * (base[y * width + x] / 255 - 0.5) * 2;
        grid[y * width + x] = v1;
      }
    }

    for (let k = 0; k < 90; k++) {
      const cx = Math.floor(rng() * (width - 12)) + 6;
      const cy = Math.floor(rng() * (height - 12)) + 6;
      const sign = rng() > 0.5 ? 85 : -85;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (dx * dx + dy * dy <= 4) {
            grid[(cy + dy) * width + (cx + dx)] += sign;
          }
        }
      }
    }
  }

  const shifted = new Float32Array(width * height);
  const noiseRng = mulberry32(options.seed + 99991);
  const sx = options.shiftX ?? 0;
  const sy = options.shiftY ?? 0;
  const bOff = options.brightnessOffset ?? 0;
  const nLvl = options.noiseLevel ?? 0;

  for (let y = 0; y < height; y++) {
    const srcY = Math.min(height - 1, Math.max(0, y - sy));
    for (let x = 0; x < width; x++) {
      const srcX = Math.min(width - 1, Math.max(0, x - sx));
      let val = grid[srcY * width + srcX];
      if (options.horizontalGradient) {
        const contrastScale = 1 + ((x / width) - 0.5) * options.horizontalGradient;
        val = 128 + (val - 128) * Math.max(0.2, contrastScale);
      }
      val += bOff + (noiseRng() - 0.5) * 2 * nLvl;
      if (options.glarePatch && x > 45 && x < 120 && y > 45 && y < 120) {
        val = 254;
      }
      shifted[y * width + x] = Math.max(0, Math.min(255, val));
    }
  }

  let finalBuf = shifted;
  if (options.blurRadius && options.blurRadius > 0) {
    const blurred = new Float32Array(width * height);
    const r = options.blurRadius;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0;
        let cnt = 0;
        for (let dy = -r; dy <= r; dy++) {
          const yy = Math.min(height - 1, Math.max(0, y + dy));
          for (let dx = -r; dx <= r; dx++) {
            const xx = Math.min(width - 1, Math.max(0, x + dx));
            sum += shifted[yy * width + xx];
            cnt++;
          }
        }
        blurred[y * width + x] = sum / cnt;
      }
    }
    finalBuf = blurred;
  }

  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i++) {
    const v = Math.round(finalBuf[i]);
    const idx = i * 4;
    png.data[idx] = v;
    png.data[idx + 1] = v;
    png.data[idx + 2] = v;
    png.data[idx + 3] = 255;
  }
  return `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`;
}
