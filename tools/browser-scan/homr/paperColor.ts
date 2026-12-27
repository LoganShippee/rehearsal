// Turn strongly coloured paper white, before notes are read.
// The same steps as tools/omr-service/paper_color.py, which says why; change both together.
import type { Image } from './image.ts';

// How strong the paper's colour must be, and the share of the page that must have it.
const MIN_TINT = 0.25;
const MIN_SHARE = 0.6;
// How far each colour may be from the paper's own and still count as paper.
const NEAR = 40;

/** The page with white paper, or the page itself when its paper isn't strongly coloured. */
export function whitenPaper(page: Image): Image {
  const { width, height, channels, data } = page;
  if (channels !== 3) return page;
  const samples: number[] = [];
  for (let y = 0; y < height; y += 8) for (let x = 0; x < width; x += 8) samples.push((y * width + x) * 3);
  const paper = [0, 1, 2].map((c) => {
    const values = samples.map((at) => data[at + c]).sort((a, b) => a - b);
    const half = values.length >> 1;
    return values.length % 2 ? values[half] : (values[half - 1] + values[half]) / 2;
  });
  const brightest = Math.max(...paper);
  if (brightest < 100 || (brightest - Math.min(...paper)) / brightest < MIN_TINT) return page;
  const near = samples.filter((at) => paper.every((value, c) => Math.abs(data[at + c] - value) <= NEAR)).length;
  if (near / samples.length < MIN_SHARE) return page;
  // Black stays black. The colour channel that shows the paper brightest has the cleanest ink.
  const best = paper.indexOf(brightest);
  const white = new Uint8Array(data.length);
  for (let at = 0; at < data.length; at += 3)
    white.fill(Math.min(255, Math.floor((data[at + best] * 250) / brightest)), at, at + 3);
  return { width, height, channels, data: white };
}
