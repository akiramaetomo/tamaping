import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import {
  FACTORY_PRESETS,
  STARTER_USER_PRESETS,
  normalizePresetSettings,
  presetFromSettings,
} from '../.test-build/sim/presets.js';

// Golden test (structure audit F2, 2026-11-28). Every factory and starter
// preset, as normalised and as rebuilt from settings, must give exactly the
// same JSON (values and key order) as on `main` at `eda6139`, before the
// preset key table. A change here is a change to what presets store or how
// they are exported, not a refactor: if it is meant, update the hash in the
// same commit and say why.
// 2026-11-29 (`feat/spin-swerve`): presets now also store `particleSpinDamping`,
// `ballSpinDamping`, `ballSpinGrip`, `ballSwerve` and `ballSwerveStrength`; every
// factory and starter preset gets the defaults (0, 0, off, off, 50), which are
// today's behaviour. No other value changed. Then `wallFriction` (default 0,
// walls do not grip, as before); with it removed the hash is the previous
// `7c6edda8...f536` again. Then `gravityReaction` (2026-12-01, default false,
// Gravity one-way as before); with it removed the hash is `15cd6536...acd6cc`.
// Then `gravityCore` and `gravityCoreRadius` (2026-12-02, defaults off and
// 94: the fade, as before); with both removed the hash is `193f8f6f...65ab`.
// Then (2026-12-03, `feat/spin-input`, schema 17) `ballSpinGrip: false` became
// `ballSpinByHand: false`, followed by `ballSpinDrive: 0` (no motor): today's
// behaviour. With those two written back as `"ballSpinGrip":false` the hash is
// the previous `557a5b8a...54e4b7`. Then (2026-12-04, `feat/spin-drive`)
// `ballSpinMotor: false` before `ballSpinDrive` (no preset drives the Ball, so
// the motor loads as off: today's behaviour); with it removed the hash is the
// previous `6972bc9f...0ce8ef`. Then (2026-12-05, `feat/spin-tab`) the Ball
// card's `Skin`: `ballSkin: "off"` (`Plain`) before `ballShape` (no preset has
// a marble, so every preset keeps today's look); with it removed the hash is
// the previous `1ca55aa9...981340`. Then (2026-12-05, `feat/motor-torque`)
// the motor's `Torque`: `ballSpinTorque: 1` after `ballSpinDrive` (every
// preset keeps the motor as it was); with it removed the hash is the
// previous `0c9a1ad3...644554`. Then (2026-12-05, `feat/spin-sound-app`) the
// spin sound: `audioSpinSound: "off"`, `audioSpinMarks: 120`,
// `audioSpinWave1: "sawtooth"`, `audioSpinWave2: "square"`, `audioSpinRatio:
// 1.25`, `audioSpinMix: 0.5` after `audioParticleDurationMs` (every preset is
// silent while spinning, as before); with them removed the hash is the
// previous `02508b95...25afdb2`. Then (2026-12-05, `feat/spin-stereo-volume`)
// the spin sound's new default tone (`audioSpinMarks: 60`, `audioSpinWave1:
// "sine"`, `audioSpinWave2: "sine"`; no preset stored a spin sound, so all
// take it, still `off`) and `Volume` per voice: `audioBallVolume: 1`,
// `audioParticleVolume: 1`, `audioSpinVolume: 1` after `audioSpinMix` (0 dB,
// every preset as loud as before). With the three keys removed and the old
// tone (120, "sawtooth", "square") written back the hash is the previous
// `fd145c5e...488122`. Then (same branch, user 2026-12-05) the spin sound on
// by default: `audioSpinSound: "hum"` and `audioSpinVolume` +6 dB
// (1.9952623149688795); old presets follow the default (user's choice). With
// those written back as `"off"` and `1` the hash is the previous
// `ef0c6213...cf78e3`. Then (2026-12-06, `feat/particle-skin-menu`) the
// Particles card's `Skin`, `Skin color`, `Gloss`: `particleSkin: "off"`,
// `particleSkinColor: "tint"`, `particleSkinGloss: "on"` before `ballSkin`
// (no preset has a marble dot, so every preset keeps today's look); with
// them removed the hash is the previous `51b31187...ca548d`. Then (same
// branch) the Ball card's skin colours and `Gloss`: `ballSkinColor: "own"`,
// `ballSkinGloss: "on"` after `ballSkin` (`Marble colors`, gloss on: every
// preset keeps today's look); with them removed the hash is the previous
// `05ad664c...f026da`. Then (2026-12-08, `feat/spin-retrigger`) the spin
// sound's `Retrigger`: `audioSpinRetrigger: false`, `audioSpinPegs: 4`,
// `audioSpinAttackMs: 5`, `audioSpinReleaseMs: 300` after `audioSpinMix`
// (off: every preset sounds as before); with them removed the hash is the
// previous `1c3a9c69...70f9c`. Then (2026-12-11, `feat/impact-attack`) the
// impact voices' `Attack`: `audioBallAttackMs: 1` after `audioBallDurationMs`,
// `audioParticleAttackMs: 1` after `audioParticleDurationMs` (1 ms: every
// preset sounds as before); with them removed the hash is the previous
// `2ea72b3e...8186e`. Then (same branch) `Sound Len.` became `Release`, the
// fall from the peak: `audioBallReleaseMs` after `audioBallAttackMs` in place
// of `audioBallDurationMs` before it, the value 1 ms less (the old attack),
// and the same for the Particle; every preset falls as before. Written back
// as `"audio<Voice>DurationMs":<release + 1>` before the Attack the hash is
// the previous `1f2a6fe8...576d1c`. Then (2026-12-11, `feat/size-spread`)
// `Size spread`: `particleSizeSpread: 0` after `particleRadius` (every dot
// `Size`: every preset as before); with it removed the hash is the previous
// `da196769...459b2e`. Then (2026-12-11, `feat/tilt`) `Tilt`:
// `tiltMode: 'off'` and `tiltStrength: 0.1` after `gravityReaction` (off:
// every preset as before); with them removed the hash is the previous
// `36f748f1...4b1bc9`. Then (2026-12-13, `feat/tilt` stage 2) `Dead zone`:
// `tiltDeadZone: 3` after `tiltStrength` (live only in `Device`: every
// preset as before); with it removed the hash is the previous
// `8c80d459...ff57b9`. Then (2026-12-15, `feature/skin-polish`) `Opacity`
// runs from 0 to 1, opaque at 1 (it was a multiplier up to 1.35 and 1.5):
// `particleShapeOpacity` and `ballShapeOpacity` of every preset converted to
// the same look, to the nearest 0.05 (defaults 0.7 and 0.4). With those two
// keys left out, the text is the same as before (hash `81b0e64b...5284bc`).
// Then (same branch) `particleSkinGlass: 0.3` after `particleSkinGloss` (no
// preset has a marble dot); with it removed the hash is `0ed3e25a...2c4ac6`.
// Then the default `particleShapeOpacity` 0.7 became 1 (the first line of
// the text only; every preset keeps its own).
// Then (2026-12-17, `feature/koi-skin`) the fish's skin: `particleFishSkin:
// "off"`, `particleKoi: "kohaku,showa,ogon"` after `particleSkinGlass`
// (every preset keeps its plain fish); with them removed the hash is the
// previous `e0679273...dfbb05`.
// Then (same branch) `Turn time`: `particleTurnTime: 0` after
// `particleShapeTurn` (0: every preset turns as before); with it removed the
// hash is the previous `7208fd5d...007229`.
// Then (same branch) `Keel`: `particleKeel: 0` after `particleTurnTime` (0:
// every path as before); with it removed the hash is the previous
// `4cfb4dcf...28e4c8`. Then (same branch) the dots' `Weave`:
// `particleWeave: false`, `particleWeaveTurn: 300`, `particleWeaveSight: 1`
// after `particleKeel` (off: every preset as before); with them removed the
// hash is the previous `dc5a398e...f3ba8e`.
// Then (2026-12-20, `feature/larva-in-app`) the soft creatures:
// `particleCrawlerBuild`, `particleCrawlerSkin`, `particleCrawlerPattern`,
// `particleCrawlerSquirm` after `particleShape`, `particleCrawl`,
// `particleCrawlWander`, `particleCrawlTurns`, `particleResistance` (`Crawl`
// 0, `Resistance` off: every preset as before); with them removed the hash
// is the previous `cb01f2b6...dfc5e`. Then (same branch, step 2) the
// snake's rows: `particleCrawlerWave: "off"` after `particleCrawlerSquirm`,
// `particleCrawlSway: "off"`, `particleCrawlPulse: false` after
// `particleCrawlTurns` (all off: every preset as before); with them removed
// the hash is the previous `42ca896e...decfca50`.
// Then (2026-12-23, `feature/ball-card`) the Ball's koi: `ballFishSkin:
// "off"`, `ballKoi: "kohaku"` after `particleKoi` (`Plain`: every preset as
// before); with them removed the hash is the previous `c8dba25d...61fd614`.
// Then (2026-12-25, `feature/ball-crawler`) `Crawler` for the Ball:
// `ballCrawlerBuild`, `ballCrawlerSkin`, `ballCrawlerPattern`,
// `ballCrawlerSquirm`, `ballCrawlerWave` after `ballShape` (no preset has a
// Ball crawler: every preset as before); with them removed (Snap slots
// included) the hash is the previous `c0ae25bf...901f79d`.
const GOLDEN_SHA256 = '97918a60d957cd9833d00ff8684b424b9b5a74e163a1348a7912fed48c486c7a';

export function presetGoldenText() {
  const lines = [JSON.stringify(presetFromSettings(DEFAULT_SETTINGS))];
  for (const preset of [...FACTORY_PRESETS, ...STARTER_USER_PRESETS]) {
    lines.push(JSON.stringify(preset));
    lines.push(JSON.stringify(normalizePresetSettings(preset.settings)));
    lines.push(JSON.stringify(presetFromSettings({ ...DEFAULT_SETTINGS, ...preset.settings })));
  }
  return lines.join('\n');
}

test('factory and starter presets store exactly what they stored before the key table', () => {
  const hash = createHash('sha256').update(presetGoldenText()).digest('hex');
  assert.equal(hash, GOLDEN_SHA256);
});
