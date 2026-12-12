import {
  IOS_AXIS_SIGN,
  W3C_AXIS_SIGN,
  lowPassGravity,
  screenGravity,
  type DeviceGravity,
  type SensorVector,
} from '../sim/tilt';

// `Tilt` `Device` (stage 2, 2026-12-13): reads the accelerometer
// (`DeviceMotionEvent.accelerationIncludingGravity`), keeps the gravity by a
// low-pass filter and turns it into screen axes (`sim/tilt.ts`). No
// gyroscope, no `DeviceOrientation`.
//
// iOS asks for permission once, from a user gesture, over https
// (`DeviceMotionEvent.requestPermission`). Elsewhere events just come, or
// never come (a PC): after `NO_SENSOR_MS` without a reading the state is
// `none`, and `Device` runs as `Off`.

// `tap`: iOS, waiting for a tap to ask for permission; `asking`: the
// question is on screen.
export type DeviceTiltState = 'off' | 'tap' | 'asking' | 'waiting' | 'live' | 'denied' | 'none';

const NO_SENSOR_MS = 1000;
// A gap longer than this restarts the filter from the reading.
const MAX_FILTER_GAP_SECONDS = 0.5;

type MotionPermission = { requestPermission?: () => Promise<'granted' | 'denied' | string> };

export class DeviceTiltSource {
  private stateValue: DeviceTiltState = 'off';
  private filtered: SensorVector | null = null;
  private lastRaw: SensorVector | null = null;
  private lastAt = 0;
  private listening = false;
  private noSensorTimer = 0;
  // Permission asked and refused or failed: asked again only by a gesture.
  private permissionGranted = false;

  get state() {
    return this.stateValue;
  }

  // The latest raw reading, for the overlay (`sensor_g`).
  get raw() {
    return this.lastRaw;
  }

  // The screen's turn and the sign used for the axes, for the overlay.
  get screenAngle() {
    return screenAngle();
  }

  get axisSign() {
    return axisSign();
  }

  // The filtered gravity in screen axes while live, else null.
  gravity(): DeviceGravity | null {
    if (this.stateValue !== 'live' || !this.filtered) {
      return null;
    }
    return screenGravity(this.filtered, screenAngle(), axisSign());
  }

  // Called each frame while `Device` is chosen (`fromGesture` false), and
  // at each tap while it is not live: a tap is a user gesture, which iOS
  // needs to ask for permission.
  start(fromGesture: boolean) {
    if (this.stateValue === 'live' || this.stateValue === 'asking' || this.stateValue === 'waiting') {
      return;
    }
    // Without a gesture, only the first start; `none` and `denied` wait
    // for a tap to try again.
    if (!fromGesture && this.stateValue !== 'off') {
      return;
    }
    if (typeof window === 'undefined' || typeof DeviceMotionEvent === 'undefined') {
      this.stateValue = 'none';
      return;
    }
    const ask = (DeviceMotionEvent as unknown as MotionPermission).requestPermission;
    if (typeof ask === 'function' && !this.permissionGranted) {
      if (!fromGesture) {
        if (this.stateValue === 'off') {
          this.stateValue = 'tap';
        }
        return;
      }
      this.stateValue = 'asking';
      let answer: Promise<string>;
      try {
        answer = ask.call(DeviceMotionEvent);
      } catch {
        this.stateValue = 'denied';
        return;
      }
      answer.then(
        (result) => {
          if (this.stateValue !== 'asking') {
            return;
          }
          if (result === 'granted') {
            this.permissionGranted = true;
            this.listen();
          } else {
            this.stateValue = 'denied';
          }
        },
        // Not from a gesture, or not over https: asked again at the next tap.
        () => {
          if (this.stateValue === 'asking') {
            this.stateValue = 'denied';
          }
        },
      );
      return;
    }
    this.listen();
  }

  stop() {
    if (this.listening) {
      window.removeEventListener('devicemotion', this.onMotion);
      this.listening = false;
    }
    window.clearTimeout(this.noSensorTimer);
    this.stateValue = 'off';
    this.filtered = null;
    this.lastRaw = null;
  }

  private listen() {
    this.stateValue = 'waiting';
    this.filtered = null;
    if (!this.listening) {
      window.addEventListener('devicemotion', this.onMotion);
      this.listening = true;
    }
    window.clearTimeout(this.noSensorTimer);
    this.noSensorTimer = window.setTimeout(() => {
      if (this.stateValue === 'waiting') {
        this.stateValue = 'none';
      }
    }, NO_SENSOR_MS);
  }

  private readonly onMotion = (event: DeviceMotionEvent) => {
    const reading = event.accelerationIncludingGravity;
    if (!reading || reading.x === null || reading.y === null || reading.z === null) {
      return;
    }
    const raw = { x: reading.x, y: reading.y, z: reading.z };
    if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y) || !Number.isFinite(raw.z)) {
      return;
    }
    const now = performance.now();
    const dt = (now - this.lastAt) / 1000;
    this.lastAt = now;
    this.lastRaw = raw;
    this.filtered = dt > MAX_FILTER_GAP_SECONDS ? { ...raw } : lowPassGravity(this.filtered, raw, dt);
    if (this.stateValue === 'waiting' || this.stateValue === 'none') {
      this.stateValue = 'live';
    }
  };
}

// iOS and iPadOS (an iPad asks for a desktop page and names itself
// `Macintosh`, but has touch points).
function isAppleTouch() {
  if (typeof navigator === 'undefined') {
    return false;
  }
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

// iOS reports gravity itself, the opposite of the W3C sign (`tilt.ts`).
function axisSign() {
  return isAppleTouch() ? IOS_AXIS_SIGN : W3C_AXIS_SIGN;
}

// The screen's turn, degrees counterclockwise; 0 where not known. iPadOS
// reported `screen.orientation.angle = 90` in portrait under the rotation
// lock, unchanged when the iPad was turned (2026-12-13), so on iOS the
// older `window.orientation` is read instead.
function screenAngle() {
  const legacy = (window as unknown as { orientation?: number }).orientation;
  if (isAppleTouch()) {
    return typeof legacy === 'number' ? (legacy + 360) % 360 : 0;
  }
  const angle = typeof screen !== 'undefined' ? screen.orientation?.angle : undefined;
  if (typeof angle === 'number') {
    return angle;
  }
  return typeof legacy === 'number' ? (legacy + 360) % 360 : 0;
}
