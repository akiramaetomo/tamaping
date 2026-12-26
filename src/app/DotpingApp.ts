import { AudioEngine } from '../audio/audioEngine';
import { spinSoundDebugLines, spinSoundTuning } from '../audio/spinSound';
import { pluckModeFromParams, workletAllowedFromParams } from '../audio/spinRetrigger';
import { audioClockModeFromParams } from '../audio/steadyClock';
import { ballCrawlerDebugLines, dotMotionDebugLines } from './dotMotionDebug';
import { presetSwitchDebugLines, presetSwitchFromParams, presetSwitchRebuilds } from './presetSwitch';
import {
  DEFAULT_AUDIO_OUTPUT,
  loadAudioOutput,
  saveAudioOutput,
  type AudioOutput,
} from '../audio/stereoOutput';
import { PixiRenderer } from '../render/pixiRenderer';
import {
  DotpingPhysicsWorld,
  type ImpactEvent,
  type StepMetrics,
} from '../sim/physicsWorld';
import {
  createAutosaveExport,
  createCurrentPresetExport,
  createUserPresetExport,
  deleteUserPreset,
  emptySnapshotSlots,
  loadUserPresets,
  parsePresetImportFile,
  presetFromSettings,
  presetSnapshotFromSettings,
  presetSnapshotsEqual,
  saveUserPreset,
  storeUserPresets,
  type PresetPinnedGroup,
  type PresetSettings,
  type PresetSnapshotSlots,
  type UserPreset,
} from '../sim/presets';
import { impactPan } from '../sim/impactPan';
import { DEFAULT_PRESET_START, type PresetStart } from '../sim/presetStart';
import { planPresetImport } from '../sim/presetImport';
import {
  importNeedsPanel,
  openImportReview,
} from './importReview';
import { StartControls } from './startControls';
import { copySnapGroups } from './snapCopy';
import { SnapCopyPanel } from './snapCopyPanel';
import {
  DEFAULT_DESIGN_VIEWPORT,
  computeViewScale,
  loadViewScaleMode,
  saveViewScaleMode,
  viewScaleTitle,
  type ViewScale,
  type ViewScaleMode,
  type Viewport,
} from '../sim/viewScale';
import {
  DEFAULT_SETTINGS,
  type DotpingSettings,
} from '../sim/settings';
import { BallPointers } from './ballPointers';
import { applyRendererSettings } from './rendererSettings';
import { crawlerDrawingFromParams, setCrawlerDrawing } from '../render/larvaPaint';
import {
  ControlRegistry,
  type ControlDefinition,
  type LiveControlInstance,
} from './controlRegistry';
import {
  attachPickButton,
  createPinButton,
  createSettingsGroup,
  createSettingsTabs,
  createTextSelect,
} from './controls';
import { buildInfoLines, currentBuildInfo } from './buildInfo';
import {
  DEBUG_COPY_FALLBACK_TEXT,
  DEFAULT_DEBUG_PROFILE,
  PERF_HISTORY_LIMIT,
  DebugCopyFeedback,
  copyDebugText,
  frameLoopErrorLines,
  withFrameLoopError,
  createAudioDebugLines,
  createPerfDebugLines,
  createPhysicsDebugLines as createPhysicsDebugTextLines,
  debugProfileFromLocation,
  perfHistoryLine,
  type DebugProfile,
  type TiltDebug,
} from './debugPanel';
import {
  FIXED_STEP_SECONDS,
  FixedStepClock,
  MAX_FRAME_SECONDS,
  stepPolicyFromParams,
} from './stepClock';
import {
  FILE_BACKUP_INTERVAL_MS,
  FileBackup,
  browserFileBackupEnvironment,
  fileBackupRowView,
  type FileBackupAction,
} from './fileBackup';
import { DEFAULT_PERF_WINDOW_MS, FrameProfiler, measurePhase } from './frameProfiler';
import {
  BENCH_PRESETS,
  benchIdFromParams,
  benchCountFromParams,
  setBenchCrawlerFromParams,
  benchPresetForValue,
  benchPresetValue,
  factoryBenchFromParams,
} from '../sim/benchPresets';
import { setCrawlerCapProbe } from '../sim/crawlers';
import { shouldShowSoundUnlock } from './soundUnlock';
import { createMessageFormationTargets } from './messageFormationCanvas';
import {
  PARTICLE_LOAD_VALUE_CLASSES,
  estimateParticleLoad,
  particleLoadTitle,
} from './particleLoad';
import { meanAreaFactor } from '../sim/sizeSpread';
import {
  EMPTY_MY_PANEL,
  MY_PANEL_MAX_ITEMS,
  loadMyPanelState,
  myPanelFromPresetItems,
  restoreDefaultMyPanelItems,
  saveMyPanelState,
  toggleMyPanelItem,
  type MyPanelState,
} from './myPanel';
import { PresetPanel, fillPresetOptions, syncPresetSelectValue } from './presetPanel';
import {
  designViewportForPresetValue,
  presetStartForValue,
  presetEditOutcome,
  presetExportFilename,
  presetExportName,
  presetFormationLabel,
  presetMessageText,
  presetSettingsEqual,
  presetSettingsForValue,
} from './presetValues';
import {
  WORKING_STATE_SAVE_DELAY_MS,
  WORKING_STATE_STABLE_MS,
  WorkingStateSaver,
  beginWorkingStateBoot,
  finishWorkingStateBoot,
  workingStateAllowed,
  type WorkingState,
} from './workingState';
import {
  particleSkinSeedFromUrl,
  settingsFromUrl,
  skinFromUrlParams,
  startSpeedFromUrl,
} from './urlSettings';
import type { CardContext } from './cards/cardContext';
import { buildAudioCard } from './cards/audioCard';
import { buildBallCard } from './cards/ballCard';
import { buildInteractionCard } from './cards/interactionCard';
import { gravityCoreRadius, gravityShape } from '../sim/gravityCore';
import { buildModeCard } from './cards/modeCard';
import { DeviceTiltSource } from './deviceTilt';
import { buildParticlesCard } from './cards/particlesCard';
import { buildSpinCard } from './cards/spinCard';
import { buildUtilityCard } from './cards/utilityCard';
import {
  FrontPresetBar,
  loadFrontPresetBarVisible,
  presetBrowseOrder,
  saveFrontPresetBarVisible,
  stepPresetValue,
  type PresetStep,
} from './frontPresetBar';
import {
  SETTINGS_TABS,
  loadSettingsTab,
  resolveInitialSettingsTab,
  saveSettingsTab,
  type SettingsCardId,
  type SettingsTabId,
} from './settingsTabs';

type RapierModule = any;

type PinnableGroupId = Exclude<PresetPinnedGroup, null>;

type PinnableSettingsGroup = {
  id: PinnableGroupId;
  title: string;
  element: HTMLDivElement;
  marker: Comment;
  pinButton: HTMLButtonElement;
};

type PickButton = {
  id: string;
  button: HTMLButtonElement;
};

const DEBUG_AVERAGE_ALPHA = 0.08;
// The phone layout; the same width as the `@media` rules in style.css.
const PHONE_LAYOUT_QUERY = '(max-width: 760px)';
export class DotpingApp {
  private readonly audio = new AudioEngine();
  // The holding finger and a second one (`Spin by hand`); set in `start`.
  private pointers: BallPointers | null = null;

  private renderer: PixiRenderer | null = null;
  private physics: DotpingPhysicsWorld | null = null;
  private settings: DotpingSettings = { ...DEFAULT_SETTINGS };
  private lastTime = 0;
  // Fixed-step timing; `?step=legacy` keeps the 0.2.9 catch-up rule.
  // `Tilt` `Device`: the accelerometer's gravity (`deviceTilt.ts`).
  private readonly deviceTilt = new DeviceTiltSource();
  private readonly stepClock = new FixedStepClock(
    stepPolicyFromParams(new URLSearchParams(window.location.search)),
  );
  // A preset switch builds the scene anew; `?presetswitch=keep` keeps the
  // scene as it is (the behaviour before 2026-12-07).
  private readonly presetSwitch = presetSwitchFromParams(new URLSearchParams(window.location.search));
  private frameHandle = 0;
  private fixedStepsLastFrame = 0;
  private averageStepMs = 0;
  private lastStepMetrics: StepMetrics = {
    durationMs: 0,
    preStepMs: 0,
    postStepMs: 0,
    lengthUnit: DEFAULT_SETTINGS.rapierLengthUnit,
    colliderCount: 0,
  };
  private readonly frameProfiler = new FrameProfiler();
  private shownPerfSummaryVersion = -1;
  // performance.now() when the active bench scene started, or -1.
  private benchStartedAt = -1;
  // `?bench=F09` under `?dbg=perf`: the factory preset being measured.
  private factoryBench: { label: string; value: string } | null = null;
  private lastDebugText = '';
  private frameLoopPaused = false;
  // Perf profile: one line per closed perf window, for Copy Debug.
  private readonly perfHistory: string[] = [];
  private debugEl: HTMLDivElement | null = null;
  private debugCopyButton: HTMLButtonElement | null = null;
  private soundUnlockButton: HTMLButtonElement | null = null;
  private lastCanvasUnlockAttemptAt = -1;
  private readonly debugCopyFeedback = new DebugCopyFeedback();
  private hudEl: HTMLDivElement | null = null;
  private pinnedSettingsEl: HTMLDivElement | null = null;
  private settingsButton: HTMLButtonElement | null = null;
  private viewScaleButton: HTMLButtonElement | null = null;
  private viewScaleMode: ViewScaleMode = 'fit';
  private audioOutput: AudioOutput = DEFAULT_AUDIO_OUTPUT;
  private designViewport: Viewport = DEFAULT_DESIGN_VIEWPORT;
  // How the current work begins. Applying a preset sets it; the Start block
  // edits it; Save, Restart, Reset, exports and the work in progress read it.
  private presetStart: PresetStart = { ...DEFAULT_PRESET_START };
  private startControls: StartControls | null = null;
  private view: ViewScale = computeViewScale({ width: 1, height: 1 }, DEFAULT_DESIGN_VIEWPORT, '1:1');
  private presetPanel: PresetPanel | null = null;
  private frontPresetBar: FrontPresetBar | null = null;
  private frontPresetBarVisible = true;
  private userPresets: Array<UserPreset | null> = [];
  private pinnableGroups: PinnableSettingsGroup[] = [];
  private activePinnedGroupId: PinnableGroupId | null = null;
  private activePresetValue = 'custom';
  // Where front bar browsing resumes after the tuning turned Custom.
  private lastAppliedPresetValue: string | null = null;
  private activePresetSnapshot: PresetSettings | null = null;
  private debugProfile: DebugProfile = DEFAULT_DEBUG_PROFILE;
  private readonly particleSizeValueEls = new Set<HTMLSpanElement>();
  private readonly controls = new ControlRegistry();
  private cardPicks: PickButton[] = [];
  private myPanelPicks: PickButton[] = [];
  private myPanelInstances: LiveControlInstance[] = [];
  // The browser's own list.
  private myPanelState: MyPanelState = EMPTY_MY_PANEL;
  // A copy of the applied preset's rows; `null` shows the browser's own list.
  private presetMyPanel: MyPanelState | null = null;
  private myPanelEl: HTMLDivElement | null = null;
  private readonly myPanelMarker = document.createComment('dotping my settings group');
  private myPanelItemsEl: HTMLDivElement | null = null;
  private myPanelHintEl: HTMLParagraphElement | null = null;
  private myPanelPinButton: HTMLButtonElement | null = null;
  private myPanelDefaultButton: HTMLButtonElement | null = null;
  // Snap panel slots of the work in progress (spec: `Snap Panel`). Applying a
  // preset replaces them with the preset's own.
  private snapshots: PresetSnapshotSlots = emptySnapshotSlots();
  // The Snap panel's own pin, preset data like the other pin.
  private snapPinned = false;
  private snapEl: HTMLDivElement | null = null;
  private readonly snapMarker = document.createComment('dotping snap group');
  private snapHintEl: HTMLParagraphElement | null = null;
  private snapPinButton: HTMLButtonElement | null = null;
  // `rec` or `del` arms the slots for one tap; Settings only.
  private snapshotMode: 'off' | 'rec' | 'del' = 'off';
  private snapshotBarEl: HTMLDivElement | null = null;
  private snapshotButtons: HTMLButtonElement[] = [];
  private snapshotRecButton: HTMLButtonElement | null = null;
  private snapshotDelButton: HTMLButtonElement | null = null;
  // The slot last pressed or recorded: `Copy diff` copies the changes made
  // since (spec `Proposed: copy a change to other snaps`).
  private snapshotBase: number | null = null;
  private snapCopy: SnapCopyPanel | null = null;
  private settingsCards = new Map<SettingsCardId, HTMLElement>();
  private settingsTabs: ReturnType<typeof createSettingsTabs<SettingsTabId>> | null = null;
  private activeSettingsTab: SettingsTabId = 'my';
  private workingStateSaver: WorkingStateSaver | null = null;
  private workingStateSaveTimer = 0;
  private fileBackup: FileBackup | null = null;
  private fileBackupTimer = 0;
  private syncUiFromSettings = () => {};

  constructor(
    private readonly root: HTMLElement,
    private readonly rapier: RapierModule,
  ) {}

  async start() {
    this.settings = settingsFromUrl(DEFAULT_SETTINGS, window.location.search);
    this.audio.pluckMode = pluckModeFromParams(new URLSearchParams(window.location.search));
    this.audio.audioClockMode = audioClockModeFromParams(new URLSearchParams(window.location.search));
    this.audio.workletAllowed = workletAllowedFromParams(new URLSearchParams(window.location.search));
    setCrawlerDrawing(crawlerDrawingFromParams(new URLSearchParams(window.location.search)));
    setBenchCrawlerFromParams(new URLSearchParams(window.location.search));
    setCrawlerCapProbe(benchCountFromParams(new URLSearchParams(window.location.search)) ?? 0);
    const restored = this.beginWorkingStateRestore();
    if (restored) {
      const {
        pinnedGroup: _pinnedGroup,
        myPanelItems: _myPanelItems,
        snapshots: _snapshots,
        snapPinned: _snapPinned,
        ...settings
      } = restored.settings;
      this.settings = { ...this.settings, ...settings };
      // The skins (`Skin`, its colours, `Gloss`, on the Ball and Particles
      // cards) are saved with the work; a skin switch in the URL still wins.
      this.settings = { ...this.settings, ...skinFromUrlParams(new URLSearchParams(window.location.search)) };
      this.designViewport = restored.designViewport;
    }
    this.debugProfile = debugProfileFromLocation(window.location.search);
    this.audio.setTuning(this.settings);
    this.userPresets = loadUserPresets();
    this.frontPresetBarVisible = loadFrontPresetBarVisible();
    this.viewScaleMode = loadViewScaleMode();
    this.audioOutput = loadAudioOutput();
    this.audio.setOutput(this.audioOutput);
    this.renderer = new PixiRenderer(
      this.root,
      this.settings.rayDrawing,
      this.settings.canvasAntialias,
    );
    await this.renderer.init();
    this.renderer.fixParticleSkinSeed(particleSkinSeedFromUrl(new URLSearchParams(window.location.search)));
    this.view = this.computeView();
    this.renderer.setViewScale(this.view.scale);
    applyRendererSettings(this.renderer, this.settings, this.shouldShowParticleLeader());

    this.physics = new DotpingPhysicsWorld(
      this.rapier,
      this.view.worldWidth,
      this.view.worldHeight,
      this.settings,
    );
    this.physics.setDiagnosticsEnabled(this.physicsDiagnosticsWanted());
    // `?pseed=` fixes the draw of the dots' sizes too (`Size spread`).
    this.physics.fixSizeSeed(particleSkinSeedFromUrl(new URLSearchParams(window.location.search)));
    if (this.debugProfile === 'perf') {
      this.renderer.setRenderTimeListener((ms) => {
        this.activeProfiler()?.record('pixiRender', ms);
      });
    }

    this.buildUi();
    this.attachEvents();
    this.restartFrameLoop();

    const startSpeed = startSpeedFromUrl(window.location.search);
    if (startSpeed !== null) {
      this.setPresetStart({ ...this.presetStart, particleSpeed: startSpeed });
      this.applyPresetStart();
    }

    const benchId = this.debugProfile === 'perf'
      ? benchIdFromParams(new URLSearchParams(window.location.search))
      : null;
    if (benchId) {
      this.applySelectedPreset(benchPresetValue(benchId));
      // Presets now carry shapes and effects, so `?fx=` is applied again on
      // top of the bench (the URL wins at startup). The debug line then
      // reports the bench as modified, which it is.
      if (new URLSearchParams(window.location.search).has('fx')) {
        this.updateSettings(settingsFromUrl(this.settings, window.location.search), false, false);
        this.syncUiFromSettings();
      }
    }
    const factoryBench = this.debugProfile === 'perf' && !benchId
      ? factoryBenchFromParams(new URLSearchParams(window.location.search))
      : null;
    if (factoryBench) {
      this.applySelectedPreset(factoryBench.value);
      this.factoryBench = factoryBench;
      this.benchStartedAt = performance.now();
    }
    // Presets carry the skins (2026-12-06), so the URL's skin switches are
    // laid over a bench again: the cost check runs the same bench with and
    // without a skin.
    const urlSkin = skinFromUrlParams(new URLSearchParams(window.location.search));
    if ((benchId || factoryBench) && Object.keys(urlSkin).length > 0) {
      this.updateSettings(urlSkin, false, false);
      this.syncUiFromSettings();
    }

    if (restored) {
      this.finishWorkingStateRestore(restored);
    }
    this.startWorkProtection();
  }

  dispose() {
    if (this.frameHandle !== 0) {
      cancelAnimationFrame(this.frameHandle);
      this.frameHandle = 0;
    }
    window.clearTimeout(this.workingStateSaveTimer);
    window.clearInterval(this.fileBackupTimer);
    this.renderer?.dispose();
  }

  private beginWorkingStateRestore() {
    if (!workingStateAllowed(window.location.search)) {
      return null;
    }
    try {
      return beginWorkingStateBoot(window.localStorage);
    } catch {
      return null;
    }
  }

  private finishWorkingStateRestore(restored: WorkingState) {
    // Restored, not replayed: the reload keeps the scene a fresh build gives.
    this.setPresetStart(restored.start);
    this.snapshots = restored.settings.snapshots
      ? [...restored.settings.snapshots]
      : emptySnapshotSlots();
    this.snapshotBase = null;
    this.snapPinned = restored.settings.snapPinned === true;
    this.showPresetMyPanel(restored.settings.myPanelItems);
    this.setPinnedGroup(restored.settings.pinnedGroup ?? null, false);
    this.lastAppliedPresetValue = restored.lastAppliedValue;
    if (
      restored.snapshot
      && restored.presetValue !== 'custom'
      && presetSettingsForValue(restored.presetValue, this.userPresets)
    ) {
      // Rebuilt like a freshly applied preset: unknown My Panel rows and
      // snapshot fields that are no longer stored are dropped.
      const { pinnedGroup, myPanelItems, snapshots, snapPinned, ...snapshot } = restored.snapshot;
      this.activePresetValue = restored.presetValue;
      // Unknown rows are skipped here too, as they are in the shown list.
      this.activePresetSnapshot = presetFromSettings(
        { ...this.settings, ...snapshot },
        pinnedGroup ?? null,
        myPanelFromPresetItems(myPanelItems, this.controls.ids())?.items,
        snapshots,
        snapPinned === true,
      );
    }
    this.syncUiFromSettings();
    this.applyPinnedSettingsPlacement();
    this.syncPresetSelectSelection();
    const outcome = presetEditOutcome(
      this.currentPresetSettings(),
      this.activePresetSnapshot,
      this.activePresetValue,
    );
    this.setPresetStatus(
      outcome === 'applied' ? 'Applied' : outcome === 'modified' ? 'Modified' : 'Restored',
    );
  }

  // Keeps unsaved tuning in the browser and, if the viewer chose a file, on disk.
  private startWorkProtection() {
    const allowed = workingStateAllowed(window.location.search);
    const environment = browserFileBackupEnvironment();
    this.fileBackup = new FileBackup(
      allowed ? environment : { ...environment, pickFile: null },
      () => createAutosaveExport(
        this.userPresets,
        presetFromSettings(
          this.settings,
          this.activePinnedGroupId,
          this.shownMyPanel.items,
          this.snapshots,
          this.snapPinned,
        ),
        presetFormationLabel(this.activePresetValue, this.userPresets),
        this.worldViewport(),
        this.presetStart,
      ),
      (status, savedAt) => this.presetPanel?.setBackupRow(fileBackupRowView(status, savedAt)),
    );
    void this.fileBackup.start();
    if (!allowed) {
      return;
    }

    try {
      this.workingStateSaver = new WorkingStateSaver(window.localStorage, () => this.readWorkingState());
    } catch {
      this.workingStateSaver = null;
    }
    const finishBoot = () => {
      try {
        finishWorkingStateBoot(window.localStorage);
      } catch {
        // Storage can be unavailable in private windows; nothing was restored.
      }
    };
    window.setTimeout(finishBoot, WORKING_STATE_STABLE_MS);
    this.fileBackupTimer = window.setInterval(() => {
      void this.fileBackup?.tick();
    }, FILE_BACKUP_INTERVAL_MS);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        // No frames run while hidden; the spin sound would hold its tone.
        this.audio.stopSpin();
        this.flushWorkingState();
        void this.fileBackup?.tick();
      }
    });
    window.addEventListener('pagehide', () => {
      this.flushWorkingState();
      finishBoot();
    });
  }

  private readWorkingState(): WorkingState {
    return {
      settings: this.currentPresetSettings(),
      presetValue: this.activePresetValue,
      snapshot: this.activePresetSnapshot,
      lastAppliedValue: this.lastAppliedPresetValue,
      designViewport: this.designViewport,
      start: { ...this.presetStart },
    };
  }

  private scheduleWorkingStateSave() {
    if (!this.workingStateSaver || this.workingStateSaveTimer !== 0) {
      return;
    }
    this.workingStateSaveTimer = window.setTimeout(() => this.flushWorkingState(), WORKING_STATE_SAVE_DELAY_MS);
  }

  private flushWorkingState() {
    window.clearTimeout(this.workingStateSaveTimer);
    this.workingStateSaveTimer = 0;
    try {
      this.workingStateSaver?.flush();
    } catch {
      // A full or blocked store must not interrupt play; the next change tries again.
    }
  }

  private handleFileBackupAction(action: FileBackupAction) {
    const backup = this.fileBackup;
    if (action === 'choose') {
      void backup?.choose();
    } else if (action === 'resume') {
      void backup?.resume();
    } else {
      void backup?.stop();
    }
  }

  private readonly tick = (time: number) => {
    this.frameHandle = 0;
    try {
      const renderer = this.requireRenderer();
      const physics = this.requirePhysics();
      const profiler = this.activeProfiler();
      const tickStartedAt = profiler ? performance.now() : 0;
      profiler?.record('interval', time - this.lastTime);
      const deltaSeconds = Math.min((time - this.lastTime) / 1000, MAX_FRAME_SECONDS);
      this.lastTime = time;

      this.pointers?.feed(physics);
      physics.setDeviceGravity(this.syncDeviceTilt());

      let impacts: ImpactEvent[] = [];
      const fixedSteps = this.stepClock.advance(deltaSeconds);
      for (let step = 0; step < fixedSteps; step += 1) {
        const stepStartedAt = performance.now();
        const result = physics.step(FIXED_STEP_SECONDS);
        this.stepClock.recordStepCost(performance.now() - stepStartedAt);
        // Sound still takes only the last step's collisions (separate topic:
        // `Proposed Audio From Every Step`).
        impacts = result.impacts;
        this.recordStepMetrics(result.metrics);
        if (profiler) {
          profiler.record('preStep', result.metrics.preStepMs);
          profiler.record('worldStep', result.metrics.durationMs);
          profiler.record('postStep', result.metrics.postStepMs);
        }
      }
      this.fixedStepsLastFrame = fixedSteps;

      // Particle angles are read only while the particles draw their spin
      // (a marble skin always turns with the dot).
      physics.readParticleAngles = this.settings.particleShapeTurn === 'spin' || this.settings.particleSkin !== 'off';
      const snapshot = measurePhase(profiler, 'snapshot', () => physics.snapshot());
      measurePhase(profiler, 'build', () => renderer.render(snapshot));
      measurePhase(profiler, 'audio', () => {
        this.audio.playImpacts(impacts);
        // The spin sound follows the spin read inside the physics step (a
        // direct Rapier read can trap on iPad WebKit), and in stereo the
        // Ball's place and angle (for the pegs) in this frame's snapshot.
        this.audio.playSpin(
          physics.overlayBallSpin,
          spinSoundTuning(this.settings),
          impactPan(snapshot.controlBall.x, snapshot.width),
          snapshot.controlBall.angle,
        );
      });
      this.updateSoundUnlockButton(time);
      if (profiler) {
        profiler.record('tick', performance.now() - tickStartedAt);
        profiler.endFrame(time, fixedSteps);
      }
      this.updateDebug(deltaSeconds, impacts.length);
    } catch (error) {
      this.pauseFrameLoop(error);
      return;
    }

    this.frameHandle = requestAnimationFrame(this.tick);
  };

  private restartFrameLoop() {
    if (this.frameHandle !== 0) {
      cancelAnimationFrame(this.frameHandle);
    }
    this.stepClock.reset();
    this.lastTime = performance.now();
    this.frameProfiler.reset();
    if (this.frameLoopPaused) {
      // The paused text goes; the next frame writes the overlay afresh.
      this.frameLoopPaused = false;
      this.lastDebugText = '';
    }
    this.frameHandle = requestAnimationFrame(this.tick);
  }

  private pauseFrameLoop(error: unknown) {
    console.error('Dotping frame loop paused', error);
    this.stepClock.reset();
    this.fixedStepsLastFrame = 0;
    this.setPresetStatus('Scene paused - press Reset');
    this.frameLoopPaused = true;
    this.audio.stopSpin();
    this.showFrameLoopError(error);
  }

  // The overlay keeps its last text, with the error under the build lines.
  // Nothing here asks the physics world or Rapier: after a WebAssembly trap
  // they may throw again. Copy Debug takes the same text; Reset clears it.
  private showFrameLoopError(error: unknown) {
    try {
      const lastText = this.lastDebugText || this.withBuildLine(['dotping_debug']).join('\n');
      this.lastDebugText = withFrameLoopError(lastText, frameLoopErrorLines(error, performance.now() / 1000));
    } catch {
      this.lastDebugText = withFrameLoopError('dotping_debug', frameLoopErrorLines(error, performance.now() / 1000));
    }
    if (this.debugEl && this.settings.debug) {
      this.debugEl.textContent = this.lastDebugText;
    }
  }

  // `applyStart` is off only for perf benches, which keep the plain fresh
  // build so every run is measured from the same kind of layout.
  private resetScene(applyStart = true) {
    this.requirePhysics().reset();
    this.afterFreshBuild(applyStart);
    this.setPresetStatus('Scene reset');
  }

  // What follows a fresh build of the scene (`Reset`, a preset switch):
  // every finger is let go, the start is applied, the frame loop restarts.
  private afterFreshBuild(applyStart: boolean) {
    this.pointers?.releaseAll(this.requirePhysics());
    if (applyStart) {
      this.applyPresetStart();
    }
    this.restartFrameLoop();
  }

  private buildUi() {
    const viewScaleButton = document.createElement('button');
    viewScaleButton.className = 'view-scale-button';
    viewScaleButton.type = 'button';
    viewScaleButton.addEventListener('click', () => {
      this.setViewScaleMode(this.viewScaleMode === 'fit' ? '1:1' : 'fit');
    });
    this.viewScaleButton = viewScaleButton;
    this.root.appendChild(viewScaleButton);
    this.syncViewScaleButton();

    const settingsButton = document.createElement('button');
    settingsButton.className = 'settings-button';
    settingsButton.type = 'button';
    settingsButton.setAttribute('aria-controls', 'settings-panel');
    settingsButton.setAttribute('aria-expanded', 'false');
    settingsButton.setAttribute('aria-label', 'Settings');
    settingsButton.title = 'Settings';
    settingsButton.addEventListener('click', () => {
      this.setSettingsPanelOpen(!this.hudEl?.classList.contains('hud--open'));
    });
    this.settingsButton = settingsButton;
    this.root.appendChild(settingsButton);

    const pinnedSettings = document.createElement('div');
    pinnedSettings.className = 'pinned-settings';
    pinnedSettings.setAttribute('aria-label', 'Pinned settings');
    pinnedSettings.hidden = true;
    this.pinnedSettingsEl = pinnedSettings;
    this.root.appendChild(pinnedSettings);

    const panel = document.createElement('div');
    panel.className = 'hud';
    panel.id = 'settings-panel';
    panel.setAttribute('aria-label', 'Settings');
    this.hudEl = panel;

    const header = document.createElement('div');
    header.className = 'hud__header';

    const close = document.createElement('button');
    close.className = 'hud__icon-button hud__close';
    close.type = 'button';
    close.textContent = 'x';
    close.title = 'Close settings';
    close.setAttribute('aria-label', 'Close settings');
    close.addEventListener('click', () => this.setSettingsPanelOpen(false));

    this.activeSettingsTab = resolveInitialSettingsTab(loadSettingsTab());
    this.settingsTabs = createSettingsTabs<SettingsTabId>(SETTINGS_TABS, (tab) => {
      this.setSettingsTab(tab);
    });

    header.append(this.settingsTabs.element, close);

    const presetGroup = this.createPresetControls();

    // Each card's controls are built in `cards/`; the app adds the pins,
    // the groups and their place in the panel.
    const card: CardContext = {
      settings: () => this.settings,
      update: (patch, rebuild, markPresetCustom) => this.updateSettings(patch, rebuild, markPresetCustom),
      define: (definition) => this.defineControl(definition),
    };
    const modeRows = buildModeCard(card, {
      random: () => this.requirePhysics().arrangeRandomParticles(),
      flash: () => this.requirePhysics().arrangeFlashParticles(),
      name: () => this.arrangePresetNameParticles(),
    });
    const ballRows = buildBallCard(card, this.controls);
    const spinRows = buildSpinCard(card);
    const particleRows = buildParticlesCard(card, this.controls, (control) => {
      this.particleSizeValueEls.add(control.value);
      this.syncParticleLoadValue();
      return () => this.particleSizeValueEls.delete(control.value);
    });
    const interactionRows = buildInteractionCard(card);
    const audioCard = buildAudioCard(card, {
      setSoundEnabled: (enabled) => this.audio.setEnabled(enabled),
      audioOutput: () => this.audioOutput,
      setAudioOutput: (output) => this.setAudioOutput(output),
    });
    const utilityRows = buildUtilityCard(card, {
      audio: this.audio,
      debugChanged: () => {
        this.requirePhysics().setDiagnosticsEnabled(this.physicsDiagnosticsWanted());
        this.frameProfiler.reset();
      },
      copyDebug: (button) => {
        void this.copyDebug(button);
      },
      reset: () => this.resetScene(),
    });

    const modePin = createPinButton<PinnableGroupId>('mode', 'Mode', (id) => {
      this.togglePinnedGroup(id);
    });
    const ballPin = createPinButton<PinnableGroupId>('ball', 'Ball', (id) => {
      this.togglePinnedGroup(id);
    });
    const spinPin = createPinButton<PinnableGroupId>('spin', 'Spin', (id) => {
      this.togglePinnedGroup(id);
    });
    const particlesPin = createPinButton<PinnableGroupId>('particles', 'Particles', (id) => {
      this.togglePinnedGroup(id);
    });
    const interactionPin = createPinButton<PinnableGroupId>('interaction', 'Interaction', (id) => {
      this.togglePinnedGroup(id);
    });
    const audioPin = createPinButton<PinnableGroupId>('audio', 'Audio', (id) => {
      this.togglePinnedGroup(id);
    });

    const modeGroup = createSettingsGroup('Mode', 'mode', modeRows, modePin);
    const ballGroup = createSettingsGroup('Ball', 'ball', ballRows, ballPin);
    const spinGroup = createSettingsGroup('Spin', 'spin', spinRows, spinPin);
    const dotsGroup = createSettingsGroup('Particles', 'particles', particleRows, particlesPin);
    const interactionGroup = createSettingsGroup('Interaction', 'interaction', interactionRows, interactionPin);
    const audioGroup = createSettingsGroup('Audio', 'audio', audioCard.rows, [audioCard.sound, audioPin]);
    const utilityGroup = createSettingsGroup('Utility', 'utility', utilityRows);
    const myGroup = this.createMyPanelGroup();
    const snapGroup = this.createSnapGroup();
    const modeMarker = this.registerPinnableGroup('mode', 'Mode', modeGroup, modePin);
    const ballMarker = this.registerPinnableGroup('ball', 'Ball', ballGroup, ballPin);
    const spinMarker = this.registerPinnableGroup('spin', 'Spin', spinGroup, spinPin);
    const particlesMarker = this.registerPinnableGroup(
      'particles',
      'Particles',
      dotsGroup,
      particlesPin,
    );
    const interactionMarker = this.registerPinnableGroup(
      'interaction',
      'Interaction',
      interactionGroup,
      interactionPin,
    );
    const audioMarker = this.registerPinnableGroup('audio', 'Audio', audioGroup, audioPin);
    this.settingsCards = new Map<SettingsCardId, HTMLElement>([
      ['preset', presetGroup],
      ['my', myGroup],
      ['snap', snapGroup],
      ['mode', modeGroup],
      ['ball', ballGroup],
      ['spin', spinGroup],
      ['particles', dotsGroup],
      ['interaction', interactionGroup],
      ['audio', audioGroup],
      ['utility', utilityGroup],
    ]);

    this.syncUiFromSettings = () => {
      this.controls.syncAll();
      audioCard.sync();
    };

    // My Panel copies need every definition, so load it after all controls exist.
    this.myPanelState = loadMyPanelState(this.controls.ids());
    this.renderMyPanel();

    panel.append(
      header,
      presetGroup,
      this.myPanelMarker,
      myGroup,
      this.snapMarker,
      snapGroup,
      modeMarker,
      modeGroup,
      ballMarker,
      ballGroup,
      spinMarker,
      spinGroup,
      particlesMarker,
      dotsGroup,
      interactionMarker,
      interactionGroup,
      audioMarker,
      audioGroup,
      utilityGroup,
    );
    this.root.appendChild(panel);
    this.setSettingsPanelOpen(false);

    this.debugEl = document.createElement('div');
    this.debugEl.className = 'debug';
    this.root.appendChild(this.debugEl);

    this.createFrontPresetBar();

    this.soundUnlockButton = document.createElement('button');
    this.soundUnlockButton.type = 'button';
    this.soundUnlockButton.className = 'sound-unlock-button';
    this.soundUnlockButton.textContent = 'Tap for sound';
    this.soundUnlockButton.hidden = true;
    this.soundUnlockButton.addEventListener('click', () => {
      this.audio.unlock();
    });
    this.root.appendChild(this.soundUnlockButton);

    const debugCopyButton = document.createElement('button');
    debugCopyButton.className = 'debug-copy-button';
    debugCopyButton.type = 'button';
    debugCopyButton.textContent = 'Copy Debug';
    debugCopyButton.title = 'Copy current debug diagnostics';
    debugCopyButton.setAttribute('aria-label', 'Copy current debug diagnostics');
    debugCopyButton.hidden = true;
    debugCopyButton.addEventListener('click', () => {
      void this.copyDebug(debugCopyButton);
    });
    this.debugCopyButton = debugCopyButton;
    this.root.appendChild(debugCopyButton);
  }

  private defineControl(definition: ControlDefinition) {
    const instance = this.controls.define(definition);
    this.attachPick(definition.id, definition.panelLabel, instance.element, this.cardPicks);
    return instance.element;
  }

  private attachPick(id: string, panelLabel: string, host: HTMLElement, picks: PickButton[]) {
    const button = attachPickButton(host, panelLabel, () => this.toggleMyPanelItem(id));
    picks.push({ id, button });
    this.syncPickButton(id, button);
  }

  private get shownMyPanel() {
    return this.presetMyPanel ?? this.myPanelState;
  }

  // The current state as a preset. Rows are included only while a preset's copy
  // is shown; the browser's own list is not part of the preset.
  private currentPresetSettings() {
    return presetFromSettings(
      this.settings,
      this.activePinnedGroupId,
      this.presetMyPanel?.items,
      this.snapshots,
      this.snapPinned,
    );
  }

  // Rebuilds the rows only when they change, so choosing a preset from the
  // Preset row in My Panel does not replace that row without need.
  private showPresetMyPanel(items: readonly string[] | undefined) {
    const before = this.shownMyPanel.items;
    this.presetMyPanel = myPanelFromPresetItems(items, this.controls.ids());
    const after = this.shownMyPanel.items;
    if (before.length !== after.length || before.some((id, index) => id !== after[index])) {
      this.renderMyPanel();
    }
  }

  private changeShownMyPanel(next: MyPanelState) {
    if (this.presetMyPanel) {
      this.presetMyPanel = next;
      this.renderMyPanel();
      this.markPresetCustom();
      return;
    }
    this.myPanelState = next;
    saveMyPanelState(next);
    this.renderMyPanel();
  }

  private syncPickButton(id: string, button: HTMLButtonElement) {
    const picked = this.shownMyPanel.items.includes(id);
    const full = this.shownMyPanel.items.length >= MY_PANEL_MAX_ITEMS;
    const label = button.dataset.label ?? id;
    button.setAttribute('aria-pressed', `${picked}`);
    button.disabled = !picked && full;
    button.title = picked
      ? `Remove ${label} from My Panel`
      : full
        ? `My Panel is full (${MY_PANEL_MAX_ITEMS})`
        : `Add ${label} to My Panel`;
    button.setAttribute('aria-label', button.title);
  }

  private syncPickButtons() {
    for (const pick of [...this.cardPicks, ...this.myPanelPicks]) {
      this.syncPickButton(pick.id, pick.button);
    }
  }

  private createMyPanelGroup() {
    const pin = document.createElement('button');
    pin.className = 'hud__button hud__pin-button';
    pin.type = 'button';
    pin.addEventListener('click', () => {
      this.togglePinnedGroup('my');
    });
    this.myPanelPinButton = pin;

    const restoreDefault = document.createElement('button');
    restoreDefault.className = 'hud__button hud__pin-button hud__my-default';
    restoreDefault.type = 'button';
    restoreDefault.textContent = 'Default';
    restoreDefault.title = 'Fill My Panel with the default items';
    restoreDefault.setAttribute('aria-label', restoreDefault.title);
    restoreDefault.addEventListener('click', () => {
      // Only an empty panel can be filled, so defined rows are never overwritten.
      if (this.shownMyPanel.items.length > 0) {
        return;
      }
      this.changeShownMyPanel(restoreDefaultMyPanelItems(this.controls.ids()));
    });
    this.myPanelDefaultButton = restoreDefault;

    const items = document.createElement('div');
    items.className = 'hud__my-items';
    this.myPanelItemsEl = items;

    const hint = document.createElement('p');
    hint.className = 'hud__my-hint';
    hint.textContent = `Tap the dot at the left of a setting to add it here (up to ${MY_PANEL_MAX_ITEMS}).`;
    this.myPanelHintEl = hint;

    const group = createSettingsGroup('My Panel', 'my', [hint, items], [restoreDefault, pin]);
    this.myPanelEl = group;
    return group;
  }

  // The Snap panel: slots 1 to 4 with `Rec` and `Del`, and a pin of its own.
  private createSnapGroup() {
    const pin = document.createElement('button');
    pin.className = 'hud__button hud__pin-button';
    pin.type = 'button';
    pin.addEventListener('click', () => this.toggleSnapPinned());
    this.snapPinButton = pin;

    const hint = document.createElement('p');
    hint.className = 'hud__snap-hint';
    hint.textContent = 'Tap Rec, then a slot, to keep the current settings.';
    this.snapHintEl = hint;

    const group = createSettingsGroup(
      'Snap',
      'snap',
      [this.createSnapshotBar(), this.createSnapCopy().element, hint],
      [pin],
    );
    this.snapEl = group;
    return group;
  }

  private toggleSnapPinned() {
    this.snapPinned = !this.snapPinned;
    this.applyPinnedSettingsPlacement();
    this.markPresetCustom();
    this.scheduleWorkingStateSave();
  }

  // Slot buttons 1 to 4, `Rec` and `Del`. Spec: `Snap Panel`.
  private createSnapshotBar() {
    const bar = document.createElement('div');
    bar.className = 'hud__snapshots';
    this.snapshotButtons = this.snapshots.map((_, index) => {
      const button = document.createElement('button');
      button.className = 'hud__button hud__snapshot';
      button.type = 'button';
      button.textContent = `${index + 1}`;
      button.addEventListener('click', () => this.pressSnapshot(index));
      bar.append(button);
      return button;
    });

    const modeButton = (mode: 'rec' | 'del', text: string) => {
      const button = document.createElement('button');
      button.className = `hud__button hud__snapshot-mode hud__snapshot-${mode}`;
      button.type = 'button';
      button.textContent = text;
      button.addEventListener('click', () => {
        this.snapshotMode = this.snapshotMode === mode || this.isSnapPinnedShown() ? 'off' : mode;
        this.snapCopy?.close();
        this.syncSnapshotBar();
      });
      bar.append(button);
      return button;
    };
    this.snapshotRecButton = modeButton('rec', 'Rec');
    this.snapshotDelButton = modeButton('del', 'Del');
    bar.append(this.createSnapCopy().button);
    this.snapshotBarEl = bar;
    return bar;
  }

  private createSnapCopy() {
    this.snapCopy ??= new SnapCopyPanel({
      slots: () => this.snapshots,
      base: () => this.snapshotBase,
      current: () => presetSnapshotFromSettings(this.settings),
      label: (id) => this.controls.definition(id)?.panelLabel ?? id,
      opened: () => {
        this.snapshotMode = 'off';
        this.syncSnapshotBar();
      },
      apply: (groups, targets) => {
        this.snapshots = copySnapGroups(
          this.snapshots, presetSnapshotFromSettings(this.settings), groups, targets,
        );
        this.markPresetCustom();
        this.syncSnapshotBar();
        this.scheduleWorkingStateSave();
      },
    });
    return this.snapCopy;
  }

  private isSnapPinnedShown() {
    return this.snapEl?.classList.contains('hud__group--pinned') ?? false;
  }

  private pressSnapshot(index: number) {
    const mode = this.isSnapPinnedShown() ? 'off' : this.snapshotMode;
    if (mode === 'rec') {
      this.snapshotBase = index;
      this.setSnapshotSlot(index, presetSnapshotFromSettings(this.settings));
    } else if (mode === 'del') {
      if (this.snapshotBase === index) {
        this.snapshotBase = null;
      }
      this.setSnapshotSlot(index, null);
    } else {
      if (this.snapshots[index]) {
        this.snapshotBase = index;
      }
      this.applySnapshot(index);
    }
  }

  // Records or empties one slot, then disarms `Rec` / `Del`.
  private setSnapshotSlot(index: number, snapshot: PresetSnapshotSlots[number]) {
    const next = [...this.snapshots];
    next[index] = snapshot;
    this.snapshots = next;
    this.snapshotMode = 'off';
    this.markPresetCustom();
    // A pinned Snap panel may appear or go with its last slot.
    this.applyPinnedSettingsPlacement();
    this.scheduleWorkingStateSave();
  }

  // Live switch: the same path as changing the controls by hand, without
  // replaying the start, so the dots keep moving.
  private applySnapshot(index: number) {
    const snapshot = this.snapshots[index];
    if (!snapshot) {
      return;
    }
    this.updateSettings({ ...snapshot });
    this.syncUiFromSettings();
  }

  private hasSnapshots() {
    return this.snapshots.some(Boolean);
  }

  private syncSnapshotBar() {
    const bar = this.snapshotBarEl;
    if (!bar) {
      return;
    }
    const pinned = this.isSnapPinnedShown();
    if (this.snapHintEl) {
      this.snapHintEl.hidden = pinned || this.hasSnapshots();
    }
    if (pinned) {
      // A tap on the pinned panel only ever switches.
      this.snapshotMode = 'off';
    }
    const mode = this.snapshotMode;
    const current = presetSnapshotFromSettings(this.settings);
    bar.hidden = pinned && !this.hasSnapshots();
    bar.classList.toggle('is-recording', mode === 'rec');
    bar.classList.toggle('is-deleting', mode === 'del');
    this.snapshotButtons.forEach((button, index) => {
      const snapshot = this.snapshots[index];
      const lit = presetSnapshotsEqual(snapshot, current);
      // Rec arms every slot; Del and plain switching need a filled one.
      button.disabled = !snapshot && mode !== 'rec';
      button.classList.toggle('is-empty', !snapshot);
      button.setAttribute('aria-pressed', `${lit}`);
      button.title = mode === 'rec'
        ? `Record the current settings in slot ${index + 1}`
        : !snapshot
          ? `Slot ${index + 1} is empty`
          : mode === 'del'
            ? `Empty slot ${index + 1}`
            : `Switch to snapshot ${index + 1}`;
      button.setAttribute('aria-label', button.title);
    });
    const syncModeButton = (
      button: HTMLButtonElement | null,
      own: 'rec' | 'del',
      idle: string,
      armed: string,
    ) => {
      if (!button) {
        return;
      }
      button.hidden = pinned;
      // Del has nothing to empty without a filled slot.
      button.disabled = own === 'del' && !this.hasSnapshots();
      button.setAttribute('aria-pressed', `${mode === own}`);
      button.title = mode === own ? armed : idle;
      button.setAttribute('aria-label', button.title);
    };
    syncModeButton(this.snapshotRecButton, 'rec',
      'Record the current settings: tap Rec, then a slot', 'Cancel recording');
    syncModeButton(this.snapshotDelButton, 'del',
      'Empty a slot: tap Del, then a slot', 'Cancel emptying');
    this.snapCopy?.sync(pinned);
  }

  private renderMyPanel() {
    const itemsEl = this.myPanelItemsEl;
    if (!itemsEl) {
      return;
    }

    for (const instance of this.myPanelInstances) {
      this.controls.release(instance);
    }
    this.myPanelInstances = [];
    this.myPanelPicks = [];
    itemsEl.replaceChildren();

    let actionRow: HTMLDivElement | null = null;
    for (const id of this.shownMyPanel.items) {
      const definition = this.controls.definition(id);
      if (!definition) {
        continue;
      }
      const instance = this.controls.createInstance(id, definition.panelLabel);
      // Shows the item's label in its source card's colour.
      instance.element.dataset.source = definition.card;
      this.myPanelInstances.push(instance);
      this.attachPick(id, definition.panelLabel, instance.element, this.myPanelPicks);
      if (definition.kind === 'action') {
        // Neighbouring buttons such as Flash and Name share one row.
        if (!actionRow) {
          actionRow = document.createElement('div');
          actionRow.className = 'hud__my-actions';
          itemsEl.append(actionRow);
        }
        actionRow.append(instance.element);
      } else {
        actionRow = null;
        itemsEl.append(instance.element);
      }
    }

    const count = this.shownMyPanel.items.length;
    if (this.myPanelHintEl) {
      this.myPanelHintEl.hidden = count > 0;
    }
    itemsEl.hidden = count <= 0;
    this.syncParticleLoadValue();
    this.syncPickButtons();
    this.applySettingsTab();
    this.applyPinnedSettingsPlacement();
  }

  private toggleMyPanelItem(id: string) {
    const shown = this.shownMyPanel;
    const next = toggleMyPanelItem(shown, id);
    if (next !== shown) {
      this.changeShownMyPanel(next);
    }
  }

  private setSettingsTab(tab: SettingsTabId) {
    this.activeSettingsTab = tab;
    saveSettingsTab(tab);
    this.applySettingsTab();
    if (this.hudEl) {
      this.hudEl.scrollTop = 0;
    }
  }

  private applySettingsTab() {
    const tab = this.activeSettingsTab;
    for (const [card, element] of this.settingsCards) {
      element.classList.toggle('is-tab-hidden', card !== tab);
    }
    this.settingsTabs?.select(tab);
  }

  private attachEvents() {
    const canvas = this.requireRenderer().canvas;

    const pointers = new BallPointers(
      canvas,
      (rect) => ({
        x: this.requireRenderer().width / rect.width / this.view.scale,
        y: this.requireRenderer().height / rect.height / this.view.scale,
      }),
      () => this.physics,
    );
    this.pointers = pointers;

    canvas.addEventListener('pointerdown', (event) => {
      this.audio.unlock();
      pointers.down(event);
    });

    canvas.addEventListener('pointermove', (event) => pointers.move(event));

    // Touch pointerdown does not grant user activation; touch pointerup does.
    canvas.addEventListener('pointerup', (event) => {
      this.audio.unlock();
      this.askDeviceTilt();
      this.lastCanvasUnlockAttemptAt = performance.now();
      pointers.up(event);
    });

    // A tap on any Settings control also carries activation; start audio right
    // there instead of waiting for the next canvas touch.
    const unlockFromPage = () => {
      this.audio.unlock();
      this.askDeviceTilt();
    };
    for (const type of ['pointerup', 'click', 'keydown']) {
      document.addEventListener(type, unlockFromPage, { capture: true });
    }
    canvas.addEventListener('pointercancel', (event) => pointers.up(event));

    // iPadOS shows its text loupe on long press even with user-select: none.
    // Pointer events still fire after the touch default is cancelled.
    canvas.addEventListener('touchstart', (event) => event.preventDefault(), { passive: false });

    window.addEventListener('resize', () => {
      const renderer = this.requireRenderer();
      renderer.resize();
      this.applyViewScale();
      if (!window.matchMedia(PHONE_LAYOUT_QUERY).matches) {
        this.setSettingsPanelOpen(false);
      }
    });

    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        this.setSettingsPanelOpen(false);
      }
    });
  }

  // `Tilt` `Device`: start the sensor while chosen, stop it when not; the
  // device's gravity for the coming steps, null without a reading.
  private syncDeviceTilt() {
    if (this.settings.tiltMode !== 'device') {
      if (this.deviceTilt.state !== 'off') {
        this.deviceTilt.stop();
      }
      return null;
    }
    this.deviceTilt.start(false);
    return this.deviceTilt.gravity();
  }

  // A tap is a user gesture: iOS asks for the sensor's permission only from
  // one (a preset opened in `Device`, or a `change` iOS does not count).
  // Called on `pointerup` and `click`, never on `pointerdown`: a touch
  // `pointerdown` is no gesture on iOS, and its failed request would leave
  // the state `asking` while the `pointerup` that could ask goes by.
  private askDeviceTilt() {
    if (this.settings.tiltMode === 'device' && this.deviceTilt.state !== 'live') {
      this.deviceTilt.start(true);
    }
  }

  private updateSettings(
    patch: Partial<DotpingSettings>,
    rebuild = true,
    markPresetCustom = true,
    // Build the physics scene anew rather than keep it (a preset switch).
    fresh = false,
  ) {
    this.settings = { ...this.settings, ...patch };
    this.audio.setEnabled(this.settings.soundEnabled);
    this.audio.setTuning(this.settings);

    if (markPresetCustom) {
      this.markPresetCustom();
    }

    if (rebuild) {
      this.requirePhysics().updateSettings(this.settings, fresh);
    }
    this.syncParticleLoadValue();
    if (this.renderer) {
      applyRendererSettings(this.renderer, this.settings, this.shouldShowParticleLeader());
    }
    this.syncSnapshotBar();
    this.scheduleWorkingStateSave();
  }

  private shouldShowParticleLeader() {
    return this.settings.particleLeaderVisible && this.settings.dotCombiMode === 'velocity';
  }

  private arrangePresetNameParticles(reportStatus = true) {
    const physics = this.requirePhysics();
    if (physics.particleCount <= 0) {
      if (reportStatus) {
        this.setPresetStatus('No particles');
      }
      return false;
    }

    const targets = this.presetNameTargets(physics.particleCount);
    if (targets.length <= 0 || !physics.arrangeParticlesToTargets(targets)) {
      if (reportStatus) {
        this.setPresetStatus('Name unavailable');
      }
      return false;
    }

    if (reportStatus) {
      this.setPresetStatus('Name formed');
    }
    return true;
  }

  private presetNameTargets(particleCount: number) {
    return createMessageFormationTargets({
      text: presetMessageText(this.activePresetValue, this.userPresets),
      particleCount,
      particleRadius: this.settings.particleRadius,
      worldWidth: this.view.worldWidth,
      worldHeight: this.view.worldHeight,
      mobile: window.matchMedia(PHONE_LAYOUT_QUERY).matches,
      settingsOpen: this.isSettingsPanelOpen(),
    });
  }

  private syncParticleLoadValue() {
    if (this.particleSizeValueEls.size <= 0) {
      return;
    }

    const load = estimateParticleLoad({
      width: this.view.worldWidth,
      height: this.view.worldHeight,
      particleCount: this.settings.particleCount,
      particleRadius: this.settings.particleRadius,
      areaFactor: meanAreaFactor(this.settings.particleSizeSpread),
    });
    const title = particleLoadTitle(load);
    for (const valueEl of this.particleSizeValueEls) {
      for (const className of PARTICLE_LOAD_VALUE_CLASSES) {
        valueEl.classList.remove(className);
      }
      if (load.level !== 'normal') {
        valueEl.classList.add(`hud__value--load-${load.level}`);
      }
      valueEl.title = title;
    }
  }

  private screenViewport(): Viewport {
    const renderer = this.requireRenderer();
    return { width: renderer.width, height: renderer.height };
  }

  // The preset's design screen as it is recorded on Save and Export: the
  // current world size (the browser size in `1:1`).
  private worldViewport(): Viewport {
    return { width: this.view.worldWidth, height: this.view.worldHeight };
  }

  private computeView() {
    return computeViewScale(this.screenViewport(), this.designViewport, this.viewScaleMode);
  }

  // Recomputes the world size after a resize, a mode change or a new design
  // screen. `1:1` keeps today's clamp-on-resize behaviour; `Fit` maps bodies
  // proportionally so the scene keeps its layout.
  private applyViewScale() {
    const previous = this.view;
    const next = this.computeView();
    this.view = next;
    this.requireRenderer().setViewScale(next.scale);
    if (
      this.physics
      && (previous.worldWidth !== next.worldWidth || previous.worldHeight !== next.worldHeight)
    ) {
      this.physics.resize(next.worldWidth, next.worldHeight, previous.mode === 'fit' || next.mode === 'fit');
    }
    this.syncParticleLoadValue();
    this.syncViewScaleButton();
  }

  private setAudioOutput(output: AudioOutput) {
    this.audioOutput = output;
    saveAudioOutput(output);
    this.audio.setOutput(output);
  }

  private setViewScaleMode(mode: ViewScaleMode) {
    this.viewScaleMode = mode;
    saveViewScaleMode(mode);
    this.applyViewScale();
  }

  private syncViewScaleButton() {
    const button = this.viewScaleButton;
    if (!button || !this.renderer) {
      return;
    }

    const fit = this.view.mode === 'fit';
    button.replaceChildren();
    const mode = document.createElement('span');
    mode.className = 'view-scale-button__mode';
    mode.textContent = fit ? 'Fit' : '1:1';
    button.appendChild(mode);
    if (fit) {
      const factor = document.createElement('span');
      factor.className = 'view-scale-button__factor';
      factor.textContent = `×${this.view.scale.toFixed(2)}`;
      button.appendChild(factor);
    }
    button.classList.toggle('view-scale-button--fit', fit);
    button.setAttribute('aria-pressed', `${fit}`);
    const title = viewScaleTitle(this.view, this.designViewport, this.screenViewport());
    button.title = title;
    button.setAttribute('aria-label', title);
  }

  private setSettingsPanelOpen(open: boolean) {
    this.hudEl?.classList.toggle('hud--open', open);
    this.settingsButton?.setAttribute('aria-expanded', `${open}`);
    this.applyPinnedSettingsPlacement();
    this.syncPresetSelectSelection();
  }

  private registerPinnableGroup(
    id: PinnableGroupId,
    title: string,
    element: HTMLDivElement,
    pinButton: HTMLButtonElement,
  ) {
    const marker = document.createComment(`dotping ${id} settings group`);
    this.pinnableGroups.push({ id, title, element, marker, pinButton });
    return marker;
  }

  private togglePinnedGroup(id: PinnableGroupId) {
    const settingsOpen = this.isSettingsPanelOpen();
    const isClosingFrontPinnedGroup = !settingsOpen && this.activePinnedGroupId === id;
    this.setPinnedGroup(
      this.activePinnedGroupId === id ? null : id,
      !isClosingFrontPinnedGroup,
    );
  }

  private setPinnedGroup(id: PresetPinnedGroup, markPresetCustom = true) {
    this.activePinnedGroupId =
      id === 'my' || (id && this.pinnableGroups.some((group) => group.id === id))
        ? id
        : null;
    this.applyPinnedSettingsPlacement();
    if (markPresetCustom) {
      this.markPresetCustom();
    }
    this.scheduleWorkingStateSave();
  }

  private applyPinnedSettingsPlacement() {
    const pinnedHost = this.pinnedSettingsEl;
    const settingsOpen = this.isSettingsPanelOpen();

    const myPanel = this.myPanelEl;
    const restore = (marker: Comment, element: HTMLElement) => {
      const parent = marker.parentNode;
      if (parent && marker.nextSibling !== element) {
        parent.insertBefore(element, marker.nextSibling);
      }
    };
    if (myPanel) {
      restore(this.myPanelMarker, myPanel);
    }
    const snap = this.snapEl;
    if (snap) {
      restore(this.snapMarker, snap);
    }
    for (const group of this.pinnableGroups) {
      restore(group.marker, group.element);
    }

    const pinnedGroup = this.pinnableGroups.find(
      (group) => group.id === this.activePinnedGroupId,
    );
    const showPinnedGroup = Boolean(pinnedHost && pinnedGroup && !settingsOpen);
    // One pin slot: My Panel or one card, never both.
    const myPanelPinned = this.activePinnedGroupId === 'my';
    const showMyPanel = Boolean(
      pinnedHost &&
      myPanel &&
      !settingsOpen &&
      myPanelPinned &&
      this.shownMyPanel.items.length > 0,
    );
    // Its own pin, so it can show beside My Panel or a card. Only filled
    // slots are worth a place in front.
    const showSnap = Boolean(
      pinnedHost && snap && !settingsOpen && this.snapPinned && this.hasSnapshots(),
    );

    if (pinnedHost) {
      pinnedHost.hidden = !showPinnedGroup && !showMyPanel && !showSnap;
      if (showMyPanel && myPanel) {
        pinnedHost.appendChild(myPanel);
      }
      if (showPinnedGroup && pinnedGroup) {
        pinnedHost.dataset.group = pinnedGroup.id;
        pinnedHost.appendChild(pinnedGroup.element);
      } else {
        delete pinnedHost.dataset.group;
      }
      // Last, so it sits at the bottom, nearest the thumb.
      if (showSnap && snap) {
        pinnedHost.appendChild(snap);
      }
    }

    myPanel?.classList.toggle('hud__group--pinned', showMyPanel);
    snap?.classList.toggle('hud__group--pinned', showSnap);
    this.syncSnapshotBar();
    if (this.snapPinButton) {
      this.snapPinButton.textContent = this.snapPinned ? 'Pinned' : 'Pin';
      this.snapPinButton.title = this.snapPinned ? 'Unpin Snap' : 'Pin Snap to front';
      this.snapPinButton.setAttribute('aria-label', this.snapPinButton.title);
      this.snapPinButton.setAttribute('aria-pressed', `${this.snapPinned}`);
    }
    // `Default` only fills an empty panel, and never shows on the pinned panel,
    // where it sat next to the Pin button and replaced rows on a mistaken tap.
    if (this.myPanelDefaultButton) {
      this.myPanelDefaultButton.hidden = showMyPanel || this.shownMyPanel.items.length > 0;
    }
    if (this.myPanelPinButton) {
      this.myPanelPinButton.textContent = myPanelPinned ? 'Pinned' : 'Pin';
      this.myPanelPinButton.title = myPanelPinned ? 'Unpin My Panel' : 'Pin My Panel to front';
      this.myPanelPinButton.setAttribute('aria-label', this.myPanelPinButton.title);
      this.myPanelPinButton.setAttribute('aria-pressed', `${myPanelPinned}`);
    }

    for (const group of this.pinnableGroups) {
      const isActive = group.id === this.activePinnedGroupId;
      group.pinButton.textContent = isActive ? 'Pinned' : 'Pin';
      group.pinButton.title = isActive
        ? `Unpin ${group.title} settings`
        : `Pin ${group.title} settings to front`;
      group.pinButton.setAttribute(
        'aria-label',
        isActive
          ? `Unpin ${group.title} settings`
          : `Pin ${group.title} settings to front`,
      );
      group.pinButton.setAttribute('aria-pressed', `${isActive}`);
      group.element.classList.toggle('hud__group--pinned', isActive && showPinnedGroup);
    }
  }

  private isSettingsPanelOpen() {
    return this.hudEl?.classList.contains('hud--open') ?? false;
  }

  private createPresetControls() {
    this.presetPanel = new PresetPanel(
      {
        onPresetChange: (value) => {
          this.applySelectedPreset(value);
        },
        onSaveCurrent: () => {
          this.saveCurrentPreset();
        },
        onDeleteSelected: () => {
          this.deleteSelectedUserPreset();
        },
        onExportCurrent: () => {
          this.exportCurrentPreset();
        },
        onExportUsers: () => {
          this.exportUserPresets();
        },
        onImportFile: (input) => {
          void this.importPresetFile(input);
        },
        getCurrentFormationLabel: () => presetFormationLabel(this.activePresetValue, this.userPresets),
        onFrontMenuChange: (visible) => {
          this.setFrontPresetBarVisible(visible);
        },
        onBackupAction: (action) => {
          this.handleFileBackupAction(action);
        },
      },
      this.userPresets,
      this.activePresetValue,
      this.frontPresetBarVisible,
      this.shownBenchPresets(),
    );
    this.startControls = new StartControls(this.presetStart, (start) => {
      this.presetStart = start;
      this.scheduleWorkingStateSave();
      this.applyPresetStart();
      this.setPresetStatus('Start replayed');
    });
    this.presetPanel.attachStartControls(this.startControls.element);
    this.defineControl(this.presetSelectControl(this.presetPanel));
    return this.presetPanel.element;
  }

  private createFrontPresetBar() {
    const bar = new FrontPresetBar({
      onPresetChange: (value) => {
        this.applySelectedPreset(value);
      },
      onStep: (step) => {
        this.stepPreset(step);
      },
      onRestart: () => {
        this.applyPresetStart();
        this.setPresetStatus('Restarted');
      },
    });
    bar.visible = this.frontPresetBarVisible;
    this.frontPresetBar = bar;
    this.root.appendChild(bar.element);
    this.syncPresetSelectSelection();
  }

  private setFrontPresetBarVisible(visible: boolean) {
    this.frontPresetBarVisible = visible;
    saveFrontPresetBarVisible(visible);
    if (this.frontPresetBar) {
      this.frontPresetBar.visible = visible;
    }
    if (this.presetPanel) {
      this.presetPanel.frontMenuVisible = visible;
    }
  }

  private stepPreset(step: PresetStep) {
    const value = stepPresetValue(
      presetBrowseOrder(this.userPresets),
      this.activePresetValue,
      this.lastAppliedPresetValue,
      step,
    );
    if (value) {
      this.applySelectedPreset(value);
    }
  }

  private presetSelectControl(presetPanel: PresetPanel): ControlDefinition {
    return {
      id: 'preset.select',
      card: 'preset',
      kind: 'setting',
      panelLabel: 'Preset',
      create: (label) => {
        // The Preset card keeps its own select; it syncs through PresetPanel.
        if (label === null) {
          return { element: presetPanel.selectRow, sync: () => {} };
        }

        const control = createTextSelect<string>(label, [], '');
        let optionsVersion = -1;
        const sync = () => {
          if (optionsVersion !== presetPanel.optionsVersion) {
            fillPresetOptions(control.input, this.userPresets, this.shownBenchPresets());
            optionsVersion = presetPanel.optionsVersion;
          }
          syncPresetSelectValue(control.input, this.activePresetValue);
        };
        control.input.addEventListener('change', () => {
          this.applySelectedPreset(control.input.value);
        });
        sync();
        return { element: control.wrap, sync };
      },
    };
  }

  private renderPresetOptions(selectedValue: string) {
    if (!this.presetPanel) {
      return;
    }

    this.activePresetValue = selectedValue;
    if (selectedValue === 'custom') {
      this.activePresetSnapshot = null;
    }
    this.presetPanel.renderPresetOptions(selectedValue, this.userPresets);
    this.syncPresetSelectSelection();
  }

  private applySelectedPreset(value: string) {
    if (value === 'custom') {
      this.markPresetCustom('Custom tuning');
      return;
    }

    const preset = presetSettingsForValue(value, this.userPresets);
    if (!preset) {
      this.markPresetCustom('Empty slot');
      return;
    }

    this.designViewport = designViewportForPresetValue(value, this.userPresets);
    this.applyViewScale();
    const bench = benchPresetForValue(value);
    this.applyPreset(
      preset,
      value,
      presetStartForValue(value, this.userPresets),
      presetSwitchRebuilds(this.presetSwitch, Boolean(bench)),
    );
    if (bench) {
      // A fresh scene, so every run starts from the same kind of layout. A
      // bench with its own formation (H's spiral) lays it out again.
      this.resetScene(Boolean(bench.start));
      this.benchStartedAt = performance.now();
      this.setPresetStatus('Bench started');
    }
  }

  private applyPreset(
    preset: PresetSettings,
    selectedValue: string,
    start: PresetStart | null = null,
    // Build the scene anew (spec `Proposed: a preset switch starts the work
    // from its initial state`); otherwise only the start is applied.
    fresh = false,
  ) {
    const { pinnedGroup, myPanelItems, snapshots, snapPinned, ...settings } = preset;
    this.snapshots = snapshots ? [...snapshots] : emptySnapshotSlots();
    this.snapPinned = snapPinned === true;
    this.snapshotMode = 'off';
    this.snapshotBase = null;
    this.snapCopy?.close();
    this.updateSettings(settings, true, false, fresh);
    // A preset opened is a fresh draw of the dots' stones (recipe skins)
    // and of their sizes (`Size spread`).
    this.renderer?.drawParticleSkinAnew();
    this.physics?.drawSizesAnew();
    this.showPresetMyPanel(myPanelItems);
    if (Object.prototype.hasOwnProperty.call(preset, 'pinnedGroup')) {
      this.setPinnedGroup(pinnedGroup ?? null, false);
    }
    this.syncUiFromSettings();
    this.activePresetValue = selectedValue;
    this.lastAppliedPresetValue = selectedValue;
    this.activePresetSnapshot = this.currentPresetSettings();
    this.syncPresetSelectSelection();
    this.setPresetStart(start ?? DEFAULT_PRESET_START);
    if (fresh) {
      this.afterFreshBuild(true);
    } else {
      this.applyPresetStart();
    }
    this.applyPinnedSettingsPlacement();
    this.setPresetStatus('Applied');
  }

  private setPresetStart(start: PresetStart) {
    this.presetStart = { ...start };
    this.startControls?.set(this.presetStart);
  }

  // Puts the scene in the current start state. Settings stay as they are.
  private applyPresetStart() {
    const physics = this.requirePhysics();
    const nameTargets = this.presetStart.formation === 'name' && physics.particleCount > 0
      ? this.presetNameTargets(physics.particleCount)
      : null;
    physics.applyStart(this.presetStart, nameTargets);
  }

  private saveCurrentPreset() {
    const index = this.presetPanel?.selectedUserPresetSlot() ?? null;
    if (index === null) {
      this.setPresetStatus('Choose save slot');
      return;
    }

    // The saved preset owns the shown rows from here on; later changes reach
    // only this copy, not the browser's own list.
    this.presetMyPanel = { items: [...this.shownMyPanel.items] };
    this.userPresets = saveUserPreset(
      this.userPresets,
      index,
      this.presetPanel?.saveName ?? '',
      this.currentPresetSettings(),
      this.presetPanel?.formationLabel ?? '',
      this.worldViewport(),
      this.presetStart,
    );
    this.designViewport = this.userPresets[index]?.designViewport ?? this.designViewport;
    this.syncViewScaleButton();
    const selectedValue = `user:${index}`;
    this.activePresetSnapshot = this.currentPresetSettings();
    this.renderPresetOptions(selectedValue);
    this.renderSaveDestinationOptions('');
    this.setPresetStatus(`Saved User ${index + 1}`);
  }

  private deleteSelectedUserPreset() {
    const index = this.presetPanel?.selectedUserPresetSlot() ?? null;
    if (index === null || !this.userPresets[index]) {
      this.setPresetStatus('Choose saved slot');
      return;
    }
    // Delete sits beside Save, so it asks first.
    const name = this.userPresets[index].name;
    if (!window.confirm(`Delete User ${index + 1} "${name}"? This cannot be undone.`)) {
      this.setPresetStatus('Delete cancelled');
      return;
    }

    const selectedValue = `user:${index}`;
    this.userPresets = deleteUserPreset(this.userPresets, index);
    if (this.activePresetValue === selectedValue) {
      this.activePresetValue = 'custom';
      this.activePresetSnapshot = null;
    }
    this.renderPresetOptions(this.activePresetValue);
    this.renderSaveDestinationOptions('');
    this.setPresetStatus(`Deleted User ${index + 1}`);
  }

  private renderSaveDestinationOptions(selectedValue: string) {
    this.presetPanel?.renderSaveDestinationOptions(
      selectedValue,
      this.userPresets,
      presetFormationLabel(this.activePresetValue, this.userPresets),
    );
  }

  private exportCurrentPreset() {
    const exportFile = createCurrentPresetExport(
      presetExportName(this.activePresetValue, this.userPresets),
      this.settings,
      this.activePinnedGroupId,
      presetFormationLabel(this.activePresetValue, this.userPresets),
      this.worldViewport(),
      this.shownMyPanel.items,
      this.presetStart,
      this.snapshots,
      this.snapPinned,
    );
    this.downloadPresetJson(exportFile, presetExportFilename('dotping-current-preset', new Date()));
    this.setPresetStatus('Exported current');
  }

  private exportUserPresets() {
    const savedCount = this.userPresets.filter(Boolean).length;
    if (savedCount <= 0) {
      this.setPresetStatus('No user presets');
      return;
    }

    const exportFile = createUserPresetExport(this.userPresets);
    this.downloadPresetJson(exportFile, presetExportFilename('dotping-user-presets', new Date()));
    this.setPresetStatus(`Exported ${savedCount}`);
  }

  private importInProgress = false;

  private async importPresetFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.importInProgress) {
      return;
    }

    this.importInProgress = true;
    try {
      const { presets: incoming, working } = parsePresetImportFile(await file.text());
      if (incoming.length <= 0 && !working) {
        this.setPresetStatus('No presets found');
        return;
      }

      const plan = planPresetImport(this.userPresets, incoming, working);
      if (!importNeedsPanel(plan, this.userPresets, incoming)) {
        this.setPresetStatus(`Nothing new (${plan.counts.saved} already saved)`);
        return;
      }

      const result = await openImportReview(this.root, file.name, this.userPresets, plan, incoming);
      if (!result) {
        this.setPresetStatus('Import cancelled');
        return;
      }

      this.userPresets = storeUserPresets(result.presets);
      this.renderPresetOptions('custom');
      this.renderSaveDestinationOptions('');
      this.setPresetStatus(result.status);
    } catch {
      this.setPresetStatus('Import failed');
    } finally {
      this.importInProgress = false;
    }
  }

  private downloadPresetJson(exportFile: unknown, filename: string) {
    const blob = new Blob([`${JSON.stringify(exportFile, null, 2)}\n`], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  private markPresetCustom(status = 'Custom') {
    const outcome = presetEditOutcome(
      this.currentPresetSettings(),
      this.activePresetSnapshot,
      this.activePresetValue,
    );
    if (outcome !== 'custom') {
      this.syncPresetSelectSelection();
      this.setPresetStatus(outcome === 'applied' ? 'Applied' : 'Modified');
      return;
    }

    this.activePresetValue = 'custom';
    this.activePresetSnapshot = null;
    this.syncPresetSelectSelection();
    this.setPresetStatus(status);
  }

  private syncPresetSelectSelection() {
    if (!this.presetPanel) {
      return;
    }

    this.activePresetValue = this.presetPanel.syncPresetSelectSelection(
      this.activePresetValue,
    );
    this.scheduleWorkingStateSave();
    this.controls.syncId('preset.select');
    this.frontPresetBar?.sync(
      this.activePresetValue,
      this.userPresets,
      this.presetPanel.optionsVersion,
    );
  }

  private setPresetStatus(status: string) {
    this.presetPanel?.setStatus(status);
  }

  private tiltDebug(): TiltDebug {
    return {
      mode: this.settings.tiltMode,
      strength: this.settings.tiltStrength,
      deadZone: this.settings.tiltDeadZone,
      sensor: this.deviceTilt.state,
      gravity: this.deviceTilt.gravity(),
      raw: this.deviceTilt.raw,
      screenAngle: this.deviceTilt.screenAngle,
      axisSign: this.deviceTilt.axisSign,
    };
  }

  private updateSoundUnlockButton(now: number) {
    if (!this.soundUnlockButton) {
      return;
    }
    const visible = shouldShowSoundUnlock({
      soundEnabled: this.settings.soundEnabled,
      contextState: this.audio.contextState,
      lastCanvasAttemptAt: this.lastCanvasUnlockAttemptAt,
      now,
    });
    if (this.soundUnlockButton.hidden === visible) {
      this.soundUnlockButton.hidden = !visible;
    }
  }

  private updateDebug(deltaSeconds: number, impactCount: number) {
    if (!this.debugEl) {
      return;
    }

    this.debugEl.hidden = !this.settings.debug;
    if (this.debugCopyButton) {
      this.debugCopyButton.hidden = !this.settings.debug;
    }
    if (!this.settings.debug) {
      return;
    }

    if (this.debugProfile === 'perf') {
      // Rewrites only when a window closes, so overlay updates stay out of the numbers.
      if (this.shownPerfSummaryVersion === this.frameProfiler.summaryVersion && this.lastDebugText) {
        return;
      }
      this.shownPerfSummaryVersion = this.frameProfiler.summaryVersion;
      this.recordPerfHistory();
      this.lastDebugText = this.withBuildLine(this.createPerfDebugLines()).join('\n');
      this.debugEl.textContent = this.lastDebugText;
      return;
    }

    const debugLines = this.debugProfile === 'audio'
      ? createAudioDebugLines(this.audio.getDiagnostics(), this.debugProfile, deltaSeconds, this.physics?.overlapEngine, this.physics?.overlapBallContact)
      : this.createPhysicsDebugLines(deltaSeconds, impactCount);
    this.lastDebugText = this.withBuildLine(debugLines).join('\n');
    this.debugEl.textContent = this.lastDebugText;
  }

  // Right under the header in every profile: which code, Rapier build,
  // secure context and URL switches are on screen (a stale dev server once
  // served a removed Rapier, and plain http slows the iPad). Then the Ball's
  // skin (`?skin=`, `?spinblur=`) and the dots' (`?pskin=`, `?pskincolor=`)
  // while one is on, since they change what is seen, the dots' `Weave`,
  // `Turn time` and `Keel` while they act, the old preset switch
  // (`?presetswitch=keep`) while used, and the spin sound while it is on,
  // since it changes what is heard.
  private withBuildLine(lines: string[]) {
    const version = (this.rapier as { version?: () => string }).version?.() ?? '';
    const skin = this.renderer?.ballSkinLabel;
    const particleSkin = this.renderer?.particleSkinLabel;
    const fishSkin = this.renderer?.fishSkinLabel;
    const ballFish = this.renderer?.ballFishLabel;
    return [
      lines[0],
      ...buildInfoLines(currentBuildInfo(), version, window.location.search, window.isSecureContext),
      ...(skin ? [`ball_skin=${skin}`] : []),
      ...(particleSkin ? [`particle_skin=${particleSkin}`] : []),
      ...(fishSkin ? [`fish_skin=${fishSkin}`] : []),
      ...(ballFish ? [`ball_fish=${ballFish}`] : []),
      ...ballCrawlerDebugLines(this.settings, this.renderer?.ballCrawlerCanvas ?? null),
      ...dotMotionDebugLines(this.settings),
      ...presetSwitchDebugLines(this.presetSwitch),
      ...spinSoundDebugLines(
        spinSoundTuning(this.settings),
        this.physics?.overlayBallSpin ?? 0,
        this.audio.spinLevel,
        this.audio.spinPan,
        this.audio.retrigger,
        this.audio.pluckMode,
      ),
      ...lines.slice(1),
    ];
  }

  private activeProfiler() {
    return this.settings.debug && this.debugProfile === 'perf' ? this.frameProfiler : null;
  }

  // Particle diagnostics add a full pass per step, so perf runs keep them off.
  private physicsDiagnosticsWanted() {
    return this.settings.debug && this.debugProfile !== 'perf';
  }

  private shownBenchPresets() {
    return this.debugProfile === 'perf' ? BENCH_PRESETS : [];
  }

  private createPerfDebugLines() {
    const physics = this.requirePhysics();
    const renderer = this.requireRenderer();
    const bench = benchPresetForValue(this.activePresetValue);
    const factoryBench = this.factoryBench?.value === this.activePresetValue ? this.factoryBench : null;
    return createPerfDebugLines({
      summary: this.frameProfiler.summary,
      bench: factoryBench
        ? {
            id: factoryBench.label,
            modified: !presetSettingsEqual(
              this.currentPresetSettings(),
              presetSettingsForValue(factoryBench.value, this.userPresets)!,
            ),
            elapsedSeconds: (performance.now() - this.benchStartedAt) / 1000,
          }
        : bench
        ? {
            id: bench.id,
            // The whole preset, Snap slots and My Panel included, as the
            // preset row compares it; a bench with Snaps is not modified on
            // its own.
            modified: !presetSettingsEqual(this.currentPresetSettings(), bench.settings),
            elapsedSeconds: (performance.now() - this.benchStartedAt) / 1000,
          }
        : null,
      collisionMode: this.settings.collisionMode,
      gravityMode: this.settings.gravityMode,
      gravityContact: gravityShape(this.settings),
      gravityCore: gravityCoreRadius(this.settings.controlBallRadius, this.settings.gravityCoreRadius),
      gravityReaction: this.settings.gravityReaction,
      tilt: this.tiltDebug(),
      spin: this.spinDebug(),
      particleCount: physics.particleCount,
      particleRadius: this.settings.particleRadius,
      ...this.sizeSpreadDebug(physics),
      particleRimWidth: this.settings.particleRimWidth,
      particleBrightnessResponse: this.settings.particleBrightnessResponse,
      overlapEngine: physics.overlapEngine,
      overlapBallContact: physics.overlapBallContact,
      physicalEntry: physics.physicalEntry,
      restingDots: physics.restingParticleCount,
      physicalEntryMode: this.settings.physicalEntryMode,
      physicalTargetFps: this.settings.physicalTargetFps,
      stepPolicy: this.stepClock.policy,
      simSpeed: this.stepClock.simSpeed,
      stepCostMs: this.stepClock.averageStepCostMs,
      colliderCount: physics.colliderCount,
      rapierLengthUnit: this.settings.rapierLengthUnit,
      rendererName: renderer.rendererName,
      antialias: renderer.antialias,
      rayFill: renderer.rayFillState,
      afterglow: renderer.afterglowState,
      devicePixelRatio: window.devicePixelRatio || 1,
      resolution: renderer.resolution,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      audioOutput: this.audioOutput,
      view: this.view,
    });
  }

  // The way the fingers spin the Ball now (`Spin by hand`), the motor and
  // the spin, for the overlay.
  private spinDebug() {
    const mode = this.physics?.handSpinMode;
    return {
      input: mode?.input ?? 'off',
      turnBy: mode?.turnBy ?? 'grip',
      motor: this.settings.ballSpinMotor,
      drive: this.settings.ballSpinDrive,
      torque: this.settings.ballSpinTorque,
      ballSpin: this.physics?.overlayBallSpin ?? 0,
      wallPress: {
        setting: this.settings.wallPress,
        press: this.physics?.wallPress ?? 0,
        grip: this.settings.wallFriction * this.settings.controlBallFriction,
      },
    };
  }

  // `Size spread` for the overlay: nothing while every dot is `Size`.
  private sizeSpreadDebug(physics: DotpingPhysicsWorld) {
    if (!(this.settings.particleSizeSpread > 0)) {
      return {};
    }
    return {
      particleSizeSpread: this.settings.particleSizeSpread,
      particleRadiusRange: physics.particleRadiusRange,
      particleSizeSeed: physics.sizeSeedValue,
    };
  }

  private createPhysicsDebugLines(deltaSeconds: number, impactCount: number) {
    const physics = this.requirePhysics();
    return createPhysicsDebugTextLines({
      profile: this.debugProfile,
      deltaSeconds,
      collisionMode: this.settings.collisionMode,
      gravityMode: this.settings.gravityMode,
      gravityContact: gravityShape(this.settings),
      gravityCore: gravityCoreRadius(this.settings.controlBallRadius, this.settings.gravityCoreRadius),
      gravityReaction: this.settings.gravityReaction,
      tilt: this.tiltDebug(),
      spin: this.spinDebug(),
      particleCount: physics.particleCount,
      particleRadius: this.settings.particleRadius,
      ...this.sizeSpreadDebug(physics),
      particleDiagnostics: physics.getParticleDiagnostics(),
      fixedStepsLastFrame: this.fixedStepsLastFrame,
      averageStepMs: this.averageStepMs,
      lastStepMetrics: this.lastStepMetrics,
      impactCount,
      activeVoiceCount: this.audio.activeVoiceCount,
      audioOutput: this.audioOutput,
      view: this.view,
    });
  }

  private recordPerfHistory() {
    const summary = this.frameProfiler.summary;
    if (!summary || !this.physics || !this.renderer) {
      return;
    }
    this.perfHistory.push(perfHistoryLine(
      performance.now() / 1000,
      summary,
      this.physics.particleCount,
      this.renderer.rayFillState,
    ));
    if (this.perfHistory.length > PERF_HISTORY_LIMIT) {
      this.perfHistory.splice(0, this.perfHistory.length - PERF_HISTORY_LIMIT);
    }
  }

  // The perf profile adds the history of every closed window, oldest first.
  private debugCopyText() {
    const text = this.lastDebugText || DEBUG_COPY_FALLBACK_TEXT;
    if (this.debugProfile !== 'perf' || this.perfHistory.length === 0) {
      return text;
    }
    const heading = `perf_history (one line per ${DEFAULT_PERF_WINDOW_MS / 1000} s window, t = seconds since the page opened)`;
    return [text, heading, ...this.perfHistory].join('\n');
  }

  private async copyDebug(sourceButton: HTMLButtonElement) {
    if (await copyDebugText(this.debugCopyText())) {
      this.setPresetStatus('Copied debug');
      this.debugCopyFeedback.show(sourceButton);
    } else {
      this.setPresetStatus('Copy failed');
    }
  }

  private recordStepMetrics(metrics: StepMetrics) {
    this.lastStepMetrics = metrics;
    this.averageStepMs =
      this.averageStepMs <= 0
        ? metrics.durationMs
        : this.averageStepMs * (1 - DEBUG_AVERAGE_ALPHA) + metrics.durationMs * DEBUG_AVERAGE_ALPHA;
  }

  private requireRenderer() {
    if (!this.renderer) {
      throw new Error('Renderer is not initialized');
    }
    return this.renderer;
  }

  private requirePhysics() {
    if (!this.physics) {
      throw new Error('Physics is not initialized');
    }
    return this.physics;
  }
}
