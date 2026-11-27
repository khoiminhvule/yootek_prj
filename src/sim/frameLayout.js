/**
 * 16-float Float32Array layout streamed at 60 Hz from simWorker.js
 * and mirrored in LiveMqttRun for the 3D scene & 4-channel oscilloscope.
 */

export const FRAME_STRIDE = 16;

export const F = Object.freeze({
  T: 0,
  PM25: 1,
  CO2: 2,
  TEMP_C: 3,
  HUM_PCT: 4,
  AQI: 5,
  DI_MASK: 6,
  DO_MASK: 7,
  AI1_V: 8,
  AI2_V: 9,
  AI3_V: 10,
  FAN_SPEED: 11,
  LED_ON: 12,
  BUZZER_ON: 13,
  FAN_POWER_W: 14,
  OBJECTIVES_MASK: 15
});
