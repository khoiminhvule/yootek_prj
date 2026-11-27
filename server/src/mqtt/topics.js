import { z } from "zod";

export const topicUpStatus = (mac) => `stem/${mac}/up/status`;
export const topicUpTelemetry = (mac) => `stem/${mac}/up/telemetry`;
export const topicUpAck = (mac) => `stem/${mac}/up/ack`;
export const topicUpConfig = (mac) => `stem/${mac}/up/config`;
export const topicUpEvent = (mac) => `stem/${mac}/up/event`;

export const topicDownCmd = (mac) => `stem/${mac}/down/cmd`;
export const topicDownPort = (mac) => `stem/${mac}/down/port`;
export const topicDownScan = (mac) => `stem/${mac}/down/scan`;
export const topicDownSim = (mac) => `stem/${mac}/down/sim`;

/**
 * Parses an MQTT topic matching stem/<mac>/<up|down>/<channel>.
 */
export function parseTopic(topicStr) {
  const parts = String(topicStr).split("/");
  if (parts.length !== 4 || parts[0] !== "stem") return null;
  const [, macAddress, direction, channel] = parts;
  if (!macAddress || (direction !== "up" && direction !== "down") || !channel) return null;
  return { macAddress, direction, channel };
}

export const StatusPayloadSchema = z.object({
  v: z.literal(1),
  online: z.boolean(),
  ts: z.number().optional(),
  fw: z.string().optional(),
  board: z.string().optional(),
  ip: z.string().optional(),
  rssi: z.number().optional(),
  uptimeS: z.number().optional()
});

export const AckPayloadSchema = z.object({
  v: z.literal(1),
  cid: z.string().min(1),
  ts: z.number().optional(),
  ok: z.boolean(),
  err: z.string().optional(),
  applied: z.record(z.any()).optional()
});

export const ConfigPayloadSchema = z.object({
  v: z.literal(1),
  cid: z.string().optional(),
  ts: z.number().optional(),
  board: z.string(),
  fw: z.string().optional(),
  capabilities: z.record(z.any()),
  ports: z.record(z.string()),
  lcd: z.record(z.any()).optional()
});

export const TelemetryPayloadSchema = z.object({
  v: z.literal(1),
  ts: z.number().optional(),
  di: z
    .object({
      mask: z.number().int(),
      bits: z.array(z.number().int())
    })
    .optional(),
  do: z
    .object({
      mask: z.number().int(),
      bits: z.array(z.number().int())
    })
    .optional(),
  ai: z.array(z.number()).optional(),
  pwm: z.array(z.number()).optional(),
  bus: z.record(z.any()).optional()
});

export const EventPayloadSchema = z.object({
  v: z.literal(1),
  ts: z.number().optional(),
  type: z.string().min(1),
  data: z.record(z.any()).optional()
});

export const PAYLOAD_SCHEMA_BY_CHANNEL = {
  status: StatusPayloadSchema,
  ack: AckPayloadSchema,
  config: ConfigPayloadSchema,
  telemetry: TelemetryPayloadSchema,
  event: EventPayloadSchema
};
