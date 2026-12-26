import {
  nextWallTurn,
  wallTurnVelocity,
  weavePushFromAgility,
  weaveRangeFromSight,
  weaveVelocity,
  type WallTurn,
} from './ballWeave';
import { swerveRateFromStrength, swerveVelocity } from './ballSwerve';
import { DOT_WEAVE_MAX_COUNT, DotWeave } from './dotWeave';
import { BallCrawler, type BallHead } from './ballCrawler';
import { Crawlers, type CrawlerScene, type CrawlersSnapshot } from './crawlers';
import { FACING_MIN_SPEED, Facing, keelVelocity } from './facing';
import { motorWallStep, pressMassScale, wallFrictionBounce, wallPressDecel, wallPressSpin } from './wallFriction';
import { BallHand, handModeFromSpinByHand, type HandScene, type HandSpinMode } from './ballHand';
import { driveTime } from './spinTurn';
import { contactMaterial } from './contactMaterials';
import {
  CONTROL_GRAVITY_MAX_ACCEL,
  CONTROL_GRAVITY_STRENGTH,
  coreGravityAcceleration,
  gravityCoreRadius,
  gravityShape,
} from './gravityCore';
import { tiltAcceleration, type DeviceGravity } from './tilt';
import { impactPan } from './impactPan';
import {
  randomDirectionVelocity,
  spiralSpeedFactor,
  startBallPosition,
  type PresetStart,
} from './presetStart';
import {
  OverlapParticles,
  type OverlapBall,
  type OverlapImpact,
  type OverlapParams,
} from './overlapParticles';
import {
  FreeSpotFinder,
  OverlapSeparator,
  PHYSICAL_ENTRY_FRAME_MS,
  PHYSICAL_ENTRY_HANDOVER,
  PHYSICAL_ENTRY_MAX_FRAMES,
  PHYSICAL_FLOW_HEADROOM,
  PHYSICAL_FLOW_PER_STEP,
  PHYSICAL_REST_COVER,
  findCoveredDots,
  needsPhysicalSpread,
  overlapEstimate,
  physicalCapacity,
  physicalEntryBudget,
  physicalTimeLimitMs,
} from './physicalEntry';
import { massScale, meanAreaFactor, newSizeSeed, spreadRadii } from './sizeSpread';
import type {
  CollisionMode,
  DotpingSettings,
  OverlapBallContact,
  OverlapEngine,
} from './settings';

type RapierModule = any;

type BodyRole = 'particle' | 'control' | 'wall-x' | 'wall-y';
// `angle` (rad) and `angvel` (rad/s) are the body's turn and spin; missing
// means 0 (a fresh dot).
type BodyState = { x: number; y: number; vx: number; vy: number; angle?: number; angvel?: number };
// A dot that rests (not simulated, not drawn) under a simulated host dot, at
// a fixed offset from it. `id` and `host` are dot IDs. `angle` is the dot's
// own turn when it went to rest, kept while it rests, so the spin pattern
// does not jump when it comes back.
type RestingDot = { id: number; host: number; dx: number; dy: number; angle: number };
// `Physical collision` entry state for the debug overlay: the TS spread of a
// packed crowd, then resting dots being released, waiting for step headroom,
// or waiting because the field has no free spot.
export type PhysicalEntryState = 'spreading' | 'flow-out' | 'at-limit' | 'field-full';
// Smoothing of the measured Rapier step time (share of each new step).
const STEP_COST_SMOOTHING = 0.2;
// Steps left out of the step time after a build or a change of the dot set,
// so the first step's setup cost does not count.
const STEP_COST_SETTLE_STEPS = 3;
// Steps to wait after a time-limit search found no covered dot, or after
// the flow-out found no free spot.
const LIMIT_RETRY_STEPS = 30;
type PreservedState = {
  control: BodyState;
  particles: BodyState[];
};

export type ImpactEvent = {
  kind: 'ball-wall' | 'particle-wall' | 'ball-particle' | 'particle-particle';
  energy: number;
  // Where it happened across the table: -1 at the left wall, 0 in the
  // middle, 1 at the right wall (`impactPan`). A wall hit is placed at the
  // body's centre, a hit between two bodies midway between their centres.
  pan: number;
};

export type ParticleFormationTarget = {
  x: number;
  y: number;
  vx: number;
  vy: number;
};

export type StepMetrics = {
  durationMs: number;
  // JS work around `world.step`: control drive, linking, gravity / containment, impacts.
  preStepMs: number;
  postStepMs: number;
  lengthUnit: number;
  colliderCount: number;
  // Engine that moved the particles this step: `js` (the TS engine) in
  // `Independent overlap` unless `?ov=rapier`, and during the spread into
  // `Physical collision`.
  overlapEngine?: OverlapEngine;
  // How the TS overlap engine meets a dot (`?bc=`); set with `js` only.
  overlapBallContact?: OverlapBallContact;
  // `Physical collision` entry (see `physicalEntry.ts`): set while a packed
  // crowd is spread, or while dots rest.
  physicalEntry?: PhysicalEntryState;
  // Dots resting under others: not simulated, not drawn.
  restingDots?: number;
  // Set only with `?entry=held` (the first version of the entry).
  physicalEntryMode?: 'held';
  // Target frame rate behind the physics time limit (`?physfps=`), set
  // while `physicalEntry` is.
  physicalTargetFps?: number;
};

export type ParticleDiagnostics = {
  total: number;
  visible: number;
  outOfBounds: number;
  nonFinite: number;
  maxSpeed: number;
  maxOutOfBoundsDistance: number;
  recoveredLastStep: number;
};

export type DotSnapshot = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  speed: number;
  // Turned angle in radians (Rapier `rotation()`). For particles it is read
  // only while `readParticleAngles` is on, and is 0 otherwise.
  angle: number;
  visible: boolean;
  // Where a dot faces (radians), only while `Keel` acts.
  facing?: number;
  // Spin in rad/s (Rapier `angvel()`); the Ball only.
  spin?: number;
};

export type WorldSnapshot = {
  width: number;
  height: number;
  particles: DotSnapshot[];
  controlBall: DotSnapshot;
  // The largest dot radius (`Size spread`; `Size` while every dot is
  // `Size`), so a skin is painted once for the largest dot.
  particleRadiusMax: number;
  collisionMode: CollisionMode;
  // `Shape` `Crawler`: the bodies behind the heads (`crawlers.ts`); left out
  // when the shape is another or the count is past `crawlerMaxCount`.
  crawlers?: CrawlersSnapshot;
  // The Ball's `Shape` `Crawler`: its one body (`ballCrawler.ts`).
  ballCrawler?: CrawlersSnapshot;
  // The grip ring round a held Ball (`Spin & Flick`, `Twist`): its radius,
  // and whether a second finger is turning the Ball.
  gripRing?: { radius: number; turning: boolean };
};

const GROUP_CONTROL = 0x0001;
const GROUP_PARTICLE = 0x0002;
const GROUP_WALL = 0x0004;
const VELOCITY_COMBI_BLEND = 0.52;
const VELOCITY_COMBI_MAX_SPEED = 2400;
const LINK_FLASH_SPEED = 36;
const FLASH_SPIRAL_RADIAL_STEP_SCALE = 0.42;
const PARTICLE_CONTAINMENT_EPSILON = 0.25;
// A held Ball this close to where a wall stops it (px) touches that wall and
// can be pressed on it (`notePress`).
const WALL_PRESS_TOUCH = 2;
// Rapier 0.14's default solver substeps per step.
const RAPIER_SUBSTEPS = 4;
// Impacts at or below this energy make no sound event, from either engine.
const IMPACT_ENERGY_MIN = 12;

function groups(membership: number, filter: number) {
  return (membership << 16) | filter;
}

function isWallRole(role: BodyRole) {
  return role === 'wall-x' || role === 'wall-y';
}

// One trial-engine particle behind the small part of Rapier's body API that
// the shared velocity rules use, so gravity, linking, weave, starts and
// snapshots work unchanged on both engines.
class OverlapParticleBody {
  constructor(
    private readonly store: OverlapParticles,
    private readonly index: number,
  ) {}

  translation() {
    return { x: this.store.x[this.index], y: this.store.y[this.index] };
  }

  linvel() {
    return { x: this.store.vx[this.index], y: this.store.vy[this.index] };
  }

  setTranslation(position: { x: number; y: number }) {
    this.store.x[this.index] = position.x;
    this.store.y[this.index] = position.y;
  }

  setLinvel(velocity: { x: number; y: number }) {
    this.store.vx[this.index] = velocity.x;
    this.store.vy[this.index] = velocity.y;
  }

  // Spin in rad/s and the turned angle, like Rapier's `angvel()` / `rotation()`.
  angvel() {
    return this.store.angvel[this.index];
  }

  rotation() {
    return this.store.angle[this.index];
  }

  // Damping is read from the settings every step.
  setLinearDamping() {}
  setAngularDamping() {}
}

export class DotpingPhysicsWorld {
  private world!: any;
  private eventQueue!: any;
  private particles: any[] = [];
  // Particle angles cost one WASM read per body on Rapier, so the snapshot
  // reads them only while something draws them (shape `Turn` = `Spin`).
  readParticleAngles = false;
  // Set while the TS engine moves the particles (see `StepMetrics.overlapEngine`).
  private overlap: OverlapParticles | null = null;
  // `Physical collision` entry (spec `Safe Entry Into Physical Collision`):
  // frames spent spreading a packed crowd with the TS engine (-1 when not
  // spreading); the ID of each simulated dot, aligned with `particles`; the
  // resting dots; Rapier's smoothed step time (-1 until measured); steps
  // left out of it; steps to wait before the next time-limit search and before
  // the next free-spot search; and what the resting dots wait for.
  private entryFrames = -1;
  private ids: number[] = [];
  private resting: RestingDot[] = [];
  // Legacy entry (`?entry=held`): tail dots held off the field, with their
  // states as they were when held.
  private held: Array<{ id: number; state: BodyState }> = [];
  private stepCostMs = -1;
  private settleSteps = 0;
  private limitWait = 0;
  private flowWait = 0;
  private restState: 'flow-out' | 'at-limit' | 'field-full' = 'at-limit';
  private readonly separator = new OverlapSeparator();
  // One collider per body: it meets walls and other bodies alike. The
  // `Multiply` combine rule on the walls keeps `Wall Bounce` and `Contact
  // Bounce` apart (see `material()`).
  private particleColliders: any[] = [];
  private controlBall!: any;
  private controlCollider: any = null;
  private wallColliders: any[] = [];
  private colliderRoles = new Map<number, BodyRole>();
  private settings: DotpingSettings;
  private pointerActive = false;
  // `Tilt` `Device`: the sensor's filtered gravity in screen axes, set by
  // the app each frame; null without a reading (`setDeviceGravity`).
  private deviceGravity: DeviceGravity | null = null;
  // Where each dot faces, by ID; empty unless `Keel` acts.
  private facings: (Facing | undefined)[] = [];
  // The dots' `Weave`; null while it is off.
  private dotWeave: DotWeave | null = null;
  private readonly crawlers = new Crawlers();
  private readonly ballCrawler = new BallCrawler();
  private weaveWallTurn: WallTurn | null = null;
  private weaveLastSpeed = 0;
  private pointerX = 0;
  private pointerY = 0;
  // The fingers' ways to spin the Ball, and the motor (`ballHand.ts`). Its
  // way comes from `Spin by hand`, unless `Spin Lab` chose one.
  private readonly hand = new BallHand();
  private handModeChosen: HandSpinMode | null = null;
  // `overlayBallSpin`: whether an overlay asked for it, and its value.
  private overlaySpinWanted = false;
  private overlaySpinValue = 0;
  // A held Ball pressed on a wall: how hard on each axis (0 to 1, in Ball
  // radii past the wall), and which way the wall faces (`wallPressSpin`).
  private pressX = 0;
  private pressNx = 0;
  private pressY = 0;
  private pressNy = 0;
  private particleDiagnostics: ParticleDiagnostics = emptyParticleDiagnostics();
  private diagnosticsEnabled = false;
  private controlBallPresent = true;
  // `Size spread`: the draw behind the dots' sizes (new on every load and
  // every opened preset, fixed by `?pseed=`), and each dot's radius by ID;
  // empty while every dot is `Size`.
  private sizeSeed = newSizeSeed();
  private fixedSizeSeed: number | null = null;
  private radii = new Float64Array(0);
  private radiusRange = { min: 0, max: 0 };

  constructor(
    private readonly rapier: RapierModule,
    private widthValue: number,
    private heightValue: number,
    settings: DotpingSettings,
  ) {
    this.settings = { ...settings };
    this.syncHandMode();
    this.rebuild();
  }

  // A new draw of the dots' sizes (a preset opened); `?pseed=` keeps one.
  drawSizesAnew() {
    this.sizeSeed = this.fixedSizeSeed ?? newSizeSeed();
    if (this.settings.particleSizeSpread > 0) {
      this.rebuild(this.captureState());
    }
  }

  // `?pseed=`: one fixed draw, for checks (null: a new draw each time).
  fixSizeSeed(seed: number | null) {
    this.fixedSizeSeed = seed;
    if (seed !== null && seed !== this.sizeSeed) {
      this.drawSizesAnew();
    }
  }

  // The draw now, for the overlay.
  get sizeSeedValue() {
    return this.sizeSeed;
  }

  // The smallest and largest dot radius now.
  get particleRadiusRange() {
    return { ...this.radiusRange };
  }

  // Dot `id`'s radius.
  private radiusOf(id: number) {
    return this.radii.length > 0 ? this.radii[id] : this.settings.particleRadius;
  }

  // One radius standing for the crowd in the entry's grid measures (a dot
  // of the mean area; `Size` while every dot is `Size`).
  private crowdRadius() {
    const size = this.settings.particleRadius;
    return this.radii.length > 0 ? size * Math.sqrt(meanAreaFactor(this.settings.particleSizeSpread)) : size;
  }

  // Gives a TS store the sizes of the dots it holds (`this.ids`).
  private sizeStore(store: OverlapParticles) {
    store.setSizes(
      this.radii.length > 0 ? this.ids.map((id) => this.radii[id]) : null,
      this.settings.particleRadius,
    );
  }

  // `Spin Lab`: the way the fingers spin the Ball, in place of `Spin by
  // hand`; null goes back to the setting.
  setHandSpinMode(mode: HandSpinMode | null) {
    this.handModeChosen = mode ? { ...mode } : null;
    this.syncHandMode();
  }

  // The way the fingers spin the Ball now, for the overlay.
  get handSpinMode(): HandSpinMode {
    return this.hand.mode;
  }

  private syncHandMode() {
    this.hand.setMode(this.handModeChosen ?? handModeFromSpinByHand(this.settings.ballSpinByHand));
  }

  // What the hand needs of the Ball and the holding finger.
  private handScene(): HandScene {
    return {
      ball: this.controlBallPresent ? this.controlBall : null,
      radius: this.settings.controlBallRadius,
      touchBall: this.settings.controlBallMode === 'touch',
      pointer: { active: this.pointerActive, x: this.pointerX, y: this.pointerY },
    };
  }

  // The Ball's spin now (rad/s, clockwise positive), read on the spot (for
  // tests; overlays use `overlayBallSpin`).
  get ballSpin(): number {
    return this.controlBallPresent ? this.controlBall.angvel() : 0;
  }

  // The Ball's spin for the overlays, as the last step left it. The step
  // reads it, not the overlay: on iPad Safari (WebKit 27.2, 2026-12-03)
  // Rapier's spin read traps ("Unreachable code should not be executed")
  // when the overlay makes it, while the same read inside the step works
  // (`docs/troubleshooting.md`). Asked for once, it is read every step.
  get overlayBallSpin(): number {
    this.overlaySpinWanted = true;
    return this.controlBallPresent ? this.overlaySpinValue : 0;
  }

  // How hard the finger presses the held Ball on a wall now (0 to 1; the
  // harder of two walls in a corner), as the last step left it. A plain
  // number: no Rapier read.
  get wallPress(): number {
    return Math.max(this.pressX, this.pressY);
  }

  get particleCount() {
    return this.particles.length;
  }

  get lengthUnit() {
    return this.settings.rapierLengthUnit;
  }

  get overlapEngine(): OverlapEngine {
    return this.overlap ? 'js' : 'rapier';
  }

  // Set only while the TS overlap engine runs.
  get overlapBallContact(): OverlapBallContact | undefined {
    return this.overlap ? this.settings.overlapBallContact : undefined;
  }

  get physicalEntry(): PhysicalEntryState | null {
    if (this.entryFrames >= 0) {
      return 'spreading';
    }
    if (this.resting.length > 0) {
      return this.restState;
    }
    return null;
  }

  // Dots resting under others (not simulated, not drawn); `particleCount`
  // counts the simulated ones.
  get restingParticleCount() {
    return this.resting.length + this.held.length;
  }

  private get legacyEntry() {
    return this.settings.physicalEntryMode === 'held';
  }

  get colliderCount() {
    return this.world?.colliders?.len?.() ?? 0;
  }

  getParticleDiagnostics() {
    return { ...this.particleDiagnostics };
  }

  setDiagnosticsEnabled(enabled: boolean) {
    this.diagnosticsEnabled = enabled;
  }

  // `fresh`: build the scene anew instead of keeping it, as `reset` does,
  // so nothing of the previous state carries over (a preset switch, spec
  // `Proposed: a preset switch starts the work from its initial state`).
  updateSettings(settings: DotpingSettings, fresh = false) {
    const preserved = fresh ? undefined : this.captureState();
    const previous = this.settings;
    this.settings = { ...settings };
    this.syncHandMode();

    if (fresh) {
      this.rebuild();
      return;
    }
    if (needsWorldRebuild(previous, this.settings)) {
      this.rebuild(preserved);
      return;
    }

    this.applyRuntimeSettings();
    this.syncControlBallPresence();
  }

  // `remap` maps body positions proportionally to the new size (View Scale
  // `Fit`); otherwise bodies keep their positions and are clamped (`1:1`).
  resize(width: number, height: number, remap = false) {
    const preserved = this.captureState();
    if (preserved && remap) {
      const sx = width / Math.max(this.widthValue, 1);
      const sy = height / Math.max(this.heightValue, 1);
      const map = (state: BodyState): BodyState => ({ ...state, x: state.x * sx, y: state.y * sy });
      preserved.control = map(preserved.control);
      preserved.particles = preserved.particles.map(map);
    }
    this.widthValue = width;
    this.heightValue = height;
    this.rebuild(preserved);
  }

  reset() {
    this.rebuild();
  }

  arrangeFlashParticles() {
    this.wakeRestingDots();
    if (this.particles.length <= 0) {
      return;
    }

    const positions = this.spiralParticlePositions();
    for (let index = 0; index < this.particles.length; index += 1) {
      const particle = this.particles[index];
      const position = positions[index];
      const pulse = index === 0 ? 0 : LINK_FLASH_SPEED * (0.65 + ((index % 5) * 0.07));
      particle.setTranslation({ x: position.x, y: position.y }, true);
      particle.setLinvel({ x: position.tx * pulse, y: position.ty * pulse }, true);
    }
    this.guardPhysicalEntry();
  }

  // Puts the scene in a preset's start state. The Ball goes first, because the
  // spiral winds around it. `nameTargets` holds the name layout; without it a
  // `name` start falls back to the scatter. Settings stay as they are.
  applyStart(
    start: PresetStart,
    nameTargets: ParticleFormationTarget[] | null = null,
    random: () => number = Math.random,
  ) {
    this.wakeRestingDots();
    this.facings = [];
    const radius = this.settings.controlBallRadius;
    const ball = startBallPosition(start, this.widthValue, this.heightValue, radius);
    // An absent Ball (`Touch`) keeps its place but must not drift while hidden.
    const ballVelocity = this.controlBallPresent
      ? randomDirectionVelocity(start.ballSpeed, random)
      : { vx: 0, vy: 0 };
    this.controlBall.setTranslation(ball, true);
    this.controlBall.setLinvel({ x: ballVelocity.vx, y: ballVelocity.vy }, true);
    this.weaveWallTurn = null;
    this.weaveLastSpeed = Math.hypot(ballVelocity.vx, ballVelocity.vy);

    const count = this.particles.length;
    if (count <= 0) {
      return;
    }

    const useName = start.formation === 'name' && nameTargets !== null && nameTargets.length > 0;
    const spiral = start.formation === 'spiral' ? this.spiralParticlePositions() : null;
    const scatter = !spiral && !useName ? this.particlePositions() : null;
    for (let index = 0; index < count; index += 1) {
      let x: number;
      let y: number;
      let velocity: { vx: number; vy: number };
      if (spiral) {
        const position = spiral[index];
        const speed = start.particleSpeed * spiralSpeedFactor(index);
        x = position.x;
        y = position.y;
        velocity = { vx: position.tx * speed, vy: position.ty * speed };
      } else {
        const target = useName ? nameTargets![index % nameTargets!.length] : scatter![index];
        x = clampToPlayfield(target.x, this.radiusOf(index), this.widthValue);
        y = clampToPlayfield(target.y, this.radiusOf(index), this.heightValue);
        velocity = randomDirectionVelocity(start.particleSpeed, random);
      }
      const particle = this.particles[index];
      particle.setTranslation({ x, y }, true);
      particle.setLinvel({ x: velocity.vx, y: velocity.vy }, true);
    }
    this.guardPhysicalEntry();
    this.crawlers.restart(this.crawlerScene());
    this.ballCrawler.restart();
  }

  // Same jittered-grid scatter that a freshly built scene starts with.
  arrangeRandomParticles() {
    this.wakeRestingDots();
    if (this.particles.length <= 0) {
      return;
    }

    const positions = this.particlePositions();
    const count = Math.min(this.particles.length, positions.length);
    for (let index = 0; index < count; index += 1) {
      const particle = this.particles[index];
      const position = positions[index];
      particle.setTranslation({ x: position.x, y: position.y }, true);
      particle.setLinvel({ x: position.vx, y: position.vy }, true);
    }
    this.guardPhysicalEntry();
  }

  arrangeParticlesToTargets(targets: ParticleFormationTarget[]) {
    this.wakeRestingDots();
    if (this.particles.length <= 0 || targets.length <= 0) {
      return false;
    }

    for (let index = 0; index < this.particles.length; index += 1) {
      const particle = this.particles[index];
      const target = targets[index % targets.length];
      const radius = this.radiusOf(index);
      particle.setTranslation(
        {
          x: clampToPlayfield(target.x, radius, this.widthValue),
          y: clampToPlayfield(target.y, radius, this.heightValue),
        },
        true,
      );
      particle.setLinvel({ x: target.vx, y: target.vy }, true);
    }

    this.guardPhysicalEntry();
    return true;
  }

  setPointer(active: boolean, x: number, y: number) {
    const wasActive = this.pointerActive;
    this.pointerActive = active;
    this.pointerX = x;
    this.pointerY = y;

    if (this.settings.controlBallMode === 'touch') {
      if (active && !wasActive) {
        this.showTouchControlBall(x, y);
      } else if (!active && wasActive) {
        this.hideTouchControlBall();
      }
    }

    this.hand.pointerChanged(this.handScene(), wasActive);
  }

  // The grip ring's least radius in world px (from `GRIP_RING_RADIUS` CSS px).
  // `Tilt` `Device`: the device's gravity for the coming steps (`tilt.ts`).
  setDeviceGravity(gravity: DeviceGravity | null) {
    this.deviceGravity = gravity;
  }

  setGripRingRadius(radius: number) {
    this.hand.setGripRingRadius(radius);
  }

  // The second finger (`Spin & Flick`, `Twist`); see `BallHand`.
  setTurnPointer(active: boolean, x: number, y: number) {
    this.hand.setTurnPointer(this.handScene(), active, x, y);
  }

  // `Twist`: the first finger lifts while a turning second finger stays; the
  // second finger now holds the Ball where it is. Returns false when there
  // is nothing to hand over; the first finger then simply lets go.
  handOverTurnPointer() {
    const holder = this.hand.handOverTurnPointer(this.handScene());
    if (!holder) {
      return false;
    }
    this.pointerX = holder.x;
    this.pointerY = holder.y;
    return true;
  }

  step(dt: number): { impacts: ImpactEvent[]; metrics: StepMetrics } {
    const preStartedAt = performance.now();
    this.world.timestep = dt;
    this.hand.track(this.handScene(), dt);
    this.driveControlBall(dt);
    const handScene = this.handScene();
    const drive = this.settings.ballSpinMotor ? this.settings.ballSpinDrive : null;
    const driveSeconds = driveTime(this.settings.controlBallMass, handScene.radius, this.settings.ballSpinTorque);
    // A motor and one wall pressing on the Ball are solved together
    // (`motorWallStep`); otherwise the motor, then the wall.
    const motorAtWall = drive !== null && this.motorMeetsOneWall();
    this.hand.applySpin(handScene, motorAtWall ? null : drive, dt, driveSeconds);
    this.applyWallPress(dt, motorAtWall && drive !== null ? { free: drive, time: driveSeconds } : null);
    this.applyVelocityCombi(dt);
    this.applyControlGravity(dt);
    this.applyTilt(dt);
    this.applyBallWeave(dt);
    this.applyBallSwerve(dt);
    // `Crawl` and `Resistance` around the dots' `Weave` (`crawlers.ts`).
    this.crawlers.before(dt, this.crawlerScene(), () => this.applyParticleWeave(dt));
    this.applyParticleKeel(dt);

    const startedAt = performance.now();
    const overlap = this.overlap;
    const ballEnd = overlap && this.settings.overlapBallContact === 'impact'
      ? overlap.walkBall(dt, this.dampedOverlapBall(dt), this.overlapParams())
      : null;
    if (ballEnd) {
      // The walk has done the Ball's whole step, walls included; Rapier only
      // turns it by its spin.
      this.controlBall.setTranslation({ x: ballEnd.x, y: ballEnd.y }, true);
      this.controlBall.setLinvel({ x: 0, y: 0 }, true);
      this.controlBall.setAngvel(ballEnd.angvel, true);
    } else if (overlap && this.settings.overlapBallContact !== 'impact') {
      const ballVelocity = overlap.solveBall(dt, this.overlapBall(), this.overlapParams());
      if (ballVelocity) {
        this.controlBall.setLinvel({ x: ballVelocity.vx, y: ballVelocity.vy }, true);
        this.controlBall.setAngvel(ballVelocity.angvel, true);
        if (ballVelocity.dx !== 0 || ballVelocity.dy !== 0) {
          const position = this.controlBall.translation();
          this.controlBall.setTranslation(
            { x: position.x + ballVelocity.dx, y: position.y + ballVelocity.dy },
            true,
          );
        }
      }
    }
    this.world.step(this.eventQueue);
    if (ballEnd) {
      const damping = this.settings.controlBallLinearDamping;
      const rest = (1 + (dt * damping) / RAPIER_SUBSTEPS) / (1 + dt * damping);
      this.controlBall.setTranslation({ x: ballEnd.x, y: ballEnd.y }, true);
      this.controlBall.setLinvel({ x: ballEnd.vx * rest, y: ballEnd.vy * rest }, true);
    }
    const overlapImpacts: OverlapImpact[] = [];
    if (overlap) {
      overlap.integrate(dt, this.overlapBall(), this.overlapParams(), overlapImpacts);
    }
    const endedAt = performance.now();
    this.containControlBall();
    this.containParticles();
    this.crawlers.after(dt, this.crawlerScene());
    this.ballCrawler.after(dt, this.settings, this.ballHead(), this.controlBallPresent);
    const impacts = this.collectImpacts(ballEnd !== null);
    if (ballEnd) {
      for (const hit of ballEnd.wallHits) {
        overlapImpacts.push({
          kind: 'ball-wall',
          energy: hit.energy,
          pan: impactPan(hit.x, this.widthValue),
        });
      }
    }
    for (const impact of overlapImpacts) {
      if (impact.energy > IMPACT_ENERGY_MIN) {
        impacts.push(impact);
      }
    }
    const spreading = this.entryFrames >= 0;
    if (spreading) {
      this.advancePhysicalEntry();
    } else if (!overlap && this.settings.collisionMode === 'collision-physical' && !this.legacyEntry) {
      this.keepPhysicsTimeLimit(endedAt - startedAt);
    }
    const entry = spreading ? 'spreading' : this.physicalEntry;
    if (this.overlaySpinWanted && this.controlBallPresent) {
      this.overlaySpinValue = this.controlBall.angvel();
    }
    return {
      impacts,
      metrics: {
        durationMs: endedAt - startedAt,
        preStepMs: startedAt - preStartedAt,
        postStepMs: performance.now() - endedAt,
        lengthUnit: this.settings.rapierLengthUnit,
        colliderCount: this.colliderCount,
        overlapEngine: overlap ? 'js' : 'rapier',
        ...(overlap ? { overlapBallContact: this.settings.overlapBallContact } : {}),
        ...(entry ? { physicalEntry: entry } : {}),
        ...(this.restingParticleCount > 0 ? { restingDots: this.restingParticleCount } : {}),
        ...(this.legacyEntry ? { physicalEntryMode: 'held' as const } : {}),
        ...(entry && !this.legacyEntry ? { physicalTargetFps: this.settings.physicalTargetFps } : {}),
      },
    };
  }

  // One frame of the spread: push overlapping particles apart for a bounded
  // time; dots still covered after it rest. Rapier takes over once the crowd
  // has some room. When the frames run out, every dot that still overlaps a
  // dot drawn above it rests first, so Rapier never receives a packed crowd.
  private advancePhysicalEntry() {
    const store = this.overlap;
    if (!store) {
      this.entryFrames = -1;
      return;
    }
    const radius = this.crowdRadius();
    const target = physicalEntryBudget(store.count) * PHYSICAL_ENTRY_HANDOVER;
    const startedAt = performance.now();
    let estimate: number;
    do {
      this.separator.pass(
        store.x, store.y, store.count, this.settings.particleRadius, this.widthValue, this.heightValue,
        store.vx, store.vy, store.radius,
      );
      estimate = overlapEstimate(store.x, store.y, store.count, radius);
    } while (estimate > target && performance.now() - startedAt < PHYSICAL_ENTRY_FRAME_MS);
    this.entryFrames += 1;

    if (this.legacyEntry) {
      // The first version: hand over whatever the spread reached.
      if (estimate <= target || this.entryFrames >= PHYSICAL_ENTRY_MAX_FRAMES) {
        this.handOverToRapier();
      }
      return;
    }
    if (estimate > target) {
      const last = this.entryFrames >= PHYSICAL_ENTRY_MAX_FRAMES;
      this.restDots(
        findCoveredDots(store.x, store.y, this.ids, store.count, radius, last ? 1 : PHYSICAL_REST_COVER),
        store.x,
        store.y,
      );
      if (!last) {
        return;
      }
    }
    this.handOverToRapier();
  }

  // The spread is done: the simulated dots become Rapier bodies in the same
  // world (walls and Ball stay), and the resting dots keep their hosts.
  private handOverToRapier() {
    const store = this.overlap;
    this.overlap = null;
    this.entryFrames = -1;
    this.particles = [];
    this.particleColliders = [];
    if (store) {
      for (let index = 0; index < store.count; index += 1) {
        this.addRapierParticle(
          store.x[index], store.y[index], store.vx[index], store.vy[index], store.angle[index], store.angvel[index],
          this.ids[index],
        );
      }
    }
    this.restartStepCost();
  }

  private restartStepCost() {
    this.stepCostMs = -1;
    this.settleSteps = STEP_COST_SETTLE_STEPS;
    this.limitWait = 0;
    this.flowWait = 0;
    this.restState = 'at-limit';
  }

  // Physics time limit in `Physical collision`: above it, covered dots
  // rest; well below it, resting dots flow out. Between the two nothing
  // changes, so the count does not swing.
  private keepPhysicsTimeLimit(costMs: number) {
    if (this.settleSteps > 0) {
      this.settleSteps -= 1;
      return;
    }
    this.stepCostMs = this.stepCostMs < 0
      ? costMs
      : this.stepCostMs + (costMs - this.stepCostMs) * STEP_COST_SMOOTHING;
    const cost = this.stepCostMs;
    const limitMs = physicalTimeLimitMs(this.settings.physicalTargetFps);
    if (cost >= limitMs * PHYSICAL_FLOW_HEADROOM) {
      this.restState = 'at-limit';
    }
    if (cost > limitMs) {
      if (this.limitWait > 0) {
        this.limitWait -= 1;
        return;
      }
      // About as many as bring the step back under the limit, at most half.
      const count = this.particles.length;
      const share = Math.min(1 - limitMs / cost, 0.5);
      const limit = Math.max(1, Math.ceil(count * share));
      const { xs, ys } = this.particlePositionArrays();
      const rested = this.restDots(
        findCoveredDots(xs, ys, this.ids, count, this.crowdRadius(), PHYSICAL_REST_COVER, limit),
        xs,
        ys,
      );
      if (rested > 0) {
        this.restartStepCost();
      } else {
        this.limitWait = LIMIT_RETRY_STEPS;
      }
      return;
    }
    if (this.resting.length > 0 && cost < limitMs * PHYSICAL_FLOW_HEADROOM) {
      if (this.flowWait > 0) {
        this.flowWait -= 1;
        return;
      }
      const { released, full } = this.releaseRestingDots(PHYSICAL_FLOW_PER_STEP);
      if (full) {
        this.flowWait = LIMIT_RETRY_STEPS;
      }
      this.restState = released > 0 ? 'flow-out' : 'field-full';
    }
  }

  // Positions of the simulated dots, in `particles` order.
  private particlePositionArrays() {
    const count = this.particles.length;
    const xs = new Float64Array(count);
    const ys = new Float64Array(count);
    for (let index = 0; index < count; index += 1) {
      const position = this.particles[index].translation();
      xs[index] = position.x;
      ys[index] = position.y;
    }
    return { xs, ys };
  }

  // Puts the simulated dots that `host` marks (per `particles` index, the
  // index of the covering dot, or -1) to rest under their hosts. Dots that
  // already rested under a dot that now rests move to its host. Returns the
  // number of dots put to rest.
  private restDots(host: Int32Array, xs: ArrayLike<number>, ys: ArrayLike<number>) {
    const moved = new Map<number, RestingDot>();
    for (let index = 0; index < host.length; index += 1) {
      const over = host[index];
      if (over >= 0) {
        moved.set(this.ids[index], {
          id: this.ids[index],
          host: this.ids[over],
          dx: xs[index] - xs[over],
          dy: ys[index] - ys[over],
          angle: this.particles[index].rotation(),
        });
      }
    }
    if (moved.size === 0) {
      return 0;
    }
    for (const dot of this.resting) {
      const hostRest = moved.get(dot.host);
      if (hostRest) {
        dot.host = hostRest.host;
        dot.dx += hostRest.dx;
        dot.dy += hostRest.dy;
      }
    }
    this.resting.push(...moved.values());

    const keep: number[] = [];
    for (let index = 0; index < host.length; index += 1) {
      if (host[index] < 0) {
        keep.push(index);
      }
    }
    const store = this.overlap;
    if (store) {
      const next = new OverlapParticles(keep.length);
      this.particles = keep.map((index, slot) => {
        next.set(slot, store.x[index], store.y[index], store.vx[index], store.vy[index]);
        next.angle[slot] = store.angle[index];
        next.angvel[slot] = store.angvel[index];
        return new OverlapParticleBody(next, slot);
      });
      this.overlap = next;
      this.ids = keep.map((index) => this.ids[index]);
      this.sizeStore(next);
      return moved.size;
    }
    for (let index = 0; index < host.length; index += 1) {
      if (host[index] >= 0) {
        this.colliderRoles.delete(this.particleColliders[index].handle);
        this.world.removeRigidBody(this.particles[index]);
      }
    }
    this.particles = keep.map((index) => this.particles[index]);
    this.particleColliders = keep.map((index) => this.particleColliders[index]);
    this.ids = keep.map((index) => this.ids[index]);
    return moved.size;
  }

  // Releases up to `limit` resting dots into Rapier, each at the free spot
  // nearest to where it rests, with its host's velocity. The last to rest
  // come out first. Stops when the field has no free spot left (`full`).
  private releaseRestingDots(limit: number) {
    const { xs, ys } = this.particlePositionArrays();
    const slotOf = new Map<number, number>();
    this.ids.forEach((id, index) => slotOf.set(id, index));
    const ball = this.controlBallPresent
      ? { ...this.controlBall.translation(), radius: this.settings.controlBallRadius }
      : null;
    const finder = new FreeSpotFinder(
      xs, ys, xs.length, this.crowdRadius(), this.widthValue, this.heightValue, ball,
    );
    let released = 0;
    let full = false;
    while (released < limit && this.resting.length > 0) {
      const dot = this.resting[this.resting.length - 1];
      // A host is always simulated; without one, the dot comes out near the
      // middle of the field.
      const slot = slotOf.get(dot.host);
      const spot = slot === undefined
        ? finder.find(this.widthValue / 2, this.heightValue / 2)
        : finder.find(xs[slot] + dot.dx, ys[slot] + dot.dy);
      if (!spot) {
        full = true;
        break;
      }
      this.resting.pop();
      const host = slot === undefined ? null : this.particles[slot];
      const velocity = host ? host.linvel() : { x: 0, y: 0 };
      this.addRapierParticle(spot.x, spot.y, velocity.x, velocity.y, dot.angle, host ? host.angvel() : 0, dot.id);
      this.ids.push(dot.id);
      released += 1;
    }
    return { released, full };
  }

  // Brings every resting dot back and restores ID order, so a start or an
  // arrangement places all `Count` dots in order. The crowd is measured
  // again afterwards (`guardPhysicalEntry`).
  private wakeRestingDots() {
    const ordered = this.ids.every((id, index) => id === index);
    if (this.resting.length === 0 && this.held.length === 0 && ordered) {
      return;
    }
    this.rebuild(this.captureState(), { plain: true });
  }

  // After a start or arrangement moved Rapier particles: a packed result
  // goes through the spread like any other entry.
  private guardPhysicalEntry() {
    if (
      this.settings.collisionMode !== 'collision-physical' ||
      this.overlap ||
      this.particles.length <= 1
    ) {
      return;
    }
    const xs = new Float64Array(this.particles.length);
    const ys = new Float64Array(this.particles.length);
    this.particles.forEach((particle, index) => {
      const position = particle.translation();
      xs[index] = position.x;
      ys[index] = position.y;
    });
    if (needsPhysicalSpread(xs, ys, xs.length, this.crowdRadius())) {
      this.rebuild(this.captureState());
    }
  }

  // The Ball as the TS engine sees it; null while it is absent (`Touch`).
  private overlapBall(): OverlapBall | null {
    if (!this.controlBallPresent) {
      return null;
    }
    const position = this.controlBall.translation();
    const velocity = this.controlBall.linvel();
    return {
      x: position.x,
      y: position.y,
      vx: velocity.x,
      vy: velocity.y,
      radius: this.settings.controlBallRadius,
      mass: this.settings.controlBallMass,
      friction: this.settings.controlBallFriction,
      angvel: this.controlBall.angvel(),
      held: this.pointerActive,
    };
  }

  // The Ball at its moving speed in this step. Rapier damps a body once per
  // step, and the first of its solver substeps already counts for the motion;
  // this also is why a damped Ball trails the pointer.
  private dampedOverlapBall(dt: number): OverlapBall | null {
    const ball = this.overlapBall();
    if (ball) {
      const damping = 1 / (1 + (dt * this.settings.controlBallLinearDamping) / RAPIER_SUBSTEPS);
      ball.vx *= damping;
      ball.vy *= damping;
    }
    return ball;
  }

  private overlapParams(): OverlapParams {
    return {
      width: this.widthValue,
      height: this.heightValue,
      radius: this.settings.particleRadius,
      mass: this.settings.particleMass,
      friction: this.settings.particleFriction,
      restitution: this.material().contactRestitution,
      wallRestitution: this.settings.wallRestitution,
      wallFriction: this.settings.wallFriction,
      linearDamping: this.settings.particleLinearDamping,
      angularDamping: this.settings.particleSpinDamping,
      ballContact: this.settings.overlapBallContact,
    };
  }

  // The Ball as the head of its `Crawler` (`ballCrawler.ts`).
  private ballHead(): BallHead {
    const { x, y } = this.controlBall.translation();
    const velocity = this.controlBall.linvel();
    return { x, y, vx: velocity.x, vy: velocity.y, radius: this.settings.controlBallRadius };
  }

  // Particles in ID order, so each dot keeps its colour and drawing order.
  // Resting dots are included at their hosts with `visible: false`.
  snapshot(): WorldSnapshot {
    const gripRing = this.hand.ring(this.handScene());
    const angles = this.readParticleAngles;
    const particles: DotSnapshot[] = new Array(this.particles.length + this.resting.length + this.held.length);
    for (let index = 0; index < this.particles.length; index += 1) {
      const body = this.particles[index];
      const pos = body.translation();
      const vel = body.linvel();
      particles[this.ids[index]] = {
        x: pos.x,
        y: pos.y,
        vx: vel.x,
        vy: vel.y,
        radius: this.radiusOf(this.ids[index]),
        speed: Math.hypot(vel.x, vel.y),
        angle: angles ? body.rotation() : 0,
        visible: true,
      };
      const facing = this.facings[this.ids[index]];
      if (facing) {
        particles[this.ids[index]].facing = facing.angle;
      }
    }
    for (const dot of this.resting) {
      const host = particles[dot.host];
      particles[dot.id] = {
        ...host, x: host.x + dot.dx, y: host.y + dot.dy, radius: this.radiusOf(dot.id), angle: dot.angle, visible: false,
      };
    }
    for (const { id, state } of this.held) {
      particles[id] = {
        ...state,
        radius: this.radiusOf(id),
        speed: Math.hypot(state.vx, state.vy),
        angle: state.angle ?? 0,
        visible: false,
      };
    }

    const controlPosition = this.controlBall.translation();
    const controlVelocity = this.controlBall.linvel();
    const crawlers = this.crawlers.snapshot(this.settings);
    const ballCrawler = this.ballCrawler.snapshot(this.settings, this.ballHead(), this.controlBallPresent);
    return {
      width: this.widthValue,
      height: this.heightValue,
      particles,
      controlBall: {
        x: controlPosition.x,
        y: controlPosition.y,
        vx: controlVelocity.x,
        vy: controlVelocity.y,
        radius: this.settings.controlBallRadius,
        speed: Math.hypot(controlVelocity.x, controlVelocity.y),
        angle: this.controlBall.rotation(),
        visible: this.controlBallPresent,
        spin: this.controlBall.angvel(),
      },
      particleRadiusMax: this.radiusRange.max,
      collisionMode: this.settings.collisionMode,
      ...(crawlers ? { crawlers } : {}),
      ...(ballCrawler ? { ballCrawler } : {}),
      ...(gripRing ? { gripRing } : {}),
    };
  }

  // `entry.plain`: every dot becomes a Rapier body without measuring the
  // crowd (a start or arrangement measures it after moving the dots).
  private rebuild(preserved?: PreservedState, entry?: { plain: boolean }) {
    this.colliderRoles.clear();
    this.particles = [];
    this.overlap = null;
    this.entryFrames = -1;
    this.ids = [];
    this.resting = [];
    this.held = [];
    if (!preserved) {
      this.facings = [];
    }
    this.dotWeave = null;
    this.restartStepCost();
    this.particleColliders = [];
    this.wallColliders = [];
    this.controlCollider = null;
    // Rapier worlds live in WASM memory, which the JS garbage collector never
    // reclaims; without `free()` every resize, rebuild or preset change leaked
    // a whole world. Nothing keeps a handle into the old world past this point.
    this.eventQueue?.free();
    this.world?.free();
    this.world = new this.rapier.World({ x: 0, y: 0 });
    this.world.lengthUnit = this.settings.rapierLengthUnit;
    this.eventQueue = new this.rapier.EventQueue(true);

    this.radii = this.settings.particleSizeSpread > 0
      ? spreadRadii(this.settings.particleCount, this.settings.particleRadius, this.settings.particleSizeSpread, this.sizeSeed)
      : new Float64Array(0);
    this.radiusRange = { min: this.settings.particleRadius, max: this.settings.particleRadius };
    if (this.radii.length > 0) {
      this.radiusRange = { min: Infinity, max: 0 };
      for (const radius of this.radii) {
        this.radiusRange.min = Math.min(this.radiusRange.min, radius);
        this.radiusRange.max = Math.max(this.radiusRange.max, radius);
      }
    }
    this.createWalls();
    this.createControlBall(preserved?.control);
    this.createParticles(preserved?.particles, entry);
    this.syncControlBallPresence();
    if (!preserved) {
      this.crawlers.restart(this.crawlerScene());
      this.ballCrawler.restart();
    }
    this.particleDiagnostics = this.measureParticles(0);
  }

  private createWalls() {
    const thickness = 80;
    this.createWall(
      -thickness / 2,
      this.heightValue / 2,
      thickness / 2,
      this.heightValue,
      'wall-x',
    );
    this.createWall(
      this.widthValue + thickness / 2,
      this.heightValue / 2,
      thickness / 2,
      this.heightValue,
      'wall-x',
    );
    this.createWall(
      this.widthValue / 2,
      -thickness / 2,
      this.widthValue,
      thickness / 2,
      'wall-y',
    );
    this.createWall(
      this.widthValue / 2,
      this.heightValue + thickness / 2,
      this.widthValue,
      thickness / 2,
      'wall-y',
    );
  }

  private createWall(
    x: number,
    y: number,
    halfWidth: number,
    halfHeight: number,
    role: 'wall-x' | 'wall-y',
  ) {
    const body = this.world.createRigidBody(
      this.rapier.RigidBodyDesc.fixed().setTranslation(x, y),
    );
    const multiply = this.rapier.CoefficientCombineRule.Multiply;
    const desc = this.rapier.ColliderDesc.cuboid(halfWidth, halfHeight)
      .setRestitution(this.material().wallRestitution)
      .setRestitutionCombineRule(multiply)
      .setFriction(this.material().wallFriction)
      .setFrictionCombineRule(multiply)
      .setActiveEvents(this.rapier.ActiveEvents.COLLISION_EVENTS)
      .setCollisionGroups(groups(GROUP_WALL, GROUP_CONTROL | GROUP_PARTICLE));
    const collider = this.world.createCollider(desc, body);
    this.colliderRoles.set(collider.handle, role);
    this.wallColliders.push(collider);
  }

  private createControlBall(state?: BodyState) {
    const radius = this.settings.controlBallRadius;
    const body = this.world.createRigidBody(
      this.rapier.RigidBodyDesc.dynamic()
        .setTranslation(
          state ? clamp(state.x, radius, this.widthValue - radius) : this.widthValue * 0.5,
          state ? clamp(state.y, radius, this.heightValue - radius) : this.heightValue * 0.5,
        )
        .setRotation(state?.angle ?? 0)
        .setLinvel(state?.vx ?? 0, state?.vy ?? 0)
        .setAngvel(state?.angvel ?? 0)
        .setCcdEnabled(true)
        .setCanSleep(false)
        .setLinearDamping(this.settings.controlBallLinearDamping)
        .setAngularDamping(this.settings.ballSpinDamping),
    );
    this.controlBall = body;

    const collider = this.world.createCollider(
      this.rapier.ColliderDesc.ball(radius)
        .setDensity(this.settings.controlBallMass / Math.max(Math.PI * radius * radius, 1))
        .setRestitution(this.material().contactRestitution)
        .setFriction(this.settings.controlBallFriction)
        .setActiveEvents(this.rapier.ActiveEvents.COLLISION_EVENTS)
        .setCollisionGroups(groups(GROUP_CONTROL, GROUP_WALL | GROUP_PARTICLE)),
      body,
    );
    this.controlCollider = collider;
    this.colliderRoles.set(collider.handle, 'control');
  }

  private createParticles(preserved?: BodyState[], entry?: { plain: boolean }) {
    const positions = this.particlePositions(preserved);
    let active = positions.map((_, id) => id);

    // A packed crowd is spread before Rapier takes over, and the dots
    // covered by others in it rest under their hosts first (not simulated,
    // not drawn). A crowd that needs no spread keeps every dot, so presets
    // keep their fill.
    let spread = false;
    if (this.settings.collisionMode === 'collision-physical' && !entry?.plain) {
      const xs = positions.map((position) => position.x);
      const ys = positions.map((position) => position.y);
      const radius = this.crowdRadius();
      spread = needsPhysicalSpread(xs, ys, positions.length, radius);
      if (spread && this.legacyEntry) {
        const fit = physicalCapacity(this.widthValue, this.heightValue, radius);
        this.held = positions.slice(fit).map((state, index) => ({ id: fit + index, state }));
        active = active.slice(0, fit);
      } else if (spread) {
        const host = findCoveredDots(xs, ys, active, positions.length, radius);
        active = [];
        host.forEach((over, id) => {
          if (over < 0) {
            active.push(id);
          } else {
            this.resting.push({
              id, host: over, dx: xs[id] - xs[over], dy: ys[id] - ys[over], angle: positions[id].angle,
            });
          }
        });
      }
    }
    this.ids = active;

    if (
      spread ||
      (this.settings.overlapEngine === 'js' &&
        this.settings.collisionMode === 'independence-overlapping')
    ) {
      const overlap = new OverlapParticles(active.length);
      active.forEach((id, index) => {
        const position = positions[id];
        overlap.set(index, position.x, position.y, position.vx, position.vy);
        overlap.angle[index] = position.angle;
        overlap.angvel[index] = position.angvel;
        this.particles.push(new OverlapParticleBody(overlap, index));
      });
      this.sizeStore(overlap);
      this.overlap = overlap;
      this.entryFrames = spread ? 0 : -1;
      return;
    }

    for (const id of active) {
      const position = positions[id];
      this.addRapierParticle(position.x, position.y, position.vx, position.vy, position.angle, position.angvel, id);
    }
  }

  // One Rapier particle with the current settings, appended to `particles`.
  // Dot `id` has its own radius (`Size spread`); every dot has one density,
  // a `Size` dot weighing `Weight`.
  private addRapierParticle(x: number, y: number, vx: number, vy: number, angle: number, angvel: number, id: number) {
    const radius = this.radiusOf(id);
    const size = this.settings.particleRadius;
    const particleFilter = this.particleCollisionFilter();
    const body = this.world.createRigidBody(
      this.rapier.RigidBodyDesc.dynamic()
        .setTranslation(x, y)
        .setRotation(angle)
        .setLinvel(vx, vy)
        .setAngvel(angvel)
        .setLinearDamping(this.settings.particleLinearDamping)
        .setAngularDamping(this.settings.particleSpinDamping),
    );

    const collider = this.world.createCollider(
      this.rapier.ColliderDesc.ball(radius)
        .setDensity(this.settings.particleMass / Math.max(Math.PI * size * size, 1))
        .setRestitution(this.material().contactRestitution)
        .setFriction(this.settings.particleFriction)
        .setActiveEvents(this.rapier.ActiveEvents.COLLISION_EVENTS)
        .setCollisionGroups(groups(GROUP_PARTICLE, GROUP_WALL | particleFilter)),
      body,
    );
    this.particles.push(body);
    this.particleColliders.push(collider);
    this.colliderRoles.set(collider.handle, 'particle');
  }

  private particlePositions(preserved?: BodyState[]) {
    const count = this.settings.particleCount;
    const cols = Math.ceil(Math.sqrt((count * this.widthValue) / this.heightValue));
    const rows = Math.ceil(count / cols);
    const xSpacing = this.widthValue / (cols + 1);
    const ySpacing = this.heightValue / (rows + 1);
    const positions: Array<{ x: number; y: number; vx: number; vy: number; angle: number; angvel: number }> = [];

    for (let i = 0; i < count; i += 1) {
      const existing = preserved?.[i];
      if (existing) {
        const radius = this.radiusOf(i);
        positions.push({
          x: clamp(existing.x, radius, this.widthValue - radius),
          y: clamp(existing.y, radius, this.heightValue - radius),
          vx: existing.vx,
          vy: existing.vy,
          angle: existing.angle ?? 0,
          angvel: existing.angvel ?? 0,
        });
        continue;
      }

      const col = i % cols;
      const row = Math.floor(i / cols);
      const jitterX = (Math.random() - 0.5) * xSpacing * 0.45;
      const jitterY = (Math.random() - 0.5) * ySpacing * 0.45;
      positions.push({
        x: (col + 1) * xSpacing + jitterX,
        y: (row + 1) * ySpacing + jitterY,
        vx: (Math.random() - 0.5) * 60,
        vy: (Math.random() - 0.5) * 60,
        angle: 0,
        angvel: 0,
      });
    }

    return positions;
  }

  // Particles in ID order along a spiral around the Ball, each with the unit
  // direction along the spiral (`tx`, `ty`).
  private spiralParticlePositions() {
    const count = this.particles.length;
    const radius = this.settings.particleRadius;
    const spacing = Math.max(radius * 2.35, 10);
    const control = this.controlBall.translation();
    const startRadius = this.settings.controlBallRadius + radius * 3.2;
    const radialStep = spacing * FLASH_SPIRAL_RADIAL_STEP_SCALE;
    const positions: Array<{ x: number; y: number; tx: number; ty: number }> = [];
    let theta = -Math.PI * 0.35;

    for (let index = 0; index < count; index += 1) {
      const spiralRadius = startRadius + radialStep * Math.max(theta + Math.PI * 0.35, 0);
      const rawX = control.x + Math.cos(theta) * spiralRadius;
      const rawY = control.y + Math.sin(theta) * spiralRadius;
      const x = clampToPlayfield(rawX, radius, this.widthValue);
      const y = clampToPlayfield(rawY, radius, this.heightValue);
      const dx = x - control.x;
      const dy = y - control.y;
      const distance = Math.hypot(dx, dy);
      const tangent = distance > 0.001
        ? { x: -dy / distance, y: dx / distance }
        : { x: 0, y: 0 };

      positions.push({ x, y, tx: tangent.x, ty: tangent.y });

      theta += (spacing / Math.max(spiralRadius, spacing)) * 1.08;
    }

    return positions;
  }

  private driveControlBall(dt: number) {
    this.pressX = 0;
    this.pressY = 0;
    if (!this.controlBallPresent || !this.pointerActive) {
      return;
    }

    const pos = this.controlBall.translation();
    const radius = this.settings.controlBallRadius;
    // The hand says where the held Ball goes (`Twist`, `Pivot`).
    const goal = this.hand.holdGoal(this.handScene(), dt);
    const targetX = clamp(goal.x, radius, this.widthValue - radius);
    const targetY = clamp(goal.y, radius, this.heightValue - radius);
    this.notePress(pos, goal, targetX, targetY, radius);
    const desiredX = targetX - pos.x;
    const desiredY = targetY - pos.y;
    const distance = Math.hypot(desiredX, desiredY);

    if (distance < 0.01) {
      this.controlBall.setLinvel({ x: 0, y: 0 }, true);
      return;
    }

    const speed = Math.min(
      (distance / Math.max(dt, 0.001)) * this.settings.pointerVelocityScale,
      this.settings.controlBallMaxSpeed,
    );

    this.controlBall.setLinvel(
      {
        x: (desiredX / distance) * speed,
        y: (desiredY / distance) * speed,
      },
      true,
    );
  }

  // The finger past a wall that the held Ball touches presses it on that
  // wall: the goal was cut back to the wall by `goal - target`.
  private notePress(
    pos: { x: number; y: number },
    goal: { x: number; y: number },
    targetX: number,
    targetY: number,
    radius: number,
  ) {
    if (this.settings.wallPress === 'off' || radius <= 0) {
      return;
    }
    const past = (value: number) => Math.min(Math.abs(value) / radius, 1);
    if (goal.x !== targetX && Math.abs(pos.x - targetX) <= WALL_PRESS_TOUCH) {
      this.pressX = past(goal.x - targetX);
      this.pressNx = goal.x < targetX ? 1 : -1;
    }
    if (goal.y !== targetY && Math.abs(pos.y - targetY) <= WALL_PRESS_TOUCH) {
      this.pressY = past(goal.y - targetY);
      this.pressNy = goal.y < targetY ? 1 : -1;
    }
  }

  // A held Ball pressed on a wall loses spin to `Wall friction` as hard as
  // the finger presses (spec `Proposed: a held Ball pressed on a wall`).
  // After `Spin drive` and `Rub`; a `Grip` finger turning the Ball wins.
  // The held Ball is pressed on exactly one wall that grips, and no second
  // finger turns it: the case `motorWallStep` solves.
  private motorMeetsOneWall(): boolean {
    const grip = this.settings.wallFriction * this.settings.controlBallFriction;
    return grip > 0 && (this.pressX > 0) !== (this.pressY > 0) && !this.hand.turning();
  }

  private applyWallPress(dt: number, motor: { free: number; time: number } | null = null) {
    if (this.pressX <= 0 && this.pressY <= 0) {
      return;
    }
    const grip = this.settings.wallFriction * this.settings.controlBallFriction;
    if (grip <= 0 || this.hand.turningByGrip()) {
      return;
    }
    const radius = this.settings.controlBallRadius;
    const velocity = this.controlBall.linvel();
    // The finger presses with a force: a heavier Ball feels less of it.
    // `wallPressStrength`: `Spin Lab`'s `Press strength` (1 in the main app).
    const scale = pressMassScale(
      this.settings.controlBallMass, this.settings.wallPress === 'accel' ? 'accel' : 'on')
      * (this.settings.wallPressStrength ?? 1);
    if (motor) {
      const nx = this.pressX > 0 ? this.pressNx : 0;
      const ny = this.pressX > 0 ? 0 : this.pressNy;
      const press = this.pressX > 0 ? this.pressX : this.pressY;
      // The spin at which the contact point does not slide on the wall.
      const rolling = (velocity.x * -ny + velocity.y * nx) / radius;
      this.controlBall.setAngvel(motorWallStep(
        this.controlBall.angvel(), motor.free, motor.time,
        wallPressDecel(radius, press, grip, scale), rolling, dt,
      ), true);
      return;
    }
    let spin = this.controlBall.angvel();
    if (this.pressX > 0) {
      spin = wallPressSpin(spin, velocity.x, velocity.y, radius, this.pressNx, 0, this.pressX, grip, dt, scale);
    }
    if (this.pressY > 0) {
      spin = wallPressSpin(spin, velocity.x, velocity.y, radius, 0, this.pressNy, this.pressY, grip, dt, scale);
    }
    this.controlBall.setAngvel(spin, true);
  }

  private containControlBall() {
    if (!this.controlBallPresent) {
      return;
    }

    const radius = this.settings.controlBallRadius;
    const position = this.controlBall.translation();
    const velocity = this.controlBall.linvel();
    const nextX = clampToPlayfield(position.x, radius, this.widthValue);
    const nextY = clampToPlayfield(position.y, radius, this.heightValue);

    if (nextX === position.x && nextY === position.y) {
      return;
    }

    // Rapier finds a wall only once the Ball has sunk into it, so this guard
    // makes most of the Ball's wall bounces in `Physical collision`; it
    // applies `Wall friction` the way the TS engines do.
    const grip = this.settings.wallFriction * this.settings.controlBallFriction;
    const after = containedBounce(
      position, velocity, this.controlBall.angvel(), nextX, nextY, radius,
      this.settings.wallRestitution, grip,
    );
    this.controlBall.setTranslation({ x: nextX, y: nextY }, true);
    this.controlBall.setLinvel({ x: after.vx, y: after.vy }, true);
    if (grip > 0) {
      this.controlBall.setAngvel(after.angvel, true);
    }
  }

  private showTouchControlBall(x: number, y: number) {
    const radius = this.settings.controlBallRadius;
    this.controlBallPresent = true;
    this.controlBall.setTranslation(
      {
        x: clampToPlayfield(x, radius, this.widthValue),
        y: clampToPlayfield(y, radius, this.heightValue),
      },
      true,
    );
    this.controlBall.setLinvel({ x: 0, y: 0 }, true);
    this.setControlCollidersEnabled(true);
  }

  private hideTouchControlBall() {
    this.controlBallPresent = false;
    this.controlBall.setLinvel({ x: 0, y: 0 }, true);
    this.setControlCollidersEnabled(false);
  }

  private syncControlBallPresence() {
    if (this.settings.controlBallMode === 'touch') {
      if (this.pointerActive) {
        this.showTouchControlBall(this.pointerX, this.pointerY);
      } else {
        this.hideTouchControlBall();
      }
      return;
    }

    this.controlBallPresent = true;
    this.setControlCollidersEnabled(true);
  }

  private setControlCollidersEnabled(enabled: boolean) {
    setColliderEnabled(
      this.controlCollider,
      enabled,
      groups(GROUP_CONTROL, GROUP_WALL | GROUP_PARTICLE),
    );
  }

  private containParticles() {
    const grip = this.settings.wallFriction * this.settings.particleFriction;
    let recovered = 0;
    let outOfBounds = 0;
    let nonFinite = 0;
    let maxSpeed = 0;
    let maxOutOfBoundsDistance = 0;

    for (let index = 0; index < this.particles.length; index += 1) {
      const particle = this.particles[index];
      const radius = this.radiusOf(this.ids[index]);
      const position = particle.translation();
      const velocity = particle.linvel();
      const positionFinite = isFiniteVector(position);
      const velocityFinite = isFiniteVector(velocity);

      if (!velocityFinite) {
        nonFinite += 1;
      } else if (this.diagnosticsEnabled) {
        maxSpeed = Math.max(maxSpeed, Math.hypot(velocity.x, velocity.y));
      }

      if (!positionFinite) {
        if (velocityFinite) {
          nonFinite += 1;
        }
        particle.setTranslation(this.safeParticlePosition(index), true);
        particle.setLinvel({ x: 0, y: 0 }, true);
        recovered += 1;
        continue;
      }

      const nextX = clampToPlayfield(position.x, radius, this.widthValue);
      const nextY = clampToPlayfield(position.y, radius, this.heightValue);
      const outX = Math.abs(nextX - position.x) > PARTICLE_CONTAINMENT_EPSILON;
      const outY = Math.abs(nextY - position.y) > PARTICLE_CONTAINMENT_EPSILON;

      if (!outX && !outY && velocityFinite) {
        continue;
      }

      if (outX || outY) {
        outOfBounds += 1;
        if (this.diagnosticsEnabled) {
          maxOutOfBoundsDistance = Math.max(
            maxOutOfBoundsDistance,
            outOfBoundsDistance(position, radius, this.widthValue, this.heightValue),
          );
        }
      }

      const after = containedBounce(
        position,
        velocityFinite ? velocity : { x: 0, y: 0 },
        particle.angvel(),
        outX ? nextX : position.x,
        outY ? nextY : position.y,
        radius,
        this.settings.wallRestitution,
        grip,
      );
      particle.setTranslation({ x: nextX, y: nextY }, true);
      particle.setLinvel({ x: after.vx, y: after.vy }, true);
      if (grip > 0 && particle.setAngvel) {
        particle.setAngvel(after.angvel, true);
      }
      recovered += 1;
    }

    if (!this.diagnosticsEnabled) {
      this.particleDiagnostics = {
        ...emptyParticleDiagnostics(),
        total: this.particles.length,
        outOfBounds,
        nonFinite,
        recoveredLastStep: recovered,
      };
      return;
    }

    this.particleDiagnostics = {
      ...this.measureParticles(recovered),
      outOfBounds,
      nonFinite,
      maxSpeed,
      maxOutOfBoundsDistance,
    };
  }

  private measureParticles(recoveredLastStep: number): ParticleDiagnostics {
    let visible = 0;
    let outOfBounds = 0;
    let nonFinite = 0;
    let maxSpeed = 0;
    let maxOutOfBoundsDistance = 0;

    for (let index = 0; index < this.particles.length; index += 1) {
      const particle = this.particles[index];
      const radius = this.radiusOf(this.ids[index]);
      const position = particle.translation();
      const velocity = particle.linvel();
      const positionFinite = isFiniteVector(position);
      const velocityFinite = isFiniteVector(velocity);

      if (!positionFinite || !velocityFinite) {
        nonFinite += 1;
        continue;
      }

      const speed = Math.hypot(velocity.x, velocity.y);
      maxSpeed = Math.max(maxSpeed, speed);

      const outsideDistance = outOfBoundsDistance(position, radius, this.widthValue, this.heightValue);
      if (outsideDistance > PARTICLE_CONTAINMENT_EPSILON) {
        outOfBounds += 1;
        maxOutOfBoundsDistance = Math.max(maxOutOfBoundsDistance, outsideDistance);
        continue;
      }

      visible += 1;
    }

    return {
      total: this.particles.length,
      visible,
      outOfBounds,
      nonFinite,
      maxSpeed,
      maxOutOfBoundsDistance,
      recoveredLastStep,
    };
  }

  private safeParticlePosition(index: number) {
    const radius = this.settings.particleRadius;
    const cols = Math.max(1, Math.floor(this.widthValue / Math.max(radius * 4, 1)));
    const col = index % cols;
    const row = Math.floor(index / cols);
    const x = radius * 2 + col * radius * 4;
    const y = radius * 2 + row * radius * 4;

    return {
      x: clampToPlayfield(x, radius, this.widthValue),
      y: clampToPlayfield(y, radius, this.heightValue),
    };
  }

  private applyVelocityCombi(dt: number) {
    if (
      this.settings.dotCombiMode !== 'velocity' ||
      this.settings.collisionMode !== 'independence-overlapping'
    ) {
      return;
    }

    // Read only when linking is on: every other scene skipped the result.
    const previousVelocities = this.captureParticleVelocities();

    for (let index = 0; index < this.particles.length; index += 1) {
      const particle = this.particles[index];
      const current = particle.linvel();
      const leader = previousVelocities[index - 1];
      const inheritedX = leader
        ? current.x * (1 - VELOCITY_COMBI_BLEND) + leader.x * VELOCITY_COMBI_BLEND
        : current.x;
      const inheritedY = leader
        ? current.y * (1 - VELOCITY_COMBI_BLEND) + leader.y * VELOCITY_COMBI_BLEND
        : current.y;

      particle.setLinvel(
        limitVelocity(
          {
            x: inheritedX,
            y: inheritedY,
          },
          VELOCITY_COMBI_MAX_SPEED,
        ),
        true,
      );
    }
  }

  private applyControlGravity(dt: number) {
    const active = this.controlBallPresent &&
      this.settings.gravityMode !== 'none' &&
      this.settings.gravityStrength > 0;
    if (!active) {
      return;
    }
    // Every dot takes the pull as a velocity change once per step, with the
    // cap on its whole speed: a pull toward the centre applied once per step
    // keeps a dot's rotation round the Ball exactly. Given as a velocity
    // change, the pull meets a resting contact as a small collision every
    // step; that is part of the fade's crowd sound. The force path that
    // avoided it (`?gc=full`, `?gapply=force`) was removed on 2026-12-07
    // (audit G2). See docs/tech/spin-and-curve-in-2d.md.
    //
    // `Gravity reaction` (Mode card): every pull on a dot pulls the released Ball
    // back the other way (Newton's third law), so the pair's centre of mass
    // stays put. One-way, a dot resting on the Ball pushes it away for ever.
    // The sums are the dots' gain of momentum in this step.
    const reaction = this.settings.gravityReaction && !this.pointerActive;
    const dotMass = this.settings.particleMass;
    let reactionKickX = 0;
    let reactionKickY = 0;

    const directionSign = this.settings.gravityMode === 'antigravity' ? -1 : 1;
    const center = this.controlBall.translation();
    const softening = Math.max(this.settings.controlBallRadius * 0.9, 1);
    const sized = this.radii.length > 0;
    const size = this.settings.particleRadius;
    let contactDistance = this.settings.controlBallRadius + this.settings.particleRadius;
    // `fade` (default): gravity fades to 0 over the last 4 dot radii, so a
    // touching dot does not press on the Ball and friction cannot turn it.
    // `Gravity core` (Mode card): one formula for every dot, without the
    // softening, the cap or the fade. See `gravityCore.ts`.
    const core = gravityShape(this.settings) === 'core'
      ? gravityCoreRadius(this.settings.controlBallRadius, this.settings.gravityCoreRadius)
      : 0;
    const fade = core === 0;
    let contactReliefDistance = this.settings.particleRadius * 4;
    let mass = dotMass;

    for (let index = 0; index < this.particles.length; index += 1) {
      const particle = this.particles[index];
      if (sized) {
        // The dot's own size and mass (`Size spread`); the pull itself is
        // the same for every dot, as gravity is.
        const radius = this.radii[this.ids[index]];
        contactDistance = this.settings.controlBallRadius + radius;
        contactReliefDistance = radius * 4;
        mass = dotMass * massScale(radius, size);
      }
      const pos = particle.translation();
      const velocity = particle.linvel();
      const dx = center.x - pos.x;
      const dy = center.y - pos.y;
      const distance = Math.hypot(dx, dy);

      if (distance <= 0.001) {
        continue;
      }

      const surfaceGap = distance - contactDistance;
      const contactScale = fade ? clamp(surfaceGap / Math.max(contactReliefDistance, 1), 0, 1) : 1;
      const acceleration = core > 0
        ? coreGravityAcceleration(distance, core, this.settings.gravityStrength)
        : Math.min(
          (CONTROL_GRAVITY_STRENGTH * this.settings.gravityStrength) /
            (distance * distance + softening * softening),
          CONTROL_GRAVITY_MAX_ACCEL * this.settings.gravityStrength,
        ) * contactScale;
      const ax = (dx / distance) * acceleration * directionSign;
      const ay = (dy / distance) * acceleration * directionSign;
      // The cap on the whole speed (the first version's) also brakes motion
      // across the pull.
      const next = limitVelocity({ x: velocity.x + ax * dt, y: velocity.y + ay * dt }, VELOCITY_COMBI_MAX_SPEED);

      particle.setLinvel(next, true);
      reactionKickX += (next.x - velocity.x) * mass;
      reactionKickY += (next.y - velocity.y) * mass;
    }
    if (reaction) {
      // The Ball takes the dots' own speed cap along the pull, so a Ball far
      // lighter than the dots (`宇宙波`: 0.1 against 2000 dots of 100) is not
      // thrown without limit (it reached 10^7 px/s). A tighter cap on the
      // pull itself was tried and rejected: it gave a light Ball
      // (`Many-Colored Fish`) its drift back.
      const ballMass = Math.max(this.settings.controlBallMass, 1e-6);
      const step = Math.max(dt, 1e-6);
      const pullX = -(reactionKickX / step) / ballMass;
      const pullY = -(reactionKickY / step) / ballMass;
      const ballVelocityNow = this.controlBall.linvel();
      const capped = pullWithinCap(ballVelocityNow, pullX, pullY, step, VELOCITY_COMBI_MAX_SPEED);
      const allowed = Math.hypot(capped.x - ballVelocityNow.x, capped.y - ballVelocityNow.y);
      const scale = Math.min(1, allowed / Math.max(Math.hypot(pullX, pullY) * step, 1e-9));
      if (reactionKickX !== 0 || reactionKickY !== 0) {
        this.controlBall.setLinvel({
          x: ballVelocityNow.x - (reactionKickX * scale) / ballMass,
          y: ballVelocityNow.y - (reactionKickY * scale) / ballMass,
        }, true);
      }
    }
  }

  // `Tilt` (Mode card): the table tilted. Every dot and the released Ball
  // take the same downhill pull, whatever their mass, as a velocity change
  // once per step, as the Ball's Gravity is given; the speed cap applies
  // along the pull only, so motion across it is not braked. A held Ball
  // does not fall: the finger holds it. In `Device` the pull follows the
  // device's tilt (`setDeviceGravity`).
  private applyTilt(dt: number) {
    const pull = tiltAcceleration(this.settings, this.deviceGravity);
    if (!pull) {
      return;
    }
    for (const particle of this.particles) {
      particle.setLinvel(pullWithinCap(particle.linvel(), pull.x, pull.y, dt, VELOCITY_COMBI_MAX_SPEED), true);
    }
    if (this.controlBallPresent && !this.pointerActive) {
      this.controlBall.setLinvel(
        pullWithinCap(this.controlBall.linvel(), pull.x, pull.y, dt, VELOCITY_COMBI_MAX_SPEED),
        true,
      );
    }
  }

  // Only a released ball steers: the pointer sets the velocity while pressed.
  private applyBallWeave(dt: number) {
    if (!this.settings.ballWeave || !this.controlBallPresent || this.pointerActive) {
      this.weaveWallTurn = null;
      this.weaveLastSpeed = 0;
      return;
    }

    const velocity = this.controlBall.linvel();
    const ball = this.controlBall.translation();
    const push = weavePushFromAgility(this.settings.ballWeaveAgility);
    const speed = Math.hypot(velocity.x, velocity.y);
    // Steering keeps the speed, so any change beyond damping came from a contact.
    const expectedSpeed = this.weaveLastSpeed / (1 + dt * this.settings.controlBallLinearDamping);
    const contact = Math.abs(speed - expectedSpeed) > 1;
    this.weaveLastSpeed = speed;

    this.weaveWallTurn = this.settings.ballWeaveWalls
      ? nextWallTurn(
          this.weaveWallTurn,
          velocity,
          ball,
          this.settings.controlBallRadius,
          this.widthValue,
          this.heightValue,
          push,
          contact,
        )
      : null;

    this.controlBall.setLinvel(
      this.weaveWallTurn
        ? wallTurnVelocity(velocity, this.weaveWallTurn, push, dt)
        : weaveVelocity(
            velocity,
            ball,
            this.settings.controlBallRadius + this.settings.particleRadius,
            this.particles.map((particle) => particle.translation()),
            dt,
            push,
            weaveRangeFromSight(this.settings.ballWeaveSight),
          ),
      true,
    );
  }

  // `Swerve`: a released spinning Ball curves to the side it spins toward.
  // Only the direction changes (see `ballSwerve.ts`).
  private applyBallSwerve(dt: number) {
    if (!this.settings.ballSwerve || !this.controlBallPresent || this.pointerActive) {
      return;
    }
    const angvel = this.controlBall.angvel();
    if (angvel === 0) {
      return;
    }
    this.controlBall.setLinvel(
      swerveVelocity(
        this.controlBall.linvel(),
        angvel,
        swerveRateFromStrength(this.settings.ballSwerveStrength),
        dt,
      ),
      true,
    );
  }

  private crawlerScene(): CrawlerScene {
    return {
      settings: this.settings,
      bodies: this.particles,
      ids: this.ids,
      radiusOf: (id) => this.radiusOf(id),
      width: this.widthValue,
      height: this.heightValue,
    };
  }

  // The dots' `Weave`: they steer past each other and turn before the walls.
  private applyParticleWeave(dt: number) {
    const count = this.particles.length;
    if (!this.settings.particleWeave || this.settings.particleCount > DOT_WEAVE_MAX_COUNT) {
      this.dotWeave = null;
      return;
    }
    const x = new Float64Array(count);
    const y = new Float64Array(count);
    const vx = new Float64Array(count);
    const vy = new Float64Array(count);
    const radius = new Float64Array(count);
    for (let index = 0; index < count; index += 1) {
      const position = this.particles[index].translation();
      const velocity = this.particles[index].linvel();
      x[index] = position.x;
      y[index] = position.y;
      vx[index] = velocity.x;
      vy[index] = velocity.y;
      radius[index] = this.radiusOf(this.ids[index]);
    }
    const rate = (this.settings.particleWeaveTurn * Math.PI) / 180;
    this.dotWeave ??= new DotWeave();
    this.dotWeave.steer(
      count, x, y, vx, vy, radius, this.widthValue, this.heightValue, rate, this.settings.particleWeaveSight, dt,
    );
    for (let index = 0; index < count; index += 1) {
      this.particles[index].setLinvel({ x: vx[index], y: vy[index] }, true);
    }
  }

  // `Keel`: each dot's path bends toward where it faces (see `facing.ts`).
  // A force on one body alone; nothing is pushed back.
  private applyParticleKeel(dt: number) {
    const { particleKeel: keel, particleTurnTime: turnTime } = this.settings;
    if (!(keel > 0) || !(turnTime > 0)) {
      this.facings = [];
      return;
    }
    for (let index = 0; index < this.particles.length; index += 1) {
      const particle = this.particles[index];
      const velocity = particle.linvel();
      if (!(Math.hypot(velocity.x, velocity.y) >= FACING_MIN_SPEED)) {
        continue;
      }
      const id = this.ids[index];
      const heading = Math.atan2(velocity.y, velocity.x);
      const facing = this.facings[id] ??= new Facing(heading);
      const next = keelVelocity(velocity, facing.update(heading, turnTime, dt), keel, dt);
      if (next !== velocity) {
        particle.setLinvel(next, true);
      }
    }
  }

  // `ballWalked`: the Ball's wall hits come from the walk (`?bc=impact`).
  private collectImpacts(ballWalked = false) {
    const impacts: ImpactEvent[] = [];
    this.eventQueue.drainCollisionEvents(
      (handleA: number, handleB: number, started: boolean) => {
        if (!started) {
          return;
        }

        const roleA = this.colliderRoles.get(handleA);
        const roleB = this.colliderRoles.get(handleB);
        if (!roleA || !roleB) {
          return;
        }

        const kind = this.impactKind(roleA, roleB);
        if (!kind || (kind === 'ball-wall' && ballWalked)) {
          return;
        }

        const energy = this.impactEnergy(handleA, handleB);
        if (energy > IMPACT_ENERGY_MIN) {
          impacts.push({ kind, energy, pan: this.impactPanOf(handleA, roleA, handleB, roleB) });
        }
      },
    );

    return impacts;
  }

  private impactKind(roleA: BodyRole, roleB: BodyRole): ImpactEvent['kind'] | null {
    const hasWall = isWallRole(roleA) || isWallRole(roleB);
    const hasControl = roleA === 'control' || roleB === 'control';
    const hasParticle = roleA === 'particle' || roleB === 'particle';

    if (hasWall && hasControl) {
      return 'ball-wall';
    }

    if (hasWall && hasParticle) {
      return 'particle-wall';
    }

    if (hasControl && hasParticle) {
      return 'ball-particle';
    }

    if (roleA === 'particle' && roleB === 'particle') {
      return 'particle-particle';
    }

    return null;
  }

  // Restitution values for one collider per body; see `contactMaterials.ts`.
  private material() {
    return contactMaterial(this.settings.contactRestitution, this.settings.wallRestitution, this.settings.wallFriction);
  }

  private particleCollisionFilter() {
    switch (this.settings.collisionMode) {
      case 'collision-physical':
        return GROUP_CONTROL | GROUP_PARTICLE;
      case 'independence-overlapping':
      default:
        return GROUP_CONTROL;
    }
  }

  // A wall hit sounds where the moving body is (a wall body's own position
  // says nothing about the place); a hit between two bodies midway.
  private impactPanOf(handleA: number, roleA: BodyRole, handleB: number, roleB: BodyRole) {
    const xA = isWallRole(roleA) ? null : this.world.getCollider(handleA).parent()?.translation().x;
    const xB = isWallRole(roleB) ? null : this.world.getCollider(handleB).parent()?.translation().x;
    const x = xA != null && xB != null ? (xA + xB) * 0.5 : xA ?? xB;
    return x == null ? 0 : impactPan(x, this.widthValue);
  }

  private impactEnergy(handleA: number, handleB: number) {
    const colliderA = this.world.getCollider(handleA);
    const colliderB = this.world.getCollider(handleB);
    const bodyA = colliderA.parent();
    const bodyB = colliderB.parent();
    const velA = bodyA?.linvel() ?? { x: 0, y: 0 };
    const velB = bodyB?.linvel() ?? { x: 0, y: 0 };
    return Math.hypot(velA.x - velB.x, velA.y - velB.y);
  }

  private captureState(): PreservedState | undefined {
    if (!this.controlBall) {
      return undefined;
    }

    return {
      control: bodyState(this.controlBall),
      particles: this.particleStatesInOrder(),
    };
  }

  // Every dot in ID order; a resting dot at its host plus its offset, with
  // the host's velocity.
  private particleStatesInOrder(): BodyState[] {
    const states: BodyState[] = new Array(this.particles.length + this.resting.length + this.held.length);
    this.particles.forEach((particle, index) => {
      states[this.ids[index]] = bodyState(particle);
    });
    for (const dot of this.resting) {
      const host = states[dot.host];
      states[dot.id] = { ...host, x: host.x + dot.dx, y: host.y + dot.dy, angle: dot.angle };
    }
    for (const { id, state } of this.held) {
      states[id] = state;
    }
    return states;
  }

  private captureParticleVelocities() {
    return this.particles.map((particle) => {
      const velocity = particle.linvel();
      return { x: velocity.x, y: velocity.y };
    });
  }

  private applyRuntimeSettings() {
    callIfFunction(
      this.controlBall,
      'setLinearDamping',
      this.settings.controlBallLinearDamping,
    );
    callIfFunction(this.controlBall, 'setAngularDamping', this.settings.ballSpinDamping);

    const material = this.material();
    callIfFunction(this.controlCollider, 'setRestitution', material.contactRestitution);
    callIfFunction(this.controlCollider, 'setFriction', this.settings.controlBallFriction);
    callIfFunction(
      this.controlCollider,
      'setDensity',
      this.settings.controlBallMass /
        Math.max(Math.PI * this.settings.controlBallRadius * this.settings.controlBallRadius, 1),
    );

    for (const wallCollider of this.wallColliders) {
      callIfFunction(wallCollider, 'setRestitution', material.wallRestitution);
      callIfFunction(wallCollider, 'setFriction', material.wallFriction);
    }

    for (const particle of this.particles) {
      callIfFunction(particle, 'setLinearDamping', this.settings.particleLinearDamping);
      callIfFunction(particle, 'setAngularDamping', this.settings.particleSpinDamping);
    }

    const particleDensity =
      this.settings.particleMass /
      Math.max(Math.PI * this.settings.particleRadius * this.settings.particleRadius, 1);
    for (const collider of this.particleColliders) {
      callIfFunction(collider, 'setRestitution', material.contactRestitution);
      callIfFunction(collider, 'setFriction', this.settings.particleFriction);
      callIfFunction(collider, 'setDensity', particleDensity);
    }
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function clampToPlayfield(value: number, radius: number, size: number) {
  if (size <= radius * 2) {
    return size * 0.5;
  }

  return clamp(value, radius, size - radius);
}

function bodyState(body: any): BodyState {
  const pos = body.translation();
  const vel = body.linvel();
  return { x: pos.x, y: pos.y, vx: vel.x, vy: vel.y, angle: body.rotation(), angvel: body.angvel() };
}

// A body found past a wall is put back and bounced with `Wall Bounce`, and
// gripped with `Wall friction` (see `wallFriction.ts`). `nextX`, `nextY`:
// where it is put; an axis that moved is the wall it was past.
function containedBounce(
  position: { x: number; y: number },
  velocity: { x: number; y: number },
  angvel: number,
  nextX: number,
  nextY: number,
  radius: number,
  bounce: number,
  grip: number,
) {
  let vx = velocity.x;
  let vy = velocity.y;
  let spin = angvel;
  if (nextX !== position.x) {
    const before = vx;
    const nx = position.x < nextX ? 1 : -1;
    vx = nx * Math.abs(vx) * bounce;
    const after = wallFrictionBounce(vx, vy, spin, radius, nx, 0, Math.abs(vx - before), grip);
    vy = after.vy;
    spin = after.angvel;
  }
  if (nextY !== position.y) {
    const before = vy;
    const ny = position.y < nextY ? 1 : -1;
    vy = ny * Math.abs(vy) * bounce;
    const after = wallFrictionBounce(vx, vy, spin, radius, 0, ny, Math.abs(vy - before), grip);
    vx = after.vx;
    spin = after.angvel;
  }
  return { vx, vy, angvel: spin };
}

// Adds a pull of (ax, ay) for dt, but no faster toward where it pulls than
// `maxSpeed`: the cap acts only along the pull, so motion across it (round
// the Ball) is never braked or sped up, as with a real central force.
export function pullWithinCap(
  velocity: { x: number; y: number },
  ax: number,
  ay: number,
  dt: number,
  maxSpeed: number,
) {
  const pull = Math.hypot(ax, ay);
  if (pull <= 0) {
    return { x: velocity.x, y: velocity.y };
  }
  const ux = ax / pull;
  const uy = ay / pull;
  const along = velocity.x * ux + velocity.y * uy;
  const add = Math.min(pull * dt, Math.max(maxSpeed - along, 0));
  return { x: velocity.x + ux * add, y: velocity.y + uy * add };
}

function limitVelocity(velocity: { x: number; y: number }, maxSpeed: number) {
  const speed = Math.hypot(velocity.x, velocity.y);
  if (speed <= maxSpeed || speed <= 0.001) {
    return velocity;
  }

  return {
    x: (velocity.x / speed) * maxSpeed,
    y: (velocity.y / speed) * maxSpeed,
  };
}

function needsWorldRebuild(previous: DotpingSettings, next: DotpingSettings) {
  return (
    previous.collisionMode !== next.collisionMode ||
    previous.particleCount !== next.particleCount ||
    previous.particleRadius !== next.particleRadius ||
    previous.particleSizeSpread !== next.particleSizeSpread ||
    previous.controlBallRadius !== next.controlBallRadius ||
    previous.controlBallMass !== next.controlBallMass ||
    previous.rapierLengthUnit !== next.rapierLengthUnit ||
    previous.overlapEngine !== next.overlapEngine ||
    previous.physicalEntryMode !== next.physicalEntryMode
  );
}

function callIfFunction(target: any, method: string, ...args: unknown[]) {
  if (target && typeof target[method] === 'function') {
    target[method](...args);
  }
}

function setColliderEnabled(collider: any, enabled: boolean, enabledGroups: number) {
  callIfFunction(collider, 'setEnabled', enabled);
  callIfFunction(collider, 'setCollisionGroups', enabled ? enabledGroups : 0);
}

function isFiniteVector(value: { x: number; y: number }) {
  return Number.isFinite(value.x) && Number.isFinite(value.y);
}

function outOfBoundsDistance(
  position: { x: number; y: number },
  radius: number,
  width: number,
  height: number,
) {
  const outsideLeft = Math.max(radius - position.x, 0);
  const outsideRight = Math.max(position.x - (width - radius), 0);
  const outsideTop = Math.max(radius - position.y, 0);
  const outsideBottom = Math.max(position.y - (height - radius), 0);
  return Math.max(outsideLeft, outsideRight, outsideTop, outsideBottom);
}

function emptyParticleDiagnostics(): ParticleDiagnostics {
  return {
    total: 0,
    visible: 0,
    outOfBounds: 0,
    nonFinite: 0,
    maxSpeed: 0,
    maxOutOfBoundsDistance: 0,
    recoveredLastStep: 0,
  };
}
