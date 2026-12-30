/**
 * Prepares a slip photo for OCR: flattens the background, drops logos and QR codes that only slow
 * the reader down, and finds a blank row where the slip can be cut in two and read in parallel.
 */
export interface GrayImage {
  data: Uint8Array;
  width: number;
  height: number;
}

export interface PrepareOptions {
  maxWidth: number;
  maxHeight: number;
  removePictures: boolean;
}

export const FAST_PREPARE: PrepareOptions = { maxWidth: 720, maxHeight: 1700, removePictures: true };
/** Slower second attempt, used only when the fast pass could not find an amount. */
export const CAREFUL_PREPARE: PrepareOptions = { maxWidth: 960, maxHeight: 2200, removePictures: false };

const TILE = 40;
const CELL = 4;
const INK_LEVEL = 200;
/** Share of the background brightness at which a pixel counts as pure ink / pure paper. */
const INK_RATIO = 0.12;
const PAPER_RATIO = 0.72;

export function rgbaToGray(pixels: Uint8ClampedArray): Uint8Array {
  const gray = new Uint8Array(pixels.length >> 2);
  for (let i = 0, p = 0; p < gray.length; i += 4, p += 1) {
    gray[p] = (77 * pixels[i] + 150 * pixels[i + 1] + 29 * pixels[i + 2]) >> 8;
  }
  return gray;
}

function buildToneCurve(background: number): Uint8Array {
  const curve = new Uint8Array(256);
  const isDark = background < 128;
  const span = isDark ? 255 - background : background;
  for (let level = 0; level < 256; level += 1) {
    const ratio = (isDark ? 255 - level : level) / span;
    const tone = (ratio - INK_RATIO) / (PAPER_RATIO - INK_RATIO);
    curve[level] = tone >= 1 ? 255 : tone <= 0 ? 0 : Math.round(tone * 255);
  }
  return curve;
}

/**
 * Turns every slip into dark text on white paper, whatever its theme. The paper colour is measured
 * per tile, so tinted cards, gradients and dark-mode slips all end up the same, and letter edges stay
 * soft (a hard black/white cut breaks the small marks above and below Thai letters).
 */
export function flattenBackground(gray: Uint8Array, width: number, height: number): GrayImage {
  const columns = Math.ceil(width / TILE);
  const rows = Math.ceil(height / TILE);
  const out = new Uint8Array(width * height);
  const histogram = new Uint32Array(32);
  const curves = new Map<number, Uint8Array>();

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      histogram.fill(0);
      const left = Math.max(0, (column - 1) * TILE);
      const right = Math.min(width, (column + 2) * TILE);
      const bottom = Math.min(height, (row + 2) * TILE);
      for (let y = Math.max(0, (row - 1) * TILE); y < bottom; y += 2) {
        for (let x = left; x < right; x += 2) {
          histogram[gray[y * width + x] >> 3] += 1;
        }
      }
      let mode = 0;
      for (let i = 1; i < 32; i += 1) {
        if (histogram[i] > histogram[mode]) mode = i;
      }

      let curve = curves.get(mode);
      if (!curve) {
        curve = buildToneCurve(mode * 8 + 4);
        curves.set(mode, curve);
      }
      const tileRight = Math.min(width, (column + 1) * TILE);
      const tileBottom = Math.min(height, (row + 1) * TILE);
      for (let y = row * TILE; y < tileBottom; y += 1) {
        for (let x = column * TILE; x < tileRight; x += 1) {
          out[y * width + x] = curve[gray[y * width + x]];
        }
      }
    }
  }
  return { data: out, width, height };
}

/** Paints over solid, roughly square shapes (bank logos, avatars, QR codes). Text is never that tall. */
export function removePictures(image: GrayImage): number {
  const { data, width, height } = image;
  const columns = Math.ceil(width / CELL);
  const rows = Math.ceil(height / CELL);
  const minSide = Math.max(48, Math.round(width * 0.075));
  const ink = new Uint8Array(columns * rows);

  for (let y = 0; y < height; y += 1) {
    const rowStart = ((y / CELL) | 0) * columns;
    for (let x = 0; x < width; x += 1) {
      if (data[y * width + x] < INK_LEVEL + 24) ink[rowStart + ((x / CELL) | 0)] += 1;
    }
  }
  for (let i = 0; i < ink.length; i += 1) ink[i] = ink[i] >= 3 ? 1 : 0;

  const stack: number[] = [];
  let removed = 0;
  for (let start = 0; start < ink.length; start += 1) {
    if (ink[start] !== 1) continue;
    ink[start] = 2;
    stack.push(start);
    let left = columns;
    let right = 0;
    let top = rows;
    let bottom = 0;
    let cells = 0;
    while (stack.length > 0) {
      const current = stack.pop() as number;
      const x = current % columns;
      const y = (current / columns) | 0;
      cells += 1;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(rows - 1, y + 1); ny += 1) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(columns - 1, x + 1); nx += 1) {
          const next = ny * columns + nx;
          if (ink[next] === 1) {
            ink[next] = 2;
            stack.push(next);
          }
        }
      }
    }

    const boxWidth = right - left + 1;
    const boxHeight = bottom - top + 1;
    const ratio = boxWidth / boxHeight;
    const isPicture =
      boxWidth * CELL >= minSide &&
      boxHeight * CELL >= minSide &&
      ratio < 1.8 &&
      ratio > 0.55 &&
      cells / (boxWidth * boxHeight) > 0.55;
    if (!isPicture) continue;

    removed += 1;
    const x0 = Math.max(0, (left - 1) * CELL);
    const x1 = Math.min(width, (right + 2) * CELL);
    const y1 = Math.min(height, (bottom + 2) * CELL);
    for (let y = Math.max(0, (top - 1) * CELL); y < y1; y += 1) {
      data.fill(255, y * width + x0, y * width + x1);
    }
  }
  return removed;
}

function countInkPerRow({ data, width, height }: GrayImage): Uint32Array {
  const rows = new Uint32Array(height);
  for (let y = 0; y < height; y += 1) {
    let count = 0;
    for (let i = y * width; i < (y + 1) * width; i += 1) {
      if (data[i] < INK_LEVEL) count += 1;
    }
    rows[y] = count;
  }
  return rows;
}

/**
 * Returns the row ranges to read. Empty margins are trimmed, and when `parts` is 2 the slip is cut at
 * the blank row that shares the ink most evenly, so a line of text is never sliced through.
 */
export function planBands(image: GrayImage, parts: 1 | 2): Array<[number, number]> {
  const ink = countInkPerRow(image);
  let top = 0;
  let bottom = image.height - 1;
  while (top < bottom && ink[top] === 0) top += 1;
  while (bottom > top && ink[bottom] === 0) bottom -= 1;

  const margin = 10;
  const first = Math.max(0, top - margin);
  const last = Math.min(image.height, bottom + margin + 1);
  if (parts === 1) return [[first, last]];

  let total = 0;
  for (let y = top; y <= bottom; y += 1) total += ink[y];

  const minGap = 8;
  let seen = 0;
  let gapStart = -1;
  let cut = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let y = top; y <= bottom; y += 1) {
    if (ink[y] === 0) {
      if (gapStart < 0) gapStart = y;
      continue;
    }
    if (gapStart >= 0 && y - gapStart >= minGap) {
      const distance = Math.abs(seen - total / 2);
      if (distance < bestDistance) {
        bestDistance = distance;
        cut = (gapStart + y) >> 1;
      }
    }
    gapStart = -1;
    seen += ink[y];
  }

  // A lopsided cut saves no time, so read the slip in one go instead.
  if (cut < 0 || bestDistance > total * 0.3) return [[first, last]];
  return [
    [first, cut],
    [cut, last],
  ];
}

/** Binary PGM: Tesseract reads it directly, with no PNG compression in between. */
export function encodePgm(image: GrayImage, fromRow = 0, toRow = image.height): Blob {
  const header = new TextEncoder().encode(`P5\n${image.width} ${toRow - fromRow}\n255\n`);
  const body = image.data.slice(fromRow * image.width, toRow * image.width);
  return new Blob([header, body], { type: "image/x-portable-graymap" });
}
