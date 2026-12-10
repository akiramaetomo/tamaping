import { CanvasSource, Texture } from 'pixi.js';
import { DOT_MARBLE_NAMES, dotMarblePictures, type DotMarbleName } from './dotMarble';
import { marbleGround, marblePictures, type MarbleName } from './marble';
import { RECIPE_SKINS, RECIPE_SKIN_NAMES, recipePictures, type RecipeSkinName } from './recipeSkin';
import type { SkinPixels } from './skinPaint';
import { SPIN_BLUR_ARCS, spinBlurLevels } from './spinBlur';
import { strobePictures } from './strobeDisc';

export type BallSkinName = MarbleName | 'strobe' | 'glass' | RecipeSkinName;
// Where the skin's colours come from (the Ball card's second skin choice).
export type BallSkinColor = 'tint' | 'own';

// The simple designs are painted at this size for the Ball: about twice its
// default drawn size in device pixels, the rest left to the mipmaps.
export const BALL_SIMPLE_TEXTURE_SIZE = 512;

// A square picture with a disc centred in it, `discRadius` texels in radius
// (the Ball's radius).
export type SkinPicture = { texture: Texture; discRadius: number };

// A skin for the round Ball, from any source:
// - `ground` under the Ball (its shadow on the table), never turned;
// - `pattern`, turned with the Ball; `spinBlur` holds copies of it blurred
//   along the turn by `arc` radians, increasing (empty: always sharp);
// - `milk` (or null) over the pattern, turned and blurred with it and never
//   tinted: white that a tint cannot give (`dotMarble.ts`); `milkBlur`
//   holds its blurred copies, one for each of `spinBlur`;
// - `light` over it, never turned.
// The marbles and the strobe disc are the first sources; an imported design
// (spec `Proposed: the look of the Ball and dots`, part 2) will be another.
export type BallSkin = {
  // For the debug overlay, such as `marble:swirl` or `simple:swirl gloss=off`.
  label: string;
  // The pattern is drawn in greys and tinted by the Ball's colour.
  tinted: boolean;
  ground: SkinPicture | null;
  pattern: SkinPicture;
  spinBlur: readonly { arc: number; picture: SkinPicture }[];
  milk: SkinPicture | null;
  milkBlur: readonly SkinPicture[];
  light: SkinPicture | null;
};

// `color` `tint` draws the dots' simple form of the design, in greys for
// the Ball's colour, over a neutral shadow; `own` draws the detailed marble
// or the strobe disc in their own colours. `glass` is always simple. `gloss` false leaves out the white highlights.
export function ballSkinFor(name: BallSkinName, color: BallSkinColor = 'own', gloss = true): BallSkin {
  if (isRecipeName(name)) {
    return recipeBallSkin(name, gloss);
  }
  const glossLabel = gloss ? '' : ' gloss=off';
  const simple = name === 'glass' || (color === 'tint' && isDotMarbleName(name));
  if (simple && isDotMarbleName(name)) {
    const pictures = dotMarblePictures(name, 'tint', BALL_SIMPLE_TEXTURE_SIZE, gloss);
    return {
      label: `simple:${name}${glossLabel}`,
      tinted: true,
      ground: skinPicture(marbleGround(null)),
      pattern: skinPicture(pictures.pattern),
      // The strobe disc is meant to show its sharp marks.
      spinBlur: name === 'strobe' ? [] : blurred(pictures.pattern),
      milk: pictures.milk ? skinPicture(pictures.milk) : null,
      milkBlur: pictures.milk && name !== 'strobe' ? blurred(pictures.milk).map((level) => level.picture) : [],
      light: skinPicture(pictures.light),
    };
  }
  if (name === 'strobe') {
    // No blur: the strobe disc is meant to show the sharp pictures.
    const pictures = strobePictures(undefined, undefined, undefined, gloss);
    return {
      label: `strobe${glossLabel}`,
      tinted: false,
      ground: skinPicture(pictures.ground),
      pattern: skinPicture(pictures.pattern),
      spinBlur: [],
      milk: null,
      milkBlur: [],
      light: skinPicture(pictures.light),
    };
  }
  const pictures = marblePictures(name as MarbleName, undefined, undefined, gloss);
  return {
    label: `marble:${name}${glossLabel}`,
    tinted: false,
    ground: skinPicture(pictures.ground),
    pattern: skinPicture(pictures.pattern),
    spinBlur: blurred(pictures.pattern),
    milk: null,
    milkBlur: [],
    light: skinPicture(pictures.light),
  };
}

// A recipe skin (`recipeSkin.ts`), in its own colours. The label carries
// the time it took to paint (pattern, light, ground and blurred copies), to
// read on a device: `recipe:granite paint=350ms`.
function recipeBallSkin(name: RecipeSkinName, gloss: boolean): BallSkin {
  const started = performance.now();
  const pictures = recipePictures(RECIPE_SKINS[name], BALL_SIMPLE_TEXTURE_SIZE, undefined, gloss);
  const skin = {
    tinted: false,
    ground: skinPicture(pictures.ground),
    pattern: skinPicture(pictures.pattern),
    spinBlur: blurred(pictures.pattern),
    milk: null,
    milkBlur: [],
    light: skinPicture(pictures.light),
  };
  const paint = Math.round(performance.now() - started);
  return { label: `recipe:${name}${gloss ? '' : ' gloss=off'} paint=${paint}ms`, ...skin };
}

function isRecipeName(name: BallSkinName): name is RecipeSkinName {
  return (RECIPE_SKIN_NAMES as readonly string[]).includes(name);
}

function isDotMarbleName(name: BallSkinName): name is DotMarbleName {
  return (DOT_MARBLE_NAMES as readonly string[]).includes(name);
}

function blurred(pattern: SkinPixels) {
  return spinBlurLevels(pattern).map((pixels, index) => ({
    arc: SPIN_BLUR_ARCS[index],
    picture: skinPicture(pixels),
  }));
}

export function destroyBallSkin(skin: BallSkin) {
  for (const item of [skin.ground, skin.pattern, skin.milk, skin.light, ...skin.spinBlur.map((level) => level.picture), ...skin.milkBlur]) {
    item?.texture.destroy(true);
  }
}

// A mipmapped texture from a skin picture; also used for the dots' marbles.
export function skinPicture(pixels: SkinPixels): SkinPicture {
  const canvas = document.createElement('canvas');
  canvas.width = pixels.size;
  canvas.height = pixels.size;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('2D canvas is not available for the Ball skin');
  }
  context.putImageData(new ImageData(new Uint8ClampedArray(pixels.rgba), pixels.size, pixels.size), 0, 0);
  // Mipmaps: the Ball is often drawn much smaller than the picture.
  const source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' });
  return { texture: new Texture({ source }), discRadius: pixels.discRadius };
}
