const palette = [
  "#ff706b",
  "#ffa832",
  "#ffcf12",
  "#b0da53",
  "#69cf80",
  "#53d19c",
  "#53d5ca",
  "#56bfee",
  "#639fff",
  "#b79af2",
  "#ee90d7",
  "#ff89ad",
];
const cache = new WeakMap<HTMLImageElement, string>();

// Ties go to the first (most recent) item, regardless of image load order.
export function mostCommon(colors: (string | undefined)[]) {
  const counts = new Map<string, number>();
  for (const color of colors) {
    if (color) counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  let winner;
  let best = 0;
  for (const [color, count] of counts) {
    if (count > best) {
      winner = color;
      best = count;
    }
  }
  return winner;
}

function tone(r: number, g: number, b: number) {
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  if (range < 22 || max < 40)
    return max < 85 ? "#9699a3" : max < 190 ? "#bfc3ca" : "#e7e5df";
  const hue =
    max === r
      ? (g - b) / range
      : max === g
        ? 2 + (b - r) / range
        : 4 + (r - g) / range;
  return palette[
    Math.round((((hue + 6) % 6) * palette.length) / 6) % palette.length
  ]!;
}

const size = 32;

function sample(photo: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.drawImage(photo, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size).data;
}

export function outfitColor(photo: HTMLImageElement) {
  const pixels = sample(photo);
  if (!pixels) return;
  const groups = new Map<
    string,
    { weight: number; r: number; g: number; b: number }
  >();
  const edges = new Map<string, number>();
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      if (pixels[i + 3]! < 128) continue;
      const r = pixels[i]!,
        g = pixels[i + 1]!,
        b = pixels[i + 2]!;
      const key = tone(r, g, b);
      if (x < 2 || x >= size - 2 || y < 2 || y >= size - 2)
        edges.set(key, (edges.get(key) ?? 0) + 1);
      // Favor the torso and lower outfit over faces and studio backdrops.
      const weight = x >= 9 && x < 23 && y >= 7 && y < 27 ? 5 : 1;
      const group = groups.get(key) ?? { weight: 0, r: 0, g: 0, b: 0 };
      group.weight += weight;
      group.r += r * weight;
      group.g += g * weight;
      group.b += b * weight;
      groups.set(key, group);
    }
  }
  let best = 0;
  let color;
  for (const [key, group] of groups) {
    const { weight, r, g, b } = group;
    const score = weight / (1 + (edges.get(key) ?? 0) / 16);
    if (score <= best) continue;
    best = score;
    color = `rgb(${[r, g, b].map((channel) => Math.round(channel / weight)).join(" ")})`;
  }
  return color;
}

export function dominantColor(photo: HTMLImageElement) {
  if (!photo.naturalWidth) return;
  const cached = cache.get(photo);
  if (cached) return cached;
  const pixels = sample(photo);
  if (!pixels) return;
  const center = [];
  const border = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      if (pixels[i + 3]! < 128) continue;
      const color = tone(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!);
      if (x < 2 || x >= size - 2 || y < 2 || y >= size - 2) border.push(color);
      else center.push(color);
    }
  }
  // A uniform studio backdrop can occupy more space than the product.
  const background = mostCommon(border);
  const foreground = center.filter((color) => color !== background);
  const plain =
    border.filter((color) => color === background).length > border.length * 0.7;
  const color =
    mostCommon(
      plain && foreground.length > center.length * 0.06 ? foreground : center,
    ) ?? background;
  if (color) cache.set(photo, color);
  return color;
}
