// One picture that holds all the pictures of a dot skin side by side (an
// atlas): the pattern or the stones, the milk and the light. A sprite batch
// takes one texture and draws its sprites in order, so with every picture in
// one sheet each dot's light can follow its own pattern, before the next
// dot. With a batch per picture, the light of a covered dot was drawn over
// the dot that covers it. Pure: no DOM, no Pixi.

import type { SkinPixels } from './skinPaint';

// Pictures per row of the sheet.
const SHEET_COLUMNS = 4;

// `count` square cells, `cell` texels wide, `columns` to a row, each with
// one picture's disc, `discRadius` texels in radius, centred, and clear
// texels round it so that smaller mip levels do not mix neighbours.
export type SkinSheet = {
  width: number;
  height: number;
  cell: number;
  columns: number;
  count: number;
  discRadius: number;
  rgba: Uint8ClampedArray;
};

// All pictures must have the size of the first.
export function packSkinSheet(pictures: readonly SkinPixels[]): SkinSheet {
  const { size, discRadius } = pictures[0];
  const count = pictures.length;
  const margin = Math.max(2, Math.round(size / 16));
  const cell = size + 2 * margin;
  const columns = Math.min(SHEET_COLUMNS, count);
  const width = columns * cell;
  const height = Math.ceil(count / columns) * cell;
  const rgba = new Uint8ClampedArray(width * height * 4);
  pictures.forEach((picture, index) => {
    const { x, y } = sheetCell(index, columns, cell);
    for (let row = 0; row < size; row += 1) {
      const from = row * size * 4;
      rgba.set(picture.rgba.subarray(from, from + size * 4), ((y + margin + row) * width + x + margin) * 4);
    }
  });
  return { width, height, cell, columns, count, discRadius, rgba };
}

// The top left corner of a cell, in texels.
export function sheetCell(index: number, columns: number, cell: number) {
  return { x: (index % columns) * cell, y: Math.floor(index / columns) * cell };
}
