import type { DotpingSettings } from './settings';

// `Tilt` (Mode card, 2026-12-11): the table under the Ball and the dots is
// tilted. The part of the earth's gravity along the table pulls every body
// downhill with the same acceleration, whatever its mass, so `Weight` does
// not enter (spec `Proposed: Tilt, the table tilted`).
//
// `Tilt strength` is in its own `G`: `1.00G` is the table stood upright,
// the earth's full pull along it; `0.10G` is a table tilted about 6°; above
// 1 is a pull no real table gives. It is not the Ball's `Gravity strength`
// `G`; the two are different forces.

// The pull of `1.00G`, px/s². A named knob, to be tuned only after the
// form passes the user's hands-on check. At 3300 a dot falls a phone's
// height (800 px) from rest in about 0.7 s; at `0.10G` in about 2.2 s.
export const TILT_ONE_G = 3300;

// `Device` (stage 2, 2026-12-13): the device is the table. The pull is the
// part of the earth's gravity along the screen, `share` (0 flat, 1 upright,
// the sine of the device's tilt), less the `Dead zone`, times `Tilt
// strength`: `1.00G` is the real tilt (spec `Stage 2 proposal: Device`).

// A vector in the accelerometer's axes (x right, y toward the top of the
// device, z out of the screen), m/s² or any unit.
export type SensorVector = { x: number; y: number; z: number };

// The sensor's gravity, low-passed, in screen axes (y down), with the part
// across the screen kept in `z` so the share can be taken.
export type DeviceGravity = { x: number; y: number; z: number };

// The low-pass filter's time constant, seconds: the gravity is taken out of
// the accelerometer's reading (gravity plus the hand's movements) by
// smoothing it. A named knob: longer removes more of the hand and answers a
// tilt later; tuned on the device.
export const TILT_GRAVITY_FILTER_SECONDS = 0.25;

// The sign of `accelerationIncludingGravity`: +1 where the platform follows
// the W3C spec (a device lying face up reads z = +9.8, the reaction to
// gravity; Android Chrome); -1 where it reports gravity itself (iOS and
// iPadOS Safari, seen on the iPad on 2026-12-13: upright portrait read
// y = -9.8). The app picks it by platform (`deviceTilt.ts`).
export type DeviceAxisSign = 1 | -1;
export const W3C_AXIS_SIGN: DeviceAxisSign = 1;
export const IOS_AXIS_SIGN: DeviceAxisSign = -1;

// One step of the low-pass filter: `alpha = 1 - exp(-dt / seconds)`, so the
// response does not depend on the sensor's rate. No previous value: the
// reading itself.
export function lowPassGravity(
  previous: SensorVector | null,
  reading: SensorVector,
  dt: number,
  seconds = TILT_GRAVITY_FILTER_SECONDS,
): SensorVector {
  if (!previous || !(seconds > 0)) {
    return { ...reading };
  }
  const alpha = 1 - Math.exp(-Math.max(0, dt) / seconds);
  return {
    x: previous.x + (reading.x - previous.x) * alpha,
    y: previous.y + (reading.y - previous.y) * alpha,
    z: previous.z + (reading.z - previous.z) * alpha,
  };
}

// The sensor's reading turned into the pull of gravity in screen axes (x
// right, y down). Gravity is minus the reading (`sign`, by platform); the
// device's y points up, the screen's down; then the screen's own turn,
// `screen.orientation.angle` (0, 90, 180, 270, counterclockwise).
export function screenGravity(
  reading: SensorVector,
  orientationAngle = 0,
  sign: DeviceAxisSign = W3C_AXIS_SIGN,
): DeviceGravity {
  const px = -sign * reading.x;
  const py = sign * reading.y;
  const angle = (orientationAngle * Math.PI) / 180;
  const cos = Math.round(Math.cos(angle) * 1e12) / 1e12;
  const sin = Math.round(Math.sin(angle) * 1e12) / 1e12;
  return {
    x: px * cos + py * sin,
    y: -px * sin + py * cos,
    z: -sign * reading.z,
  };
}

// The share of gravity along the screen (0 flat, 1 upright) and its
// direction, screen degrees (0 right, 90 down); null without a reading.
export function tiltShare(gravity: DeviceGravity | null) {
  if (!gravity) {
    return null;
  }
  const along = Math.hypot(gravity.x, gravity.y);
  const total = Math.hypot(along, gravity.z);
  if (!(total > 0) || !Number.isFinite(total)) {
    return null;
  }
  const direction = (Math.atan2(gravity.y, gravity.x) * 180) / Math.PI;
  return { share: Math.min(1, along / total), direction: (direction + 360) % 360 };
}

// The `Dead zone`, on the size of the share: below the zone's sine nothing;
// above it the share grows from 0, so the pull has no jump at the edge, and
// upright is still 1.
export function deadZoneShare(share: number, deadZoneDegrees: number) {
  const edge = Math.sin((Math.max(0, deadZoneDegrees) * Math.PI) / 180);
  if (!(share > edge)) {
    return 0;
  }
  return Math.min(1, (share - edge) / (1 - edge));
}

// The pull, px/s², in screen axes (y grows downward); null while off.
// `fixed` pulls toward the bottom of the screen; `device` along the
// device's own tilt, and null until there is a reading (it runs as `Off`).
export function tiltAcceleration(
  settings: Pick<DotpingSettings, 'tiltMode' | 'tiltStrength'> & Partial<Pick<DotpingSettings, 'tiltDeadZone'>>,
  deviceGravity: DeviceGravity | null = null,
): { x: number; y: number } | null {
  if (!(settings.tiltStrength > 0)) {
    return null;
  }
  if (settings.tiltMode === 'fixed') {
    return { x: 0, y: TILT_ONE_G * settings.tiltStrength };
  }
  if (settings.tiltMode !== 'device') {
    return null;
  }
  const tilt = tiltShare(deviceGravity);
  if (!tilt) {
    return null;
  }
  const share = deadZoneShare(tilt.share, settings.tiltDeadZone ?? 0);
  if (share === 0) {
    return null;
  }
  const along = Math.hypot(deviceGravity!.x, deviceGravity!.y);
  const size = (share * TILT_ONE_G * settings.tiltStrength) / along;
  return { x: deviceGravity!.x * size, y: deviceGravity!.y * size };
}

// The angle of a real table that gives this pull, for the strength's
// tooltip and the overlay; above `1.00G` no table does (null).
export function tiltAngleDegrees(strength: number) {
  if (!(strength >= 0) || strength > 1) {
    return null;
  }
  return (Math.asin(strength) * 180) / Math.PI;
}
