/** The logo is a square of dots. Both the live figure and the shared picture are drawn from it. */
export const SIZE = 256;
export const BAYER = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21].map(value => (value + 0.5) / 64);

/** The logo is a drawing of 256 × 256 dots. Averaging neighbours gives back the shades it was made from. */
export function shades(image: HTMLImageElement): { grey: Float32Array; halo: number[] } | null {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const draw = canvas.getContext("2d", { willReadFrequently: true });
  if (!draw) return null;
  draw.imageSmoothingEnabled = false;
  draw.drawImage(image, 0, 0, SIZE, SIZE);
  const { data } = draw.getImageData(0, 0, SIZE, SIZE), dots = new Float32Array(SIZE * SIZE), halo: number[] = [];
  for (let i = 0; i < dots.length; i++) {
    const red = data[i * 4], blue = data[i * 4 + 2];
    if (red > 120) dots[i] = 1; else if (blue > 150 && i % SIZE < 220) halo.push(i); // The few on the right would land in the text.
  }
  const grey = new Float32Array(dots.length);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    let sum = 0, weight = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const px = x + dx, py = y + dy;
      if (px < 0 || py < 0 || px >= SIZE || py >= SIZE) continue;
      const w = 1 / (1 + dx * dx + dy * dy);
      sum += dots[py * SIZE + px] * w; weight += w;
    }
    grey[y * SIZE + x] = sum / weight;
  }
  return { grey, halo };
}
