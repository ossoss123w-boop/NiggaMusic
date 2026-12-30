/**
 * Port of /artwork/src/main/kotlin/com/convx/artwork/ArtworkMesh.kt
 * Extracts a 3x3 cell palette from album artwork and renders a smooth
 * warped radial-basis mesh gradient onto an offscreen/display canvas.
 */

export interface MeshColor {
  red: number;
  green: number;
  blue: number;
}

export interface ArtworkMeshPalette {
  cells: MeshColor[];
  average: MeshColor;
  sourceAverage: MeshColor;
}

function saturateColor(c: MeshColor, amount: number): MeshColor {
  const r = Math.round(c.red * 255) / 255;
  const g = Math.round(c.green * 255) / 255;
  const b = Math.round(c.blue * 255) / 255;
  const maximum = Math.max(r, g, b);
  const minimum = Math.min(r, g, b);
  const lightness = (maximum + minimum) / 2;
  const range = maximum - minimum;
  const saturation = range > 0 ? range / (1 - Math.abs(2 * lightness - 1)) : 0;
  if (saturation < 0.08) return c;
  const factor = Math.min(amount, 1 / saturation);
  return {
    red: lightness + (r - lightness) * factor,
    green: lightness + (g - lightness) * factor,
    blue: lightness + (b - lightness) * factor,
  };
}

function hexToMeshColor(hex: number): MeshColor {
  return {
    red: ((hex >>> 16) & 255) / 255,
    green: ((hex >>> 8) & 255) / 255,
    blue: (hex & 255) / 255,
  };
}

export const FALLBACK_MESH_PALETTE: ArtworkMeshPalette = {
  cells: [0x101e3d, 0x2e1a57, 0x0f3b4d, 0x38143d, 0x24476b, 0x4d1f4d, 0x0d2e42, 0x291a4d, 0x121c33].map(
    hexToMeshColor,
  ),
  average: hexToMeshColor(0x171d32),
  sourceAverage: hexToMeshColor(0x171d32),
};

export function extractPaletteFromImage(img: HTMLImageElement): ArtworkMeshPalette {
  try {
    const w = 36;
    const h = 36;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return FALLBACK_MESH_PALETTE;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    const avgRegion = (left: number, top: number, right: number, bottom: number): MeshColor => {
      let red = 0;
      let green = 0;
      let blue = 0;
      let count = 0;
      for (let y = top; y < bottom; y += 2) {
        for (let x = left; x < right; x += 2) {
          const idx = (y * w + x) * 4;
          red += data[idx];
          green += data[idx + 1];
          blue += data[idx + 2];
          count++;
        }
      }
      if (count === 0) return { red: 0.1, green: 0.12, blue: 0.2 };
      const scale = count * 255;
      return { red: red / scale, green: green / scale, blue: blue / scale };
    };

    const cells: MeshColor[] = [];
    for (let index = 0; index < 9; index++) {
      const col = index % 3;
      const row = Math.floor(index / 3);
      const cell = avgRegion(
        Math.floor((col * w) / 3),
        Math.floor((row * h) / 3),
        Math.floor(((col + 1) * w) / 3),
        Math.floor(((row + 1) * h) / 3),
      );
      cells.push(saturateColor(cell, 1.25));
    }

    const sourceAverage = avgRegion(0, 0, w, h);
    return {
      cells,
      average: saturateColor(sourceAverage, 1.15),
      sourceAverage,
    };
  } catch {
    return FALLBACK_MESH_PALETTE;
  }
}

export function renderArtworkMeshFrame(
  ctx: CanvasRenderingContext2D,
  palette: ArtworkMeshPalette,
  phase: number,
  meshWidth = 32,
  meshHeight = 72,
): void {
  const freqX = [0.5, 0.25, 0.75, 0.5, 0.25, 0.75, 0.5, 0.25, 0.75];
  const freqY = [0.25, 0.75, 0.5, 0.75, 0.5, 0.25, 0.5, 0.25, 0.75];
  const phasePeriod = 25.132742;
  const time = Number.isFinite(phase) ? phase % phasePeriod : 0;

  const centersX = new Float32Array(9);
  const centersY = new Float32Array(9);
  for (let i = 0; i < 9; i++) {
    centersX[i] = 0.5 + 0.3 * Math.sin(time * freqX[i] + i * 1.7);
    centersY[i] = 0.5 + 0.3 * Math.cos(time * freqY[i] + i * 0.9);
  }

  const dimension = Math.max(meshWidth, meshHeight);
  const widthScale = meshWidth / dimension;
  const heightScale = meshHeight / dimension;

  const imgData = ctx.createImageData(meshWidth, meshHeight);
  const buf = imgData.data;
  let out = 0;

  for (let y = 0; y < meshHeight; y++) {
    const v = y / Math.max(1, meshHeight - 1);
    for (let x = 0; x < meshWidth; x++) {
      const u = x / Math.max(1, meshWidth - 1);
      const warpX =
        Math.sin(v * 3.1 + time) * Math.cos(u * 2.3 - time * 0.75) +
        0.5 * Math.sin((u + v) * 4.9 - time * 1.25);
      const warpY =
        Math.cos(u * 2.9 - time) * Math.sin(v * 2.6 + time * 0.5) +
        0.5 * Math.cos((u - v) * 5.4 + time);
      let sampleU = u + 0.15 * warpX;
      let sampleV = v + 0.15 * warpY;
      sampleU += 0.15 * 0.28 * Math.sin(sampleV * 6.7 - time * 1.5);
      sampleV += 0.15 * 0.28 * Math.cos(sampleU * 7.1 + time * 1.5);

      let weightSum = 0.16;
      let red = palette.average.red * 0.16;
      let green = palette.average.green * 0.16;
      let blue = palette.average.blue * 0.16;

      for (let i = 0; i < 9; i++) {
        const dx = ((sampleU - centersX[i]) * widthScale) / 0.45;
        const dy = ((sampleV - centersY[i]) * heightScale) / 0.45;
        const falloff = 1 / (1 + (dx * dx + dy * dy) * 4.5);
        const weight = falloff * falloff;
        weightSum += weight;
        red += palette.cells[i].red * weight;
        green += palette.cells[i].green * weight;
        blue += palette.cells[i].blue * weight;
      }

      buf[out++] = Math.round(Math.min(1, Math.max(0, red / weightSum)) * 255);
      buf[out++] = Math.round(Math.min(1, Math.max(0, green / weightSum)) * 255);
      buf[out++] = Math.round(Math.min(1, Math.max(0, blue / weightSum)) * 255);
      buf[out++] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

export function meshColorToCss(c: MeshColor, alpha = 1): string {
  return `rgba(${Math.round(c.red * 255)}, ${Math.round(c.green * 255)}, ${Math.round(c.blue * 255)}, ${alpha})`;
}
