import {
  PRESET_TUNING_KEYS,
  type PresetSnapshot,
  type PresetSnapshotSlots,
} from '../sim/presets';

// `Copy diff` on the Snap card: the settings changed since the base slot,
// written into the other slots the author picks. Spec: `Proposed: copy a
// change to other snaps`.

export type SnapKey = (typeof PRESET_TUNING_KEYS)[number];

// One row of the list: the keys one control changes together, named by that
// control (its My Panel label). A control that writes several keys (the
// `Friction` slider sets the Ball's and the Particles' friction) copies them
// together, so a pair that moves together is never split.
export type SnapCopyGroup = {
  // The control id (`ControlRegistry`), which gives the row its name.
  id: string;
  keys: readonly SnapKey[];
};

const fx = (card: 'ball' | 'particles'): SnapCopyGroup[] => {
  const p = card === 'ball' ? 'ball' : 'particle';
  const k = (suffix: string) => `${p}${suffix}` as SnapKey;
  return [
    { id: `${card}.shape`, keys: [k('Shape')] },
    { id: `${card}.fxShapeTurn`, keys: [k('ShapeTurn')] },
    { id: `${card}.shapeCurve`, keys: [k('ShapeCurve')] },
    { id: `${card}.shapeOpacity`, keys: [k('ShapeOpacity')] },
    { id: `${card}.fxRays`, keys: [k('FxRays')] },
    { id: `${card}.fxRaysTurn`, keys: [k('FxRaysTurn')] },
    { id: `${card}.fxRaysCurve`, keys: [k('FxRaysCurve')] },
    { id: `${card}.fxTrail`, keys: [k('FxTrail')] },
    { id: `${card}.fxTrailOpacity`, keys: [k('FxTrailOpacity')] },
    { id: `${card}.fxTrailLength`, keys: [k('FxTrailLength')] },
    { id: `${card}.fxAfterglow`, keys: [k('FxAfterglow')] },
    { id: `${card}.fxAfterglowStrength`, keys: [k('FxAfterglowStrength')] },
    { id: `${card}.fxAfterglowLength`, keys: [k('FxAfterglowLength')] },
    { id: `${card}.skin`, keys: [k('Skin')] },
    { id: `${card}.skinColor`, keys: [k('SkinColor')] },
    { id: `${card}.gloss`, keys: [k('SkinGloss')] },
    ...(card === 'particles' ? [{ id: 'particles.glass', keys: ['particleSkinGlass'] as const }] : []),
    ...(card === 'particles' ? [
      { id: 'particles.turnTime', keys: ['particleTurnTime'] as const },
      { id: 'particles.keel', keys: ['particleKeel'] as const },
      { id: 'particles.fishSkin', keys: ['particleFishSkin'] as const },
      { id: 'particles.koi', keys: ['particleKoi'] as const },
      { id: 'particles.crawlerBuild', keys: ['particleCrawlerBuild'] as const },
      { id: 'particles.crawlerSkin', keys: ['particleCrawlerSkin'] as const },
      { id: 'particles.crawlerPattern', keys: ['particleCrawlerPattern'] as const },
      { id: 'particles.crawlerSquirm', keys: ['particleCrawlerSquirm'] as const },
    ] : [
      { id: 'ball.crawlerBuild', keys: ['ballCrawlerBuild'] as const },
      { id: 'ball.crawlerSkin', keys: ['ballCrawlerSkin'] as const },
      { id: 'ball.crawlerPattern', keys: ['ballCrawlerPattern'] as const },
      { id: 'ball.crawlerSquirm', keys: ['ballCrawlerSquirm'] as const },
      { id: 'ball.crawlerWave', keys: ['ballCrawlerWave'] as const },
    ]),
  ];
};

const voice = (id: 'ball' | 'particle'): SnapCopyGroup[] => {
  const p = id === 'ball' ? 'audioBall' : 'audioParticle';
  const k = (suffix: string) => `${p}${suffix}` as SnapKey;
  return [
    { id: `audio.${id}.wave`, keys: [k('Waveform')] },
    { id: `audio.${id}.pitch`, keys: [k('FrequencyHz')] },
    { id: `audio.${id}.spread`, keys: [k('FrequencySpread')] },
    { id: `audio.${id}.attack`, keys: [k('AttackMs')] },
    { id: `audio.${id}.length`, keys: [k('ReleaseMs')] },
    { id: `audio.${id}.volume`, keys: [k('Volume')] },
  ];
};

// Every key a slot holds, in exactly one group (a test checks this).
export const SNAP_COPY_GROUPS: readonly SnapCopyGroup[] = [
  { id: 'mode.model', keys: ['collisionMode'] },
  { id: 'mode.linking', keys: ['dotCombiMode'] },
  { id: 'mode.leader', keys: ['particleLeaderVisible'] },
  { id: 'mode.gravity', keys: ['gravityMode'] },
  { id: 'mode.gravityStrength', keys: ['gravityStrength'] },
  { id: 'mode.gravityCore', keys: ['gravityCore'] },
  { id: 'mode.gravityCoreRadius', keys: ['gravityCoreRadius'] },
  { id: 'mode.gravityReaction', keys: ['gravityReaction'] },
  { id: 'mode.tilt', keys: ['tiltMode'] },
  { id: 'mode.tiltStrength', keys: ['tiltStrength'] },
  { id: 'mode.tiltDeadZone', keys: ['tiltDeadZone'] },
  { id: 'particles.count', keys: ['particleCount'] },
  { id: 'particles.size', keys: ['particleRadius'] },
  { id: 'particles.sizeSpread', keys: ['particleSizeSpread'] },
  { id: 'particles.weight', keys: ['particleMass'] },
  { id: 'particles.damping', keys: ['particleLinearDamping'] },
  { id: 'particles.weave', keys: ['particleWeave'] },
  { id: 'particles.weave-agility', keys: ['particleWeaveTurn'] },
  { id: 'particles.weave-sight', keys: ['particleWeaveSight'] },
  { id: 'particles.crawl', keys: ['particleCrawl'] },
  { id: 'particles.crawlWander', keys: ['particleCrawlWander'] },
  { id: 'particles.crawlTurns', keys: ['particleCrawlTurns'] },
  // `Sway` and its `Body` wave count: one row (`crawlerRows.ts`).
  { id: 'particles.crawlSway', keys: ['particleCrawlSway', 'particleCrawlerWave'] },
  { id: 'particles.crawlPulse', keys: ['particleCrawlPulse'] },
  { id: 'particles.resistance', keys: ['particleResistance'] },
  { id: 'particles.color', keys: ['particlePalette'] },
  { id: 'particles.rim', keys: ['particleRimWidth'] },
  { id: 'particles.glow', keys: ['particleGlowMode'] },
  { id: 'particles.bright', keys: ['particleBrightnessResponse'] },
  { id: 'particles.vivid', keys: ['particleGlowVividness'] },
  { id: 'particles.spin-damping', keys: ['particleSpinDamping'] },
  ...fx('particles'),
  { id: 'ball.mode', keys: ['controlBallMode'] },
  { id: 'ball.size', keys: ['controlBallRadius'] },
  { id: 'ball.weight', keys: ['controlBallMass'] },
  { id: 'ball.damping', keys: ['controlBallLinearDamping'] },
  { id: 'ball.weave', keys: ['ballWeave'] },
  { id: 'ball.weave-agility', keys: ['ballWeaveAgility'] },
  { id: 'ball.weave-sight', keys: ['ballWeaveSight'] },
  { id: 'ball.weave-walls', keys: ['ballWeaveWalls'] },
  { id: 'ball.color', keys: ['controlBallPalette'] },
  { id: 'ball.rim', keys: ['controlBallRimEnabled'] },
  { id: 'ball.fishSkin', keys: ['ballFishSkin'] },
  { id: 'ball.koi', keys: ['ballKoi'] },
  ...fx('ball'),
  { id: 'ball.spin-damping', keys: ['ballSpinDamping'] },
  { id: 'ball.spin-grip', keys: ['ballSpinByHand'] },
  { id: 'ball.spin-motor', keys: ['ballSpinMotor'] },
  { id: 'ball.spin-drive', keys: ['ballSpinDrive'] },
  { id: 'ball.spin-torque', keys: ['ballSpinTorque'] },
  { id: 'ball.swerve', keys: ['ballSwerve'] },
  { id: 'ball.swerve-strength', keys: ['ballSwerveStrength'] },
  { id: 'interaction.wallBounce', keys: ['wallRestitution'] },
  { id: 'interaction.wallFriction', keys: ['wallFriction'] },
  { id: 'interaction.contactBounce', keys: ['contactRestitution'] },
  { id: 'interaction.friction', keys: ['controlBallFriction', 'particleFriction'] },
  ...voice('ball'),
  ...voice('particle'),
  // `Spin sound` and `Marks` each write both keys.
  { id: 'audio.spin.sound', keys: ['audioSpinSound', 'audioSpinMarks'] },
  { id: 'audio.spin.wave1', keys: ['audioSpinWave1'] },
  { id: 'audio.spin.wave2', keys: ['audioSpinWave2'] },
  { id: 'audio.spin.ratio', keys: ['audioSpinRatio'] },
  { id: 'audio.spin.mix', keys: ['audioSpinMix'] },
  { id: 'audio.spin.retrigger', keys: ['audioSpinRetrigger'] },
  { id: 'audio.spin.pegs', keys: ['audioSpinPegs'] },
  { id: 'audio.spin.attack', keys: ['audioSpinAttackMs'] },
  { id: 'audio.spin.release', keys: ['audioSpinReleaseMs'] },
  { id: 'audio.spin.volume', keys: ['audioSpinVolume'] },
];

// The groups in which `current` differs from `base`, in card order.
export function snapChangedGroups(base: PresetSnapshot, current: PresetSnapshot): SnapCopyGroup[] {
  return SNAP_COPY_GROUPS.filter((group) => group.keys.some((key) => base[key] !== current[key]));
}

// Writes the keys of `groups` from `current` into each filled slot in
// `targets`; every other value of those slots stays. Empty slots are never
// filled (that is `Rec`).
export function copySnapGroups(
  slots: PresetSnapshotSlots,
  current: PresetSnapshot,
  groups: readonly SnapCopyGroup[],
  targets: readonly number[],
): PresetSnapshotSlots {
  return slots.map((slot, index) => {
    if (!slot || !targets.includes(index)) {
      return slot;
    }
    const next: Record<string, unknown> = { ...slot };
    for (const group of groups) {
      for (const key of group.keys) {
        next[key] = current[key];
      }
    }
    return next as PresetSnapshot;
  });
}
