import { randomBytes } from "node:crypto";
import { formatPortLabel } from "../services/ports.js";

export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function buildUsedPortsMap(ports = []) {
  const map = {};
  for (const p of ports) {
    const label = formatPortLabel(p);
    const deviceName = p.device?.name ?? null;
    map[label] = {
      deviceId: p.deviceId,
      deviceName,
      label: deviceName,
      attrKey: p.attrKey
    };
  }
  return map;
}

export function defaultAttributesForType(deviceType, lcdGreeting = "Tram Quan Trac") {
  switch (deviceType) {
    case "DUST_PM25":
      return { value: 38.5, volts: 0.25, unit: "µg/m³", aqiLevel: "Tốt" };
    case "CO2_SENSOR":
      return { value: 520, volts: 0.09, unit: "ppm" };
    case "TEMP_HUMIDITY":
      return { temp: 27.8, humidity: 64.0, volts: 1.83, unitTemp: "°C", unitHum: "%RH" };
    case "LCD_1602":
    case "SCREEN":
      return { status: true, line1: lcdGreeting.slice(0, 16), line2: "PM:38.5 CO2:520 " };
    case "LIGHT":
      return { status: false, brightness: 0 };
    case "FAN":
      return { status: false };
    default:
      return { status: false };
  }
}

export function generateMacAddress(prefix = "STEM") {
  return `${prefix}-${randomBytes(3).toString("hex").toUpperCase()}`;
}
