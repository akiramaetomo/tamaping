// What the renderer takes from the settings: colours, rims, glow and the
// shapes and effects of the dots and the Ball. Shared by the main app and
// `Spin Lab`.

import type { PixiRenderer } from '../render/pixiRenderer';
import type { DotpingSettings } from '../sim/settings';
import { ballKoiCoat } from '../sim/koi';

export function applyRendererSettings(
  renderer: PixiRenderer,
  settings: DotpingSettings,
  particleLeaderVisible: boolean,
) {
  renderer.setParticlePalette(settings.particlePalette);
  renderer.setParticleRimWidth(settings.particleRimWidth);
  renderer.setParticleBrightnessResponse(settings.particleBrightnessResponse);
  renderer.setParticleGlowMode(settings.particleGlowMode);
  renderer.setParticleGlowVividness(settings.particleGlowVividness);
  renderer.setParticleLeaderVisible(particleLeaderVisible);
  renderer.setBallPalette(settings.controlBallPalette);
  renderer.setBallRimEnabled(settings.controlBallRimEnabled);
  renderer.setBallSkinChoice(settings.ballSkin, settings.ballSkinColor, settings.ballSkinGloss === 'on');
  renderer.setBallSkinSpinBlur(settings.ballSkinSpinBlur === 'on');
  renderer.setParticleSkin(settings.particleSkin, settings.particleSkinColor, settings.particleSkinGloss === 'on');
  // Before the shape, so a work with koi paints them once.
  renderer.setFishKoi(settings.particleFishSkin === 'koi' ? settings.particleKoi : null);
  renderer.setBallKoi(settings.ballFishSkin === 'koi' ? ballKoiCoat(settings.ballKoi) : null);
  renderer.setParticleTurnTime(settings.particleTurnTime);
  renderer.setParticleGlass(settings.particleSkinGlass);
  renderer.setCrawlerLook(settings.particleShape === 'crawler'
    ? { skin: settings.particleCrawlerSkin, pattern: settings.particleCrawlerPattern, squirm: settings.particleCrawlerSquirm }
    : null);
  renderer.setBallCrawlerLook(settings.ballShape === 'crawler'
    ? { skin: settings.ballCrawlerSkin, pattern: settings.ballCrawlerPattern, squirm: settings.ballCrawlerSquirm }
    : null);
  renderer.setParticleFx({
    // `Crawler` draws its own bodies; past `crawlerMaxCount` the dots show as
    // circles.
    shape: settings.particleShape === 'crawler' ? 'circle' : settings.particleShape,
    shapeTurn: settings.particleShapeTurn,
    shapeCurve: settings.particleShapeCurve,
    opacity: settings.particleShapeOpacity,
    rays: settings.particleFxRays,
    raysTurn: settings.particleFxRaysTurn,
    raysCurve: settings.particleFxRaysCurve,
    trail: settings.particleFxTrail,
    trailOpacity: settings.particleFxTrailOpacity,
    trailLength: settings.particleFxTrailLength,
    afterglow: settings.particleFxAfterglow,
    afterglowStrength: settings.particleFxAfterglowStrength,
    afterglowLength: settings.particleFxAfterglowLength,
  });
  renderer.setBallFx({
    // `Crawler` draws its own body (`ballCrawlerLayer.ts`).
    shape: settings.ballShape === 'crawler' ? 'circle' : settings.ballShape,
    shapeTurn: settings.ballShapeTurn,
    shapeCurve: settings.ballShapeCurve,
    opacity: settings.ballShapeOpacity,
    rays: settings.ballFxRays,
    raysTurn: settings.ballFxRaysTurn,
    raysCurve: settings.ballFxRaysCurve,
    trail: settings.ballFxTrail,
    trailOpacity: settings.ballFxTrailOpacity,
    trailLength: settings.ballFxTrailLength,
    afterglow: settings.ballFxAfterglow,
    afterglowStrength: settings.ballFxAfterglowStrength,
    afterglowLength: settings.ballFxAfterglowLength,
  });
}
