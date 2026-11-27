/**
 * Calibration utilities converting 0.0–3.3 V ADC voltages reported by ESP32 AI channels
 * into Scenario #11 (Trạm quan trắc môi trường) engineering units, plus AQI scoring.
 */

export const ADC_MAX_VOLTS = 3.3;

export function clamp(val, min, max) {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

/**
 * Converts AI1 voltage (0.0–3.3 V) to PM2.5 (µg/m³, 0.0–500.0).
 */
export function voltsToPm25(volts) {
  const v = clamp(volts, 0, ADC_MAX_VOLTS);
  return Math.round((v / ADC_MAX_VOLTS) * 500 * 10) / 10;
}

/**
 * Inverse conversion for Virtual ESP32 stimulus injection (PM2.5 -> Volts).
 */
export function pm25ToVolts(pm25) {
  const p = clamp(pm25, 0, 500);
  return Math.round((p / 500) * ADC_MAX_VOLTS * 1000) / 1000;
}

/**
 * Converts AI2 voltage (0.0–3.3 V) to CO₂ (ppm, 400–5000).
 */
export function voltsToCo2(volts) {
  const v = clamp(volts, 0, ADC_MAX_VOLTS);
  return Math.round(400 + (v / ADC_MAX_VOLTS) * 4600);
}

/**
 * Inverse conversion for Virtual ESP32 stimulus injection (CO₂ ppm -> Volts).
 */
export function co2ToVolts(co2) {
  const c = clamp(co2, 400, 5000);
  return Math.round(((c - 400) / 4600) * ADC_MAX_VOLTS * 1000) / 1000;
}

/**
 * Converts AI3 voltage (0.0–3.3 V) to temperature (°C, 0.0–50.0).
 */
export function voltsToTempC(volts) {
  const v = clamp(volts, 0, ADC_MAX_VOLTS);
  return Math.round((v / ADC_MAX_VOLTS) * 50 * 10) / 10;
}

/**
 * Inverse conversion for Virtual ESP32 stimulus injection (°C -> Volts).
 */
export function tempCToVolts(tempC) {
  const t = clamp(tempC, 0, 50);
  return Math.round((t / 50) * ADC_MAX_VOLTS * 1000) / 1000;
}

/**
 * Computes composite AQI score and Vietnamese health level from PM2.5 and CO₂.
 */
export function computeAqi(pm25 = 0, co2 = 400) {
  const pmAqi = Math.round(clamp(pm25, 0, 500));
  const c = Math.max(400, co2);
  const co2Aqi =
    c <= 1000
      ? Math.round(((c - 400) / 600) * 100)
      : Math.round(100 + ((c - 1000) / 500) * 50);

  const score = Math.max(pmAqi, co2Aqi);
  let label = "Tốt";
  if (score > 150) {
    label = "Nguy hại";
  } else if (score > 100) {
    label = "Kém";
  } else if (score > 50) {
    label = "Trung bình";
  }

  return { score, label, pmAqi, co2Aqi };
}

/**
 * Produces updated Device.attributes JSON for Scenario #11 sensors from raw telemetry.
 */
export function calibrateDeviceAttributes(
  deviceType,
  { volts = 0, onewire = null, currentAttrs = {}, co2Context = 400 } = {}
) {
  switch (deviceType) {
    case "DUST_PM25": {
      const v = Math.round(clamp(volts, 0, ADC_MAX_VOLTS) * 100) / 100;
      const value = voltsToPm25(v);
      const aqi = computeAqi(value, co2Context);
      return {
        ...currentAttrs,
        value,
        volts: v,
        unit: "µg/m³",
        aqiLevel: aqi.label
      };
    }
    case "CO2_SENSOR": {
      const v = Math.round(clamp(volts, 0, ADC_MAX_VOLTS) * 100) / 100;
      const value = voltsToCo2(v);
      return {
        ...currentAttrs,
        value,
        volts: v,
        unit: "ppm"
      };
    }
    case "TEMP_HUMIDITY": {
      const v = Math.round(clamp(volts, 0, ADC_MAX_VOLTS) * 100) / 100;
      const temp = onewire?.tempC != null ? Math.round(onewire.tempC * 10) / 10 : voltsToTempC(v);
      const humidity =
        onewire?.humPct != null
          ? Math.round(clamp(onewire.humPct, 20, 100) * 10) / 10
          : currentAttrs.humidity ?? 60.0;
      return {
        ...currentAttrs,
        temp,
        humidity,
        volts: v,
        unitTemp: "°C",
        unitHum: "%RH"
      };
    }
    default:
      return { ...currentAttrs };
  }
}
