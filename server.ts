import express, { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';

// ============================================================================
// Student 2 Smart Home Backend v2.0.0 Contract + Live ESP32 Hardware Simulator
// ============================================================================

interface UserRecord {
  id: number;
  username: string;
  password_hash: string;
}

interface SessionRecord {
  token_hash: string;
  user_id: number;
  expires: number;
}

interface DeviceRecord {
  id: string;
  name: string;
  token_hash: string;
  last_seen: number | null;
  room_id: string;
  data_source: 'hardware' | 'simulation' | 'mock' | 'unknown';
}

interface ApplianceRecord {
  id: number;
  device_id: string;
  channel: number;
  name: string;
  reported: boolean | null;
  reported_at: number | null;
  last_requested: number | null;
}

interface CommandRecord {
  id: string;
  appliance_id: number;
  user_id: number;
  state: boolean;
  status: 'pending' | 'acknowledged' | 'failed' | 'expired';
  created: number;
  expires: number;
  finished: number | null;
  reason: string | null;
  request_key: string | null;
  origin: 'manual' | 'automatic';
  snapshot_id: string | null;
  decision_reason: string | null;
}

interface TelemetryRecord {
  id: number;
  device_id: string;
  sample_id: string;
  measured: number;
  received: number;
  temperature_c: number | null;
  humidity_pct: number | null;
  pressure_hpa: number | null;
  voltage_v: number | null;
  current_a: number | null;
  power_w: number | null;
  energy_kwh: number | null;
  motion: boolean | null;
  door_open: boolean | null;
  clock_status: 'reliable' | 'unreliable';
  device_measured: number | null;
  data_source: string;
  room_id: string;
}

interface EventRecord {
  id: number;
  device_id: string | null;
  kind: string;
  message: string;
  created: number;
}

interface AutomationSettingsRecord {
  device_id: string;
  mode: 'manual' | 'automatic';
  enabled_by: number | null;
  revision: number;
  max_age_seconds: number;
  min_switch_seconds: number;
  allow_unreliable_clock: boolean;
  allowed_appliance_ids: number[];
}

interface RuleConfig {
  motion_light_enabled: boolean;
  motion_target_appliance_id: number;
  motion_timeout_seconds: number;
  temp_fan_enabled: boolean;
  temp_target_appliance_id: number;
  temp_on_threshold_c: number;
  temp_off_threshold_c: number;
  temp_maintenance_enabled: boolean;
  target_temperature_c: number;
  temp_tolerance_c: number;
  compressor_min_cycle_s: number;
  fan_min_cycle_s: number;
  budget_enabled: boolean;
  budget_period: 'daily' | 'monthly';
  budget_limit_cost: number;
  tariff_per_kwh: number;
  optimization_strategy: 'eco_strict' | 'balanced' | 'comfort_first';
  schedules: Array<{
    id: string;
    name: string;
    appliance_id: number;
    action: 'ON' | 'OFF';
    time_hhmm: string;
    days: string[];
    enabled: boolean;
    timezone: string;
    last_executed: number | null;
    last_outcome: string | null;
  }>;
}

interface SnapshotPayload {
  schema_version: '1.0';
  snapshot_id: string;
  reading_id: string;
  device_id: string;
  room_id: string;
  measured_at: string | null;
  received_at: string;
  effective_at: string;
  clock_status: 'reliable' | 'unreliable';
  timestamp_basis: 'device' | 'backend_receipt';
  source: 'hardware' | 'simulation' | 'mock' | 'unknown';
  readings: {
    temperature_c: number | null;
    humidity_pct: number | null;
    pressure_hpa: number | null;
    motion: boolean | null;
    door_open: boolean | null;
  };
  energy: {
    voltage_v: number | null;
    current_a: number | null;
    power_w: number | null;
    energy_kwh: number | null;
  } | null;
  appliances: Array<{
    appliance_id: number;
    channel: number;
    name: string;
    reported_state: boolean | null;
    reported_at: string | null;
    requested_state: boolean | null;
    pending_command_id: string | null;
  }>;
}

interface AutomationRunRecord {
  id: string;
  snapshot_id: string;
  device_id: string;
  revision: number;
  adapter: string;
  status: 'queued' | 'running' | 'completed' | 'skipped' | 'failed' | 'timed_out';
  created: number;
  started: number | null;
  finished: number | null;
  detail: string | null;
  output: {
    schema_version: '1.0';
    snapshot_id: string;
    actions: Array<{
      appliance_id: number;
      action: 'ON' | 'OFF';
      reason: string | null;
    }>;
  } | null;
  command_ids: string[];
}

// Cryptographic helpers matching app/security.py
function digest(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function passwordHash(password: string, salt?: string): string {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.pbkdf2Sync(password, Buffer.from(s, 'hex'), 100000, 32, 'sha256');
  return `${s}:${derived.toString('hex')}`;
}

function verifyPassword(password: string, saved: string): boolean {
  const [salt] = saved.split(':');
  const candidate = passwordHash(password, salt);
  return crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(saved));
}

function newToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

function nowSec(): number {
  return Date.now() / 1000;
}

function toIso(sec: number | null): string | null {
  if (sec === null) return null;
  return new Date(sec * 1000).toISOString();
}

// ============================================================================
// In-Memory State (Pre-seeded with manage.py demo user & 14 days energy history)
// ============================================================================

const DEMO_DEVICE_ID = 'esp32-wroom32-living-01';
let privateDeviceToken = 'sim-esp32-private-secret-token-do-not-expose';

const users: UserRecord[] = [
  {
    id: 1,
    username: 'demo',
    password_hash: passwordHash('smart-home-demo-2026'),
  },
  {
    id: 2,
    username: 'student1',
    password_hash: passwordHash('review2-showcase-2026'),
  },
];

const sessions: Map<string, SessionRecord> = new Map();
const loginAttempts: Array<{ address: string; created: number }> = [];

const devices: Map<string, DeviceRecord> = new Map([
  [
    DEMO_DEVICE_ID,
    {
      id: DEMO_DEVICE_ID,
      name: 'ESP32-WROOM-32 Living Room',
      token_hash: digest(privateDeviceToken),
      last_seen: nowSec(),
      room_id: 'living-room',
      data_source: 'simulation',
    },
  ],
]);

let nextApplianceId = 7;
const appliances: Map<number, ApplianceRecord> = new Map([
  [
    1,
    {
      id: 1,
      device_id: DEMO_DEVICE_ID,
      channel: 1,
      name: 'Room Light',
      reported: true,
      reported_at: nowSec() - 15,
      last_requested: nowSec() - 60,
    },
  ],
  [
    2,
    {
      id: 2,
      device_id: DEMO_DEVICE_ID,
      channel: 2,
      name: 'Ceiling Fan',
      reported: true,
      reported_at: nowSec() - 15,
      last_requested: nowSec() - 25,
    },
  ],
  [
    3,
    {
      id: 3,
      device_id: DEMO_DEVICE_ID,
      channel: 3,
      name: 'Porch Light',
      reported: false,
      reported_at: nowSec() - 15,
      last_requested: null,
    },
  ],
  [
    4,
    {
      id: 4,
      device_id: DEMO_DEVICE_ID,
      channel: 4,
      name: 'Auxiliary Load',
      reported: false,
      reported_at: nowSec() - 15,
      last_requested: null,
    },
  ],
  [
    5,
    {
      id: 5,
      device_id: DEMO_DEVICE_ID,
      channel: 5,
      name: 'Air Conditioner',
      reported: true,
      reported_at: nowSec() - 15,
      last_requested: nowSec() - 25,
    },
  ],
  [
    6,
    {
      id: 6,
      device_id: DEMO_DEVICE_ID,
      channel: 6,
      name: 'Washing Machine',
      reported: false,
      reported_at: nowSec() - 15,
      last_requested: null,
    },
  ],
]);

const commands: Map<string, CommandRecord> = new Map();
const telemetryList: TelemetryRecord[] = [];
const snapshots: Map<string, { id: string; telemetry_id: number; device_id: string; created: number; payload: SnapshotPayload }> = new Map();
const automationSettings: Map<string, AutomationSettingsRecord> = new Map([
  [
    DEMO_DEVICE_ID,
    {
      device_id: DEMO_DEVICE_ID,
      mode: 'automatic',
      enabled_by: 1,
      revision: 1,
      max_age_seconds: 30,
      min_switch_seconds: 2,
      allow_unreliable_clock: false,
      allowed_appliance_ids: [1, 2, 3, 4, 5, 6],
    },
  ],
]);

const automationRuns: Map<string, AutomationRunRecord> = new Map();
const eventsList: EventRecord[] = [];
let nextTelemetryId = 1;
let nextEventId = 1;

let configuredAdapter = process.env.AUTOMATION_ADAPTER || 'mock';

// Extended rule configuration for Review II rules & schedules
const deviceRuleConfigs: Map<string, RuleConfig> = new Map([
  [
    DEMO_DEVICE_ID,
    {
      motion_light_enabled: true,
      motion_target_appliance_id: 1,
      motion_timeout_seconds: 300,
      temp_fan_enabled: true,
      temp_target_appliance_id: 2,
      temp_on_threshold_c: 28.0,
      temp_off_threshold_c: 25.5,
      temp_maintenance_enabled: true,
      target_temperature_c: 24.0,
      temp_tolerance_c: 0.8,
      compressor_min_cycle_s: 20,
      fan_min_cycle_s: 12,
      budget_enabled: true,
      budget_period: 'daily',
      budget_limit_cost: 15.0,
      tariff_per_kwh: 8.0,
      optimization_strategy: 'balanced',
      schedules: [
        {
          id: 'sched-ch1-morning-light',
          name: 'Morning Wake-Up Room Illumination',
          appliance_id: 1,
          action: 'ON',
          time_hhmm: '06:30',
          days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
          enabled: true,
          timezone: 'Asia/Kolkata',
          last_executed: nowSec() - 43200,
          last_outcome: 'Acknowledged by ESP32 controller (CH1 ON)',
        },
        {
          id: 'sched-ch2-afternoon-fan',
          name: 'Afternoon Ventilation Fan Cycle',
          appliance_id: 2,
          action: 'ON',
          time_hhmm: '14:00',
          days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
          enabled: true,
          timezone: 'Asia/Kolkata',
          last_executed: nowSec() - 25200,
          last_outcome: 'Acknowledged by ESP32 controller (CH2 ON)',
        },
        {
          id: 'sched-porch-evening',
          name: 'Evening Porch Illumination',
          appliance_id: 3,
          action: 'ON',
          time_hhmm: '18:30',
          days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
          enabled: true,
          timezone: 'Asia/Kolkata',
          last_executed: nowSec() - 50400,
          last_outcome: 'Acknowledged by ESP32 controller (CH3 ON)',
        },
        {
          id: 'sched-ch4-night-cutoff',
          name: 'Night Auxiliary Load Standby Cutoff',
          appliance_id: 4,
          action: 'OFF',
          time_hhmm: '23:00',
          days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
          enabled: true,
          timezone: 'Asia/Kolkata',
          last_executed: nowSec() - 36000,
          last_outcome: 'Acknowledged by ESP32 controller (CH4 OFF)',
        },
        {
          id: 'sched-ac-night-eco',
          name: 'Night AC Pre-Cool Cutoff',
          appliance_id: 5,
          action: 'OFF',
          time_hhmm: '05:30',
          days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
          enabled: true,
          timezone: 'Asia/Kolkata',
          last_executed: nowSec() - 10800,
          last_outcome: 'Acknowledged by ESP32 controller (CH5 OFF)',
        },
        {
          id: 'sched-washer-offpeak',
          name: 'Off-Peak Laundry Wash Cycle',
          appliance_id: 6,
          action: 'ON',
          time_hhmm: '10:30',
          days: ['Mon', 'Wed', 'Fri', 'Sun'],
          enabled: true,
          timezone: 'Asia/Kolkata',
          last_executed: nowSec() - 79200,
          last_outcome: 'Acknowledged by ESP32 controller (CH6 ON)',
        },
      ],
    },
  ],
]);

// Simulator Physical Environment State
const simulatorState = {
  running: true,
  online: true,
  simulateFailureNextCommand: false,
  failureReason: 'Local safety interlock rejected request on relay channel',
  clock_status: 'reliable' as 'reliable' | 'unreliable',
  temperature_c: 26.8,
  raw_temperature_c: 26.8,
  cooling_start_temp_c: 26.8,
  humidity_pct: 54.0,
  pressure_hpa: 1012.8,
  motion: false,
  last_motion_at: nowSec() - 420,
  door_open: false,
  voltage_v: 230.2,
  energy_kwh: 18.42,
  relay_states: [true, true, false, false, true, false] as boolean[],
  channel_watts: [12, 60, 9, 25, 1100, 500] as number[],
  ack_delay_ms: 1400,
  thermal_simulation_enabled: true,
  ambient_temperature_c: 31.5,
  thermal_rate_c_per_tick: 0,
  channel_cooldown_remaining_s: [0, 0, 0, 0, 0, 0] as number[],
  estimated_time_to_target_s: 120 as number | null,
  calibration_active: false,
  calibration_start_temp_c: null as number | null,
  calibration_target_temp_c: null as number | null,
  calibration_total_seconds: null as number | null,
  calibration_progress_pct: null as number | null,
};

function getChannelMinAutoCycleSeconds(
  channel: number,
  rules: RuleConfig | undefined,
  minSwitchSec: number
): number {
  if (channel === 5 || channel === 6) {
    return Math.max(minSwitchSec, rules?.compressor_min_cycle_s ?? 20);
  }
  if (channel === 2) {
    return Math.max(minSwitchSec, rules?.fan_min_cycle_s ?? 12);
  }
  return Math.max(4, minSwitchSec);
}

function computeChannelCooldownRemaining(deviceId = DEMO_DEVICE_ID): number[] {
  const now = nowSec();
  const config = getAutomationSettings(deviceId);
  const rules = deviceRuleConfigs.get(deviceId);
  const result = [0, 0, 0, 0, 0, 0];
  for (const app of appliances.values()) {
    if (app.device_id === deviceId && app.channel >= 1 && app.channel <= 6) {
      const minCycle = getChannelMinAutoCycleSeconds(app.channel, rules, config.min_switch_seconds);
      const lastSwitchTs = app.last_requested ?? 0;
      const elapsed = now - lastSwitchTs;
      result[app.channel - 1] = elapsed < minCycle ? Math.ceil(minCycle - elapsed) : 0;
    }
  }
  return result;
}

function addEvent(deviceId: string | null, kind: string, message: string, created = nowSec()) {
  eventsList.push({
    id: nextEventId++,
    device_id: deviceId,
    kind,
    message,
    created,
  });
  if (eventsList.length > 1000) {
    eventsList.shift();
  }
}

// Seed 14 days of cumulative PZEM-004T meter telemetry so daily/monthly reports work immediately
function seedHistoricalData() {
  const now = nowSec();
  const days = 14;
  const startSec = now - days * 86400;
  let cumulativeKwh = 4.2;

  for (let t = startSec; t <= now - 60; t += 3600 * 3) {
    const hourOfDay = new Date(t * 1000).getHours();
    // Higher consumption in evening (18:00–23:00) and afternoon (13:00–16:00)
    const hourlyRate =
      hourOfDay >= 18 && hourOfDay <= 23
        ? 0.065
        : hourOfDay >= 12 && hourOfDay <= 16
          ? 0.055
          : 0.018;
    cumulativeKwh = Number((cumulativeKwh + hourlyRate * 3).toFixed(6));
    const powerW = Number((hourlyRate * 1000).toFixed(1));
    const temp = Number((25.0 + Math.sin((hourOfDay - 6) / 24 * Math.PI * 2) * 3.2).toFixed(1));
    const hum = Number((55.0 - Math.sin((hourOfDay - 6) / 24 * Math.PI * 2) * 6.0).toFixed(1));

    telemetryList.push({
      id: nextTelemetryId++,
      device_id: DEMO_DEVICE_ID,
      sample_id: `hist-sample-${nextTelemetryId}`,
      measured: t,
      received: t + 0.12,
      temperature_c: temp,
      humidity_pct: hum,
      pressure_hpa: 1012.6,
      voltage_v: 230.1,
      current_a: Number((powerW / 230.1).toFixed(4)),
      power_w: powerW,
      energy_kwh: cumulativeKwh,
      motion: hourOfDay >= 18 && hourOfDay <= 21,
      door_open: false,
      clock_status: 'reliable',
      device_measured: t,
      data_source: 'simulation',
      room_id: 'living-room',
    });
  }

  simulatorState.energy_kwh = Number((cumulativeKwh + 0.015).toFixed(6));

  addEvent(DEMO_DEVICE_ID, 'device_registered', 'Controller ESP32-WROOM-32 Living Room registered', now - 86400 * 14);
  addEvent(DEMO_DEVICE_ID, 'integration_configured', 'Room set to living-room, source set to simulation', now - 86400 * 14 + 5);
  addEvent(DEMO_DEVICE_ID, 'automation_configured', 'Mode set to automatic (allowlist: channels 1, 2, 3, 4)', now - 3600);
  addEvent(DEMO_DEVICE_ID, 'motion', 'Motion detected in living-room', now - 1800);
  addEvent(DEMO_DEVICE_ID, 'command_requested', 'Channel 1 requested ON (manual)', now - 900);
  addEvent(DEMO_DEVICE_ID, 'command_acknowledged', 'Command cmd-init-01: acknowledged', now - 898);

  // Seed one initial completed command and snapshot
  const initCmdId = 'cmd-init-01';
  commands.set(initCmdId, {
    id: initCmdId,
    appliance_id: 1,
    user_id: 1,
    state: true,
    status: 'acknowledged',
    created: now - 900,
    expires: now - 870,
    finished: now - 898,
    reason: null,
    request_key: 'init-seed-key-1',
    origin: 'manual',
    snapshot_id: null,
    decision_reason: null,
  });

  // Ingest one current sample to create the latest canonical snapshot
  ingestTelemetryInternal(DEMO_DEVICE_ID, {
    sample_id: `boot-sample-${Date.now()}`,
    measured_at: new Date().toISOString(),
    schema_version: '1.0',
    device_id: DEMO_DEVICE_ID,
    room_id: 'living-room',
    source: 'simulation',
    clock_status: 'reliable',
    temperature_c: simulatorState.temperature_c,
    humidity_pct: simulatorState.humidity_pct,
    pressure_hpa: simulatorState.pressure_hpa,
    voltage_v: simulatorState.voltage_v,
    current_a: Number((12 / simulatorState.voltage_v).toFixed(4)),
    power_w: 12.0,
    energy_kwh: simulatorState.energy_kwh,
    motion: simulatorState.motion,
    door_open: simulatorState.door_open,
    relay_states: [...simulatorState.relay_states],
  });
}

// Command Expiration & Shared Command Processor (app/commands.py)
function expireCommands(now = nowSec()) {
  for (const cmd of commands.values()) {
    if (cmd.status === 'pending' && cmd.expires <= now) {
      cmd.status = 'expired';
      cmd.finished = now;
      const app = appliances.get(cmd.appliance_id);
      if (app) {
        addEvent(app.device_id, 'command_expired', `Command ${cmd.id} for ${app.name} expired without ESP32 response`, now);
      }
    }
  }
}

function getAutomationSettings(deviceId: string): AutomationSettingsRecord {
  let s = automationSettings.get(deviceId);
  if (!s) {
    s = {
      device_id: deviceId,
      mode: 'manual',
      enabled_by: null,
      revision: 0,
      max_age_seconds: 30,
      min_switch_seconds: 2,
      allow_unreliable_clock: false,
      allowed_appliance_ids: [],
    };
    automationSettings.set(deviceId, s);
  }
  return s;
}

function cancelAutomaticCommands(deviceId: string, reason: string, now = nowSec()) {
  for (const cmd of commands.values()) {
    if (cmd.origin === 'automatic' && cmd.status === 'pending') {
      const app = appliances.get(cmd.appliance_id);
      if (app && app.device_id === deviceId) {
        cmd.status = 'failed';
        cmd.reason = reason;
        cmd.finished = now;
      }
    }
  }
}

function enqueueCommand(
  applianceId: number,
  state: boolean,
  uid: number,
  requestKey: string | null = null,
  options: { origin?: 'manual' | 'automatic'; snapshot_id?: string | null; reason?: string | null } = {}
): { status: number; data: any } {
  const now = nowSec();
  expireCommands(now);
  const origin = options.origin || 'manual';

  if (requestKey) {
    for (const old of commands.values()) {
      if (old.user_id === uid && old.request_key === requestKey) {
        if (old.appliance_id !== applianceId || old.state !== state) {
          return { status: 409, data: { detail: 'Idempotency key already used for a different command' } };
        }
        return { status: 202, data: { ...old } };
      }
    }
  }

  const appliance = appliances.get(applianceId);
  if (!appliance) {
    return { status: 404, data: { detail: 'Appliance not found' } };
  }

  for (const cmd of commands.values()) {
    if (cmd.appliance_id === applianceId && cmd.status === 'pending') {
      return { status: 409, data: { detail: 'Wait for the outstanding command to finish or expire' } };
    }
  }

  const config = getAutomationSettings(appliance.device_id);
  const minimum = config.min_switch_seconds;
  if (appliance.last_requested !== null && now - appliance.last_requested < minimum) {
    return { status: 429, data: { detail: `Relay switching guard: wait ${minimum} seconds between requests` } };
  }

  // Policy: successful manual command switches whole controller to manual mode
  if (origin === 'manual' && config.mode === 'automatic') {
    config.mode = 'manual';
    config.revision += 1;
    cancelAutomaticCommands(appliance.device_id, 'Cancelled by manual override', now);
    addEvent(appliance.device_id, 'manual_override', 'Automatic mode paused by a manual command', now);
  }

  const id = crypto.randomUUID();
  const cmdRecord: CommandRecord = {
    id,
    appliance_id: applianceId,
    user_id: uid,
    state: Boolean(state),
    status: 'pending',
    created: now,
    expires: now + 30,
    finished: null,
    reason: null,
    request_key: requestKey,
    origin,
    snapshot_id: options.snapshot_id ?? null,
    decision_reason: options.reason ?? null,
  };

  commands.set(id, cmdRecord);
  appliance.last_requested = now;
  addEvent(
    appliance.device_id,
    'command_requested',
    `Channel ${appliance.channel} (${appliance.name}) requested ${state ? 'ON' : 'OFF'} (${origin})`,
    now
  );

  return { status: 202, data: { ...cmdRecord } };
}

// Snapshot capture & Automation Runner (app/snapshots.py + app/automation.py)
function captureSnapshotAndQueueRun(
  telemetryId: number,
  body: any,
  controller: DeviceRecord,
  measured: number,
  received: number
): string {
  expireCommands(received);
  const snapshotId = crypto.randomUUID();
  const deviceAppliances = Array.from(appliances.values())
    .filter((a) => a.device_id === controller.id)
    .sort((a, b) => a.channel - b.channel)
    .map((a) => {
      const pending = Array.from(commands.values()).find(
        (c) => c.appliance_id === a.id && c.status === 'pending'
      );
      return {
        appliance_id: a.id,
        channel: a.channel,
        name: a.name,
        reported_state: a.reported,
        reported_at: toIso(a.reported_at),
        requested_state: pending ? pending.state : null,
        pending_command_id: pending ? pending.id : null,
      };
    });

  const hasEnergy =
    body.voltage_v !== null ||
    body.current_a !== null ||
    body.power_w !== null ||
    body.energy_kwh !== null;

  const payload: SnapshotPayload = {
    schema_version: '1.0',
    snapshot_id: snapshotId,
    reading_id: body.sample_id,
    device_id: controller.id,
    room_id: controller.room_id,
    measured_at: body.clock_status === 'reliable' ? toIso(measured) : null,
    received_at: toIso(received)!,
    effective_at: toIso(measured)!,
    clock_status: body.clock_status || 'reliable',
    timestamp_basis: body.clock_status === 'unreliable' ? 'backend_receipt' : 'device',
    source: controller.data_source,
    readings: {
      temperature_c: body.temperature_c ?? null,
      humidity_pct: body.humidity_pct ?? null,
      pressure_hpa: body.pressure_hpa ?? null,
      motion: body.motion ?? null,
      door_open: body.door_open ?? null,
    },
    energy: hasEnergy
      ? {
          voltage_v: body.voltage_v ?? null,
          current_a: body.current_a ?? null,
          power_w: body.power_w ?? null,
          energy_kwh: body.energy_kwh ?? null,
        }
      : null,
    appliances: deviceAppliances,
  };

  snapshots.set(snapshotId, {
    id: snapshotId,
    telemetry_id: telemetryId,
    device_id: controller.id,
    created: received,
    payload,
  });

  const config = getAutomationSettings(controller.id);
  if (config.mode === 'automatic') {
    const runId = crypto.randomUUID();
    const run: AutomationRunRecord = {
      id: runId,
      snapshot_id: snapshotId,
      device_id: controller.id,
      revision: config.revision,
      adapter: configuredAdapter,
      status: 'queued',
      created: received,
      started: null,
      finished: null,
      detail: null,
      output: null,
      command_ids: [],
    };
    automationRuns.set(runId, run);
    // Process queued decision asynchronously
    setTimeout(() => processNextAutomationRun(), 60);
  }

  return snapshotId;
}

function computeBudgetTelemetry(deviceId: string) {
  const rules = deviceRuleConfigs.get(deviceId);
  const budgetEnabled = rules?.budget_enabled ?? true;
  const budgetPeriod = rules?.budget_period || 'daily';
  const tariff = Math.max(0.1, rules?.tariff_per_kwh ?? 8.0);
  const budgetLimitCost = Math.max(
    0.5,
    rules?.budget_limit_cost ?? (budgetPeriod === 'daily' ? 9.0 : 250.0)
  );
  const budgetLimitKwh = Number((budgetLimitCost / tariff).toFixed(4));
  const strategy = rules?.optimization_strategy || 'balanced';

  // Compute current period spent kWh in local Asia/Kolkata (+05:30)
  const now = nowSec();
  const localNowMs = (now + 5.5 * 3600) * 1000;
  const localIso = new Date(localNowMs).toISOString();
  const todayStr = localIso.slice(0, 10);
  const tomorrowStr = new Date(localNowMs + 86400 * 1000).toISOString().slice(0, 10);

  let periodStartStr = todayStr;
  let remainingHours = 6;

  if (budgetPeriod === 'daily') {
    const startSec = new Date(`${todayStr}T00:00:00+05:30`).getTime() / 1000;
    const elapsedHours = Math.max(0.1, (now - startSec) / 3600);
    remainingHours = Number(Math.max(0.5, 24 - elapsedHours).toFixed(2));
  } else {
    periodStartStr = `${todayStr.slice(0, 7)}-01`;
    const startSec = new Date(`${periodStartStr}T00:00:00+05:30`).getTime() / 1000;
    const elapsedHours = Math.max(1, (now - startSec) / 3600);
    remainingHours = Number(Math.max(4, 30 * 24 - elapsedHours).toFixed(1));
  }

  const lower = new Date(`${periodStartStr}T00:00:00+05:30`).getTime() / 1000;
  const upper = new Date(`${tomorrowStr}T00:00:00+05:30`).getTime() / 1000;
  const allWithEnergy = telemetryList
    .filter((t) => t.device_id === deviceId && t.energy_kwh !== null)
    .sort((a, b) => a.measured - b.measured);
  const rowsInRange = allWithEnergy.filter((t) => t.measured >= lower && t.measured <= upper);
  const prior = [...allWithEnergy].reverse().find((t) => t.measured < lower);
  const rows = [...rowsInRange];
  if (prior) rows.unshift(prior);

  const summary = summarizeEnergy(
    rows,
    periodStartStr,
    tomorrowStr,
    budgetPeriod === 'daily' ? 'daily' : 'monthly',
    tariff
  );

  // Active power across the 6 relay channels
  const devAppliances = Array.from(appliances.values())
    .filter((a) => a.device_id === deviceId)
    .sort((a, b) => a.channel - b.channel);
  const activePowerW = devAppliances.reduce((sum, app) => {
    const isOn = app.reported === true;
    const watts = simulatorState.channel_watts[app.channel - 1] || 15;
    return sum + (isOn ? watts : 0);
  }, 0);

  // Duty-factor weighted projection: when thermostat HVAC (CH5 AC 1100W) is cycling to reach or maintain
  // target_temperature_c without shiftable heavy loads (CH6 Washing Machine 500W + CH4 Aux Load 25W) forced on simultaneously,
  // project its realistic cyclic thermostat duty (~0.25h equivalent cooling burst) so turning on the AC does not trigger
  // a self-cancelling budget projection oscillation.
  const shiftableLoadsOn = devAppliances.filter(
    (a) => a.reported && (a.channel === 4 || a.channel === 6)
  ).length;
  const acOn = devAppliances.find((a) => a.channel === 5)?.reported === true;
  const effectiveProjectedPowerW =
    acOn &&
    shiftableLoadsOn === 0 &&
    ((rules?.temp_maintenance_enabled ?? true) || simulatorState.calibration_active)
      ? Math.max(75, activePowerW - 1100 + 1100 * 0.04)
      : activePowerW;

  const spentKwh = Number(Math.max(0.05, summary.total_energy_kwh).toFixed(4));
  const spentCost = Number((spentKwh * tariff).toFixed(2));
  const projectedAddKwh = (effectiveProjectedPowerW / 1000) * Math.min(remainingHours, 8);
  const projectedKwh = Number((spentKwh + projectedAddKwh).toFixed(4));
  const projectedCost = Number((projectedKwh * tariff).toFixed(2));

  const utilizationPct = Number(((spentCost / budgetLimitCost) * 100).toFixed(1));
  const projectedUtilizationPct = Number(((projectedCost / budgetLimitCost) * 100).toFixed(1));

  // Strategy thresholds
  const proactiveThreshold =
    strategy === 'eco_strict' ? 68 : strategy === 'balanced' ? 80 : 92;
  const hardCapThreshold =
    strategy === 'eco_strict' ? 88 : strategy === 'balanced' ? 98 : 105;

  const baseTempOnC = rules?.temp_on_threshold_c ?? 28.0;
  const baseMotionTimeoutS = rules?.motion_timeout_seconds ?? 300;

  let state: 'inactive' | 'within_budget' | 'optimizing_proactive' | 'budget_exceeded' = 'within_budget';
  let effectiveTempOnC = baseTempOnC;
  let effectiveMotionTimeoutS = baseMotionTimeoutS;
  const shedChannels: number[] = [];
  const activeOptimizations: string[] = [];

  if (!budgetEnabled) {
    state = 'inactive';
  } else if (utilizationPct >= 100 || projectedUtilizationPct >= hardCapThreshold) {
    state = 'budget_exceeded';
    const tempBump = strategy === 'eco_strict' ? 2.5 : strategy === 'balanced' ? 1.5 : 1.0;
    effectiveTempOnC = Number((baseTempOnC + tempBump).toFixed(1));
    effectiveMotionTimeoutS = Math.max(30, Math.round(baseMotionTimeoutS * 0.4));
    shedChannels.push(6, 5, 4, 3); // Shed Washing Machine (500W), Air Conditioner (1100W), Aux Load (25W), Porch Light (9W)
    if (strategy !== 'comfort_first' || utilizationPct >= 100) {
      shedChannels.push(2); // Shed 60W Ceiling Fan under strict budget cap breach
    }
    activeOptimizations.push(
      `Hard budget guard active (projected ₹${projectedCost.toFixed(2)} vs ₹${budgetLimitCost.toFixed(2)} cap)`,
      `Shedding high-draw & non-essential loads (${shedChannels.map((c) => `CH${c}`).join(', ')})`,
      `Curtailing 1100W Air Conditioner & 500W Washing Machine to protect budget cap`,
      `Relaxed Ceiling Fan ON threshold from ${baseTempOnC.toFixed(1)} °C to ${effectiveTempOnC.toFixed(1)} °C`
    );
  } else if (utilizationPct >= proactiveThreshold || projectedUtilizationPct >= proactiveThreshold) {
    state = 'optimizing_proactive';
    const tempBump = strategy === 'eco_strict' ? 2.0 : 1.5;
    effectiveTempOnC = Number((baseTempOnC + tempBump).toFixed(1));
    effectiveMotionTimeoutS = Math.max(45, Math.round(baseMotionTimeoutS * 0.5));
    shedChannels.push(6, 5, 4); // Defer Washing Machine (500W), substitute 1100W AC with 60W Fan, shed Aux Load (25W)
    if (strategy === 'eco_strict' || projectedUtilizationPct >= 90) {
      shedChannels.push(3); // Also shed Priority 3 Porch Light (9W)
    }
    activeOptimizations.push(
      `Proactive ${strategy.replace('_', ' ')} optimization (${projectedUtilizationPct}% projected utilization)`,
      `Substituting 1100W Air Conditioner (CH5) with 60W Ceiling Fan (CH2) & deferring 500W Washing Machine (CH6)`,
      `Shifted Fan ON threshold +${tempBump.toFixed(1)} °C to ${effectiveTempOnC.toFixed(1)} °C eco-setpoint`,
      `Reduced PIR lighting timeout from ${baseMotionTimeoutS}s to ${effectiveMotionTimeoutS}s`
    );
  } else {
    state = 'within_budget';
    activeOptimizations.push(
      `Operating within ${budgetPeriod} budget (${projectedUtilizationPct}% projected of ₹${budgetLimitCost.toFixed(2)} cap)`
    );
  }

  return {
    budget_enabled: budgetEnabled,
    budget_period: budgetPeriod,
    budget_limit_cost: budgetLimitCost,
    budget_limit_kwh: budgetLimitKwh,
    tariff_per_kwh: tariff,
    optimization_strategy: strategy,
    spent_kwh: spentKwh,
    spent_cost: spentCost,
    projected_kwh: projectedKwh,
    projected_cost: projectedCost,
    utilization_pct: utilizationPct,
    projected_utilization_pct: projectedUtilizationPct,
    remaining_hours: remainingHours,
    active_power_w: activePowerW,
    state,
    effective_temp_on_c: effectiveTempOnC,
    effective_motion_timeout_s: effectiveMotionTimeoutS,
    shed_channels: shedChannels,
    active_optimizations: activeOptimizations,
  };
}

function invokeAlgorithmAdapter(snapshot: SnapshotPayload): {
  schema_version: '1.0';
  snapshot_id: string;
  actions: Array<{ appliance_id: number; action: 'ON' | 'OFF'; reason: string | null }>;
} {
  if (configuredAdapter === 'disabled') {
    throw new Error('Algorithm adapter is disabled');
  }
  if (configuredAdapter === 'examples.algorithm_template:decide') {
    return {
      schema_version: '1.0',
      snapshot_id: snapshot.snapshot_id,
      actions: [],
    };
  }

  const actionsMap = new Map<number, { appliance_id: number; action: 'ON' | 'OFF'; reason: string | null }>();
  const rules = deviceRuleConfigs.get(snapshot.device_id);
  const budget = computeBudgetTelemetry(snapshot.device_id);
  const temp = snapshot.readings.temperature_c;
  const motion = snapshot.readings.motion;

  // 1. Closed-Loop Target Temperature Maintenance (Staged HVAC: CH2 Ceiling Fan 60W + CH5 Air Conditioner 1100W)
  //    with Anti-Short-Cycle Hardware Protection & Full-Sweep Hysteresis
  const fan = snapshot.appliances.find((a) => a.channel === 2);
  const acUnit = snapshot.appliances.find((a) => a.channel === 5);
  const fanShedByBudget =
    !simulatorState.calibration_active && budget.budget_enabled && budget.shed_channels.includes(2);
  const acShedByBudget =
    !simulatorState.calibration_active && budget.budget_enabled && budget.shed_channels.includes(5);

  const now = nowSec();
  const config = getAutomationSettings(snapshot.device_id);
  const canAutoSwitchChannel = (applianceId: number, channel: number, desiredState: boolean): boolean => {
    const appRec = appliances.get(applianceId);
    if (!appRec) return false;
    if (appRec.reported === desiredState) return false;
    const minCycle = getChannelMinAutoCycleSeconds(channel, rules, config.min_switch_seconds);
    const lastSwitchTs = appRec.last_requested ?? 0;
    return now - lastSwitchTs >= minCycle;
  };

  const maintenanceActive = Boolean(rules?.temp_maintenance_enabled);
  const baseTargetC = rules?.target_temperature_c ?? 24.0;
  const toleranceC = Math.max(0.4, rules?.temp_tolerance_c ?? 0.8);
  const budgetTempShift =
    budget.budget_enabled && budget.state === 'budget_exceeded'
      ? 2.0
      : budget.budget_enabled && budget.state === 'optimizing_proactive'
        ? 1.0
        : 0;
  const effectiveTargetC = Number((baseTargetC + budgetTempShift).toFixed(1));

  if (maintenanceActive && temp !== null) {
    const upperDeadband = Number((effectiveTargetC + toleranceC).toFixed(1));
    const lowerDeadband = Number((effectiveTargetC - toleranceC).toFixed(1));
    const fanEngageC = effectiveTargetC;
    const acCutOffC = effectiveTargetC;

    // Stage 1: CH2 Ceiling Fan (60W) — Continuous Low-Power Circulation Hold
    // Turns ON at >= effectiveTargetC, stays ON through the comfort band to hold setpoint,
    // and only turns OFF if temperature drops below lowerDeadband (respecting fan_min_cycle_s guard)
    if (fan) {
      if (fanShedByBudget && temp < 32.5) {
        if ((fan.reported_state === true || fan.requested_state === true) && canAutoSwitchChannel(fan.appliance_id, 2, false)) {
          actionsMap.set(fan.appliance_id, {
            appliance_id: fan.appliance_id,
            action: 'OFF',
            reason: `Budget Optimizer (${budget.optimization_strategy.toUpperCase()}): Projected spend ₹${budget.projected_cost.toFixed(2)} exceeds ₹${budget.budget_limit_cost.toFixed(2)} cap — shedding 60W Ceiling Fan`,
          });
        }
      } else if (temp >= fanEngageC && fan.reported_state !== true) {
        if (canAutoSwitchChannel(fan.appliance_id, 2, true)) {
          actionsMap.set(fan.appliance_id, {
            appliance_id: fan.appliance_id,
            action: 'ON',
            reason: `Stage 1 Thermal Hold (${effectiveTargetC}°C ± ${toleranceC}°C): Room at ${temp.toFixed(1)}°C >= ${fanEngageC}°C — Ceiling Fan ON for continuous air circulation`,
          });
        }
      } else if (temp <= lowerDeadband && fan.reported_state === true) {
        if (canAutoSwitchChannel(fan.appliance_id, 2, false)) {
          actionsMap.set(fan.appliance_id, {
            appliance_id: fan.appliance_id,
            action: 'OFF',
            reason: `Stage 1 Thermal Hold (${effectiveTargetC}°C ± ${toleranceC}°C): Room cooled to ${temp.toFixed(1)}°C <= ${lowerDeadband}°C lower deadband — Ceiling Fan OFF`,
          });
        }
      }
    }

    // Stage 2: CH5 Air Conditioner (1100W Compressor) — Full-Sweep Hysteresis + Anti-Short-Cycle Guard
    // Turns ON at >= upperDeadband (or during active calibration above target), cools down to effectiveTargetC before resting,
    // and enforces compressor_min_cycle_s minimum run/rest dwell time
    if (acUnit) {
      if (acShedByBudget) {
        if ((acUnit.reported_state === true || acUnit.requested_state === true) && canAutoSwitchChannel(acUnit.appliance_id, 5, false)) {
          actionsMap.set(acUnit.appliance_id, {
            appliance_id: acUnit.appliance_id,
            action: 'OFF',
            reason: `Budget Optimizer (${budget.state === 'budget_exceeded' ? 'CAP EXCEEDED' : 'ECO SUBSTITUTION'}): Shedding 1100W Air Conditioner; Ceiling Fan (60W) maintains circulation`,
          });
        }
      } else if (
        (temp >= upperDeadband || (simulatorState.calibration_active && temp > effectiveTargetC + 0.1)) &&
        acUnit.reported_state !== true
      ) {
        if (canAutoSwitchChannel(acUnit.appliance_id, 5, true)) {
          actionsMap.set(acUnit.appliance_id, {
            appliance_id: acUnit.appliance_id,
            action: 'ON',
            reason: `Stage 2 Compressor Cooling (${effectiveTargetC}°C ± ${toleranceC}°C): Room at ${temp.toFixed(1)}°C >= ${upperDeadband}°C — Air Conditioner ON (cooling to ${acCutOffC}°C target, ${rules?.compressor_min_cycle_s ?? 20}s anti-short-cycle guard)`,
          });
        }
      } else if (temp <= acCutOffC && acUnit.reported_state === true) {
        if (canAutoSwitchChannel(acUnit.appliance_id, 5, false)) {
          actionsMap.set(acUnit.appliance_id, {
            appliance_id: acUnit.appliance_id,
            action: 'OFF',
            reason: `Stage 2 Compressor Rest (${effectiveTargetC}°C ± ${toleranceC}°C): Reached target ${temp.toFixed(1)}°C <= ${acCutOffC}°C — Air Conditioner OFF while Ceiling Fan (60W) holds comfort band`,
          });
        }
      }
    }
  } else {
    // Legacy threshold mode when temp_maintenance_enabled is false
    const onThreshold = budget.budget_enabled ? budget.effective_temp_on_c : rules ? rules.temp_on_threshold_c : 28.0;
    const offThreshold = rules ? rules.temp_off_threshold_c : 25.5;

    if (fan) {
      if (fanShedByBudget && (temp === null || temp < 32.5)) {
        if (fan.reported_state === true || fan.requested_state === true) {
          actionsMap.set(fan.appliance_id, {
            appliance_id: fan.appliance_id,
            action: 'OFF',
            reason: `Budget Optimizer (${budget.optimization_strategy.toUpperCase()}): Projected spend ₹${budget.projected_cost.toFixed(2)} exceeds ₹${budget.budget_limit_cost.toFixed(2)} ${budget.budget_period} budget — shedding 60W Ceiling Fan`,
          });
        }
      } else if (temp !== null && (!rules || rules.temp_fan_enabled)) {
        if (temp >= onThreshold) {
          actionsMap.set(fan.appliance_id, {
            appliance_id: fan.appliance_id,
            action: 'ON',
            reason: budget.budget_enabled && onThreshold > (rules?.temp_on_threshold_c ?? 28.0)
              ? `Budget-aware thermal rule: temp ${temp} C >= eco-shifted ${onThreshold} C threshold`
              : `MOCK ONLY: channel 2 follows a ${onThreshold} C demonstration threshold (measured ${temp} C)`,
          });
        } else if (temp < offThreshold || (budget.budget_enabled && budget.state !== 'within_budget' && temp < onThreshold)) {
          actionsMap.set(fan.appliance_id, {
            appliance_id: fan.appliance_id,
            action: 'OFF',
            reason: budget.budget_enabled && temp >= offThreshold
              ? `Budget Optimizer: temp ${temp} C is below eco-shifted ${onThreshold} C setpoint (saving 60W)`
              : `MOCK ONLY: temperature ${temp} C is below ${offThreshold} C threshold`,
          });
        }
      }
    }

    if (acUnit) {
      if (acShedByBudget) {
        if (acUnit.reported_state === true || acUnit.requested_state === true) {
          actionsMap.set(acUnit.appliance_id, {
            appliance_id: acUnit.appliance_id,
            action: 'OFF',
            reason: `Budget Optimizer (${budget.state === 'budget_exceeded' ? 'CAP EXCEEDED' : 'ECO SUBSTITUTION'}): Projected ₹${budget.projected_cost.toFixed(2)} exceeds ₹${budget.budget_limit_cost.toFixed(2)} cap — shutting off 1100W Air Conditioner (using 60W Fan instead)`,
          });
        }
      } else if (temp !== null && (!rules || rules.temp_fan_enabled)) {
        const acOnThreshold = Number(((rules?.temp_on_threshold_c ?? 28.0) + 2.0).toFixed(1));
        if (temp >= acOnThreshold) {
          actionsMap.set(acUnit.appliance_id, {
            appliance_id: acUnit.appliance_id,
            action: 'ON',
            reason: `Climate Rule: Room temperature ${temp} C >= ${acOnThreshold} C high-heat threshold and within budget cap`,
          });
        } else if (temp < offThreshold) {
          actionsMap.set(acUnit.appliance_id, {
            appliance_id: acUnit.appliance_id,
            action: 'OFF',
            reason: `Climate Rule: Room cooled to ${temp} C (below ${offThreshold} C threshold)`,
          });
        }
      }
    }
  }

  // 2. Motion-Activated Lighting Rule (Channel 1) with Budget-Aware Timeout
  const light = snapshot.appliances.find((a) => a.channel === 1);
  const effectiveTimeout = budget.budget_enabled
    ? budget.effective_motion_timeout_s
    : rules?.motion_timeout_seconds ?? 300;
  if (light && rules && rules.motion_light_enabled && motion !== null) {
    if (motion) {
      actionsMap.set(light.appliance_id, {
        appliance_id: light.appliance_id,
        action: 'ON',
        reason: 'Rule: Turn room light ON when PIR motion is detected (Priority 1 essential)',
      });
    } else if (nowSec() - simulatorState.last_motion_at >= effectiveTimeout) {
      actionsMap.set(light.appliance_id, {
        appliance_id: light.appliance_id,
        action: 'OFF',
        reason: `Rule: No motion detected for ${effectiveTimeout}s timeout period`,
      });
    }
  }

  // 3. Budget Optimizer Priority Load Shedding for Deferrable & Non-Essential Channels (CH 6 Washing Machine 500W, CH 4 Aux Load 25W, CH 3 Porch Light 9W)
  if (budget.budget_enabled && budget.shed_channels.length > 0) {
    for (const ch of budget.shed_channels) {
      if (ch === 2 || ch === 5) continue; // Handled in steps 1 and 1b
      const targetApp = snapshot.appliances.find((a) => a.channel === ch);
      if (targetApp && (targetApp.reported_state === true || targetApp.requested_state === true)) {
        const watts = simulatorState.channel_watts[ch - 1] || 15;
        actionsMap.set(targetApp.appliance_id, {
          appliance_id: targetApp.appliance_id,
          action: 'OFF',
          reason: `Budget Optimizer (${budget.state === 'budget_exceeded' ? 'CAP EXCEEDED' : 'PROACTIVE'}): Projected ₹${budget.projected_cost.toFixed(2)} vs ₹${budget.budget_limit_cost.toFixed(2)} ${budget.budget_period} cap — shedding ${targetApp.name} (CH${ch} · ${watts}W)`,
        });
      }
    }
  }

  return {
    schema_version: '1.0',
    snapshot_id: snapshot.snapshot_id,
    actions: Array.from(actionsMap.values()),
  };
}

function checkBlockReason(run: AutomationRunRecord, snapshot: SnapshotPayload, now: number): string | null {
  const config = getAutomationSettings(run.device_id);
  if (config.mode !== 'automatic' || config.revision !== run.revision) {
    return 'Mode or configuration changed after this reading';
  }
  if (run.adapter !== configuredAdapter || configuredAdapter === 'disabled') {
    return 'Algorithm adapter changed or is disabled';
  }
  if (snapshot.source === 'unknown' || snapshot.room_id === 'unassigned') {
    return 'Controller source and room must be configured';
  }
  if (configuredAdapter === 'mock' && snapshot.source !== 'simulation' && snapshot.source !== 'mock') {
    return 'Mock algorithm cannot control a hardware source';
  }
  if (snapshot.clock_status === 'unreliable' && !config.allow_unreliable_clock) {
    return 'Unreliable device clock: automatic decisions are disabled for this reading';
  }
  const measured = new Date(snapshot.effective_at).getTime() / 1000;
  const received = new Date(snapshot.received_at).getTime() / 1000;
  if (now - measured > config.max_age_seconds || now - received > config.max_age_seconds || measured > now + 2) {
    return 'Snapshot is stale or its clock is ahead';
  }
  // Find latest snapshot for device
  let latestSnapId: string | null = null;
  let maxTelId = -1;
  for (const s of snapshots.values()) {
    if (s.device_id === run.device_id && s.telemetry_id > maxTelId) {
      maxTelId = s.telemetry_id;
      latestSnapId = s.id;
    }
  }
  if (!latestSnapId || latestSnapId !== run.snapshot_id) {
    return 'A newer reading superseded this snapshot';
  }
  const dev = devices.get(run.device_id);
  if (!dev || dev.last_seen === null || now - dev.last_seen >= 30) {
    return 'Controller is offline';
  }
  return null;
}

function finishAutomationRun(
  run: AutomationRunRecord,
  status: AutomationRunRecord['status'],
  detail: string,
  output: AutomationRunRecord['output'] = null,
  commandIds: string[] = []
) {
  const now = nowSec();
  run.status = status;
  run.finished = now;
  run.detail = detail;
  run.output = output;
  run.command_ids = commandIds;
  addEvent(run.device_id, `automation_${status}`, detail, now);
}

function processNextAutomationRun(): boolean {
  const queued = Array.from(automationRuns.values())
    .filter((r) => r.status === 'queued')
    .sort((a, b) => a.created - b.created)[0];
  if (!queued) return false;

  const snapEntry = snapshots.get(queued.snapshot_id);
  if (!snapEntry) {
    finishAutomationRun(queued, 'failed', 'Snapshot not found');
    return true;
  }

  const now = nowSec();
  const blockedBefore = checkBlockReason(queued, snapEntry.payload, now);
  if (blockedBefore) {
    finishAutomationRun(queued, 'skipped', blockedBefore);
    return true;
  }

  queued.status = 'running';
  queued.started = now;

  try {
    const output = invokeAlgorithmAdapter(snapEntry.payload);
    if (output.snapshot_id !== queued.snapshot_id) {
      throw new Error('Algorithm output refers to a different snapshot');
    }
    const targetIds = output.actions.map((a) => a.appliance_id);
    if (new Set(targetIds).size !== targetIds.length) {
      throw new Error('Algorithm returned repeated actions for one appliance');
    }

    const blockedAfter = checkBlockReason(queued, snapEntry.payload, nowSec());
    if (blockedAfter) {
      finishAutomationRun(queued, 'skipped', blockedAfter, output);
      return true;
    }

    const config = getAutomationSettings(queued.device_id);
    const ownedAppliances = new Map<number, ApplianceRecord>();
    for (const a of appliances.values()) {
      if (a.device_id === queued.device_id) {
        ownedAppliances.set(a.id, a);
      }
    }

    for (const action of output.actions) {
      if (!ownedAppliances.has(action.appliance_id) || !config.allowed_appliance_ids.includes(action.appliance_id)) {
        throw new Error('Algorithm targeted an unowned or non-allowlisted appliance');
      }
    }

    expireCommands(nowSec());
    const issuedCommandIds: string[] = [];

    for (const action of output.actions) {
      const app = ownedAppliances.get(action.appliance_id)!;
      const targetState = action.action === 'ON';
      const pending = Array.from(commands.values()).find(
        (c) => c.appliance_id === action.appliance_id && c.status === 'pending'
      );
      if (pending) {
        if (pending.state === targetState) continue;
        throw new Error('Conflicting pending command; action batch rejected');
      }
      if (app.reported !== null && app.reported === targetState) {
        continue; // Already reported in desired state
      }

      const res = enqueueCommand(
        action.appliance_id,
        targetState,
        config.enabled_by || 1,
        `auto:${queued.id}:${action.appliance_id}`,
        {
          origin: 'automatic',
          snapshot_id: queued.snapshot_id,
          reason: action.reason,
        }
      );
      if (res.status !== 202) {
        throw new Error(res.data.detail || 'Command guard rejected automatic action');
      }
      issuedCommandIds.push(res.data.id);
    }

    finishAutomationRun(
      queued,
      'completed',
      `Validated decision; queued ${issuedCommandIds.length} command(s)`,
      output,
      issuedCommandIds
    );
  } catch (err: any) {
    finishAutomationRun(queued, 'failed', String(err?.message || err).slice(0, 300));
  }

  return true;
}

// Internal telemetry ingestion matching POST /api/hardware/{device_id}/telemetry
function ingestTelemetryInternal(deviceId: string, body: any): { status: number; data: any } {
  const now = nowSec();
  const controller = devices.get(deviceId);
  if (!controller) {
    return { status: 404, data: { detail: 'Device not found' } };
  }

  const clockStatus = body.clock_status || 'reliable';
  if (clockStatus === 'reliable' && !body.measured_at) {
    return { status: 422, data: { detail: 'A reliable clock requires measured_at' } };
  }
  if (clockStatus === 'unreliable' && body.measured_at !== null && body.measured_at !== undefined) {
    return { status: 422, data: { detail: 'Set measured_at to null when the clock is unreliable' } };
  }

  let measured = now;
  if (body.measured_at) {
    const parsed = Date.parse(body.measured_at);
    if (Number.isNaN(parsed)) {
      return { status: 422, data: { detail: 'Invalid measured_at ISO date-time' } };
    }
    measured = parsed / 1000;
  }

  if (measured > now + 30 || measured < now - 86400) {
    return {
      status: 422,
      data: { detail: 'Sample timestamp must be within the last 24 hours and at most 30 seconds ahead' },
    };
  }

  if (body.device_id && body.device_id !== deviceId) {
    return { status: 403, data: { detail: 'Body device_id does not match the authenticated controller' } };
  }
  if (body.room_id && body.room_id !== controller.room_id) {
    return { status: 403, data: { detail: 'Room does not match the registered controller' } };
  }
  if (body.source && body.source !== controller.data_source) {
    return { status: 403, data: { detail: 'Source does not match the registered controller' } };
  }

  const duplicate = telemetryList.find((t) => t.device_id === deviceId && t.sample_id === body.sample_id);
  if (duplicate) {
    const existingSnap = Array.from(snapshots.values()).find((s) => s.telemetry_id === duplicate.id);
    return {
      status: 200,
      data: { id: duplicate.id, duplicate: true, snapshot_id: existingSnap ? existingSnap.id : null },
    };
  }

  const deviceSamples = telemetryList.filter((t) => t.device_id === deviceId);
  const latest = deviceSamples.length > 0 ? deviceSamples[deviceSamples.length - 1] : null;
  if (latest && measured <= latest.measured) {
    return {
      status: 409,
      data: { detail: 'Samples must have increasing timestamps; duplicate sample IDs may be retried' },
    };
  }

  const telId = nextTelemetryId++;
  const record: TelemetryRecord = {
    id: telId,
    device_id: deviceId,
    sample_id: body.sample_id,
    measured,
    received: now,
    temperature_c: body.temperature_c ?? null,
    humidity_pct: body.humidity_pct ?? null,
    pressure_hpa: body.pressure_hpa ?? null,
    voltage_v: body.voltage_v ?? null,
    current_a: body.current_a ?? null,
    power_w: body.power_w ?? null,
    energy_kwh: body.energy_kwh ?? null,
    motion: body.motion ?? null,
    door_open: body.door_open ?? null,
    clock_status: clockStatus,
    device_measured: body.measured_at ? measured : null,
    data_source: controller.data_source,
    room_id: controller.room_id,
  };
  telemetryList.push(record);
  controller.last_seen = now;

  // Update relay reported states if sample is at or after reported_at
  if (Array.isArray(body.relay_states) && body.relay_states.length >= 4) {
    for (let ch = 1; ch <= body.relay_states.length; ch++) {
      const state = Boolean(body.relay_states[ch - 1]);
      for (const app of appliances.values()) {
        if (app.device_id === deviceId && app.channel === ch) {
          if (app.reported_at === null || app.reported_at <= measured) {
            if (app.reported !== null && app.reported !== state) {
              app.last_requested = measured;
            }
            app.reported = state;
            app.reported_at = measured;
          }
        }
      }
    }
  }

  // Rising edge motion and door events
  if (body.motion && (!latest || !latest.motion)) {
    addEvent(deviceId, 'motion', 'Motion detected', measured);
  }
  if (body.door_open && (!latest || !latest.door_open)) {
    addEvent(deviceId, 'door_open', 'Door open detected', measured);
  }

  // Check meter reset
  if (body.energy_kwh !== null && body.energy_kwh !== undefined) {
    const prevWithEnergy = [...deviceSamples]
      .reverse()
      .find((t) => t.energy_kwh !== null && t.measured < measured);
    if (prevWithEnergy && prevWithEnergy.energy_kwh !== null && body.energy_kwh < prevWithEnergy.energy_kwh) {
      addEvent(
        deviceId,
        'meter_reset',
        'Cumulative energy meter decreased; reset interval excluded from summaries',
        measured
      );
    }
  }

  const snapshotId = captureSnapshotAndQueueRun(telId, body, controller, measured, now);
  return { status: 200, data: { id: telId, duplicate: false, snapshot_id: snapshotId } };
}

// Energy Summary Calculation (app/energy.py)
function summarizeEnergy(
  rows: TelemetryRecord[],
  startDateStr: string,
  endDateStr: string,
  period: 'daily' | 'monthly',
  tariff: number
) {
  const bucketsMap = new Map<string, { period: string; energy_kwh: number; coverage_seconds: number }>();

  const startDate = new Date(`${startDateStr}T00:00:00+05:30`);
  const endDate = new Date(`${endDateStr}T00:00:00+05:30`);
  const lower = startDate.getTime() / 1000;
  const upper = endDate.getTime() / 1000;

  const cursor = new Date(startDate.getTime());
  while (cursor < endDate) {
    const isoDate = new Date(cursor.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    const key = period === 'daily' ? isoDate : isoDate.slice(0, 7);
    if (!bucketsMap.has(key)) {
      bucketsMap.set(key, { period: key, energy_kwh: 0, coverage_seconds: 0 });
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  let resets = 0;
  let sourceChanges = 0;

  for (let i = 0; i < rows.length - 1; i++) {
    const prev = rows[i];
    const curr = rows[i + 1];
    const a = prev.measured;
    const b = curr.measured;
    if (b <= lower || a >= upper || b <= a) continue;
    if (prev.data_source !== curr.data_source) {
      sourceChanges += 1;
      continue;
    }
    if (prev.energy_kwh === null || curr.energy_kwh === null) continue;
    const delta = curr.energy_kwh - prev.energy_kwh;
    if (delta < 0) {
      resets += 1;
      continue;
    }

    let left = Math.max(a, lower);
    const right = Math.min(b, upper);

    while (left < right) {
      // Local time in +05:30 (Asia/Kolkata)
      const localMs = (left + 5.5 * 3600) * 1000;
      const localDateStr = new Date(localMs).toISOString().slice(0, 10);
      const nextMidnightSec = new Date(`${localDateStr}T00:00:00+05:30`).getTime() / 1000 + 86400;
      const stop = Math.min(right, nextMidnightSec);
      const key = period === 'daily' ? localDateStr : localDateStr.slice(0, 7);
      const bucket = bucketsMap.get(key);
      if (bucket) {
        bucket.energy_kwh += delta * ((stop - left) / (b - a));
        bucket.coverage_seconds += stop - left;
      }
      left = stop;
    }
  }

  const buckets = Array.from(bucketsMap.values()).map((b) => ({
    period: b.period,
    energy_kwh: Number(b.energy_kwh.toFixed(6)),
    coverage_seconds: Number(b.coverage_seconds.toFixed(2)),
    estimated_cost: Number((b.energy_kwh * tariff).toFixed(4)),
    has_data: b.coverage_seconds > 0,
  }));

  const totalEnergy = Number(buckets.reduce((acc, b) => acc + b.energy_kwh, 0).toFixed(6));

  return {
    buckets,
    meter_reset_intervals_excluded: resets,
    source_change_intervals_excluded: sourceChanges,
    total_energy_kwh: totalEnergy,
  };
}

// ============================================================================
// Background ESP32 Hardware Simulator Loop (mirrors simulator.py)
// ============================================================================

let lastSimTick = nowSec();

function runSimulatorCycle() {
  const now = nowSec();
  const elapsedHours = Math.max(0, (now - lastSimTick) / 3600);
  lastSimTick = now;

  if (!simulatorState.running || !simulatorState.online) {
    expireCommands(now);
    return;
  }

  const dev = devices.get(DEMO_DEVICE_ID);
  if (!dev) return;

  // 1. Poll pending commands as ESP32 hardware
  expireCommands(now);
  dev.last_seen = now;

  const pendingCmds = Array.from(commands.values())
    .filter((c) => {
      const app = appliances.get(c.appliance_id);
      return app && app.device_id === DEMO_DEVICE_ID && c.status === 'pending';
    })
    .sort((a, b) => a.created - b.created);

  for (const cmd of pendingCmds) {
    // Wait ~1.2s after command creation so the UI clearly shows the "Pending" lifecycle before ACK!
    if (now - cmd.created < simulatorState.ack_delay_ms / 1000) {
      continue;
    }
    const app = appliances.get(cmd.appliance_id);
    if (!app) continue;

    if (simulatorState.simulateFailureNextCommand) {
      simulatorState.simulateFailureNextCommand = false;
      cmd.status = 'failed';
      cmd.finished = now;
      cmd.reason = simulatorState.failureReason;
      addEvent(
        DEMO_DEVICE_ID,
        'command_failed',
        `Command ${cmd.id}: ${simulatorState.failureReason}`,
        now
      );
    } else {
      simulatorState.relay_states[app.channel - 1] = cmd.state;
      cmd.status = 'acknowledged';
      cmd.finished = now;
      app.reported = cmd.state;
      app.reported_at = now;
      addEvent(
        DEMO_DEVICE_ID,
        'command_acknowledged',
        `Command ${cmd.id} (${app.name} -> ${cmd.state ? 'ON' : 'OFF'}): acknowledged`,
        now
      );
    }
  }

  // 2. Calculate live power & accumulate energy_kwh
  const activePowerW = simulatorState.relay_states.reduce(
    (sum, isOn, idx) => sum + (isOn ? simulatorState.channel_watts[idx] : 0),
    0
  );
  simulatorState.energy_kwh = Number(
    (simulatorState.energy_kwh + (activePowerW * elapsedHours) / 1000).toFixed(6)
  );

  // Subtle natural drift in voltage/pressure
  simulatorState.voltage_v = Number((230.0 + (Math.random() - 0.5) * 0.8).toFixed(1));
}

// Emit telemetry sample every 2.5 seconds when simulator is online, including realistic room thermal inertia
function emitSimulatorTelemetry() {
  if (!simulatorState.running || !simulatorState.online) return;

  simulatorState.channel_cooldown_remaining_s = computeChannelCooldownRemaining(DEMO_DEVICE_ID);

  // Dynamic Room Thermal Physics with First-Order Thermal Inertia:
  // Responsive to CH5 Air Conditioner (1100W), CH2 Ceiling Fan (60W), internal appliance heat loads,
  // MC-38 door open ingress, and outdoor ambient temperature without unrealistic instant step jumps
  if (simulatorState.thermal_simulation_enabled) {
    const acOn = Boolean(simulatorState.relay_states[4]); // CH5 Air Conditioner
    const fanOn = Boolean(simulatorState.relay_states[1]); // CH2 Ceiling Fan
    const washerOn = Boolean(simulatorState.relay_states[5]); // CH6 Washing Machine
    const auxOn = Boolean(simulatorState.relay_states[3]); // CH4 Aux Load
    const ambientC = simulatorState.ambient_temperature_c ?? 31.5;
    const rawCurrentC = simulatorState.raw_temperature_c ?? simulatorState.temperature_c;
    const rules = deviceRuleConfigs.get(DEMO_DEVICE_ID);
    const targetC = simulatorState.calibration_active
      ? (simulatorState.calibration_target_temp_c ?? rules?.target_temperature_c ?? 24.0)
      : (rules?.target_temperature_c ?? 24.0);
    const toleranceC = Math.max(0.4, rules?.temp_tolerance_c ?? 0.8);
    const acCutOffC = targetC;

    // If calibration was active to cool the room but user manually turned OFF both AC and Fan, cancel calibration
    if (simulatorState.calibration_active && rawCurrentC > targetC + 0.2 && !acOn && !fanOn) {
      simulatorState.calibration_active = false;
      simulatorState.calibration_progress_pct = null;
    }

    if (acOn) {
      if (
        !simulatorState.cooling_start_temp_c ||
        simulatorState.cooling_start_temp_c <= acCutOffC + 0.3 ||
        rawCurrentC > simulatorState.cooling_start_temp_c
      ) {
        simulatorState.cooling_start_temp_c = Math.max(rawCurrentC, targetC + toleranceC);
      }
    } else if (!simulatorState.calibration_active) {
      simulatorState.cooling_start_temp_c = 0;
    }

    // Physics-permitted cooling / warming rate (~2 minutes = 48 ticks @ 2.5s/tick for full cooling drop)
    const startRefC =
      simulatorState.calibration_active && simulatorState.calibration_start_temp_c !== null
        ? simulatorState.calibration_start_temp_c
        : simulatorState.cooling_start_temp_c || Math.max(rawCurrentC, targetC + 2.8);
    const totalCoolingSpanC = Math.max(1.2, Math.abs(startRefC - acCutOffC));
    const totalCalibrationSec =
      simulatorState.calibration_active && simulatorState.calibration_total_seconds
        ? simulatorState.calibration_total_seconds
        : 120;
    const ticksForSweep = Math.max(16, Math.round(totalCalibrationSec / 2.5));

    let targetDeltaC = 0;
    if (acOn && fanOn) {
      // Staged dual cooling (AC compressor + Fan circulation): drops to target in ~2 minutes (120s)
      targetDeltaC = -(totalCoolingSpanC / (simulatorState.calibration_active ? ticksForSweep : 46));
    } else if (acOn) {
      // Active AC compressor cooling alone (~2m 20s)
      targetDeltaC = -(totalCoolingSpanC / Math.round((simulatorState.calibration_active ? ticksForSweep : 46) * 1.2));
    } else if (fanOn) {
      // Stage 1 Ceiling Fan circulation: gently cools warm rooms down toward ~25.5 C,
      // and holds cool rooms in the comfort band for ~2 minutes (+0.016 C/tick slow drift)
      if (rawCurrentC > 25.8) {
        targetDeltaC = -0.045;
      } else if (rawCurrentC < ambientC - 0.3) {
        targetDeltaC = simulatorState.door_open ? 0.035 : 0.016;
      }
    } else {
      // Both AC and Fan are OFF: insulated room slowly drifts toward outdoor ambient temperature
      if (simulatorState.calibration_active && rawCurrentC < targetC - 0.1) {
        targetDeltaC = totalCoolingSpanC / ticksForSweep;
      } else {
        const diffToAmbient = ambientC - rawCurrentC;
        const doorFactor = simulatorState.door_open ? 1.7 : 1.0;
        if (Math.abs(diffToAmbient) > 0.15) {
          const baseDrift =
            diffToAmbient > 0
              ? Math.min(0.055, diffToAmbient * 0.007 + 0.022)
              : Math.max(-0.05, diffToAmbient * 0.007 - 0.018);
          targetDeltaC = baseDrift * doorFactor;
        }
      }
    }

    // Minor internal heat dissipation from high-power appliances when active (outside active calibration)
    if (!simulatorState.calibration_active) {
      if (washerOn) targetDeltaC += 0.008;
      if (auxOn) targetDeltaC += 0.004;
    }

    // First-order thermal mass inertia: smooths rate transitions when AC/Fan switch ON or OFF
    const prevRate = simulatorState.thermal_rate_c_per_tick || 0;
    const smoothedDeltaC = simulatorState.calibration_active
      ? prevRate * 0.15 + targetDeltaC * 0.85
      : prevRate * 0.25 + targetDeltaC * 0.75;

    let nextRawTemp = Math.min(42.0, Math.max(16.0, rawCurrentC + smoothedDeltaC));

    if (simulatorState.calibration_active) {
      const startT = simulatorState.calibration_start_temp_c ?? nextRawTemp;
      const crossedTarget =
        (startT >= targetC && nextRawTemp <= targetC + 0.08) ||
        (startT <= targetC && nextRawTemp >= targetC - 0.08);
      if (crossedTarget) {
        nextRawTemp = targetC;
        simulatorState.calibration_active = false;
        simulatorState.calibration_progress_pct = 100;
        simulatorState.estimated_time_to_target_s = 0;
        simulatorState.thermal_rate_c_per_tick = 0;
        // Rest 1100W AC compressor once target temperature is reached; keep 60W Ceiling Fan ON to hold comfort band
        simulatorState.relay_states[4] = false;
        simulatorState.relay_states[1] = true;
        const acApp = appliances.get(5);
        const fanApp = appliances.get(2);
        const now = nowSec();
        if (acApp) {
          acApp.reported = false;
          acApp.reported_at = now;
          acApp.last_requested = now;
        }
        if (fanApp) {
          fanApp.reported = true;
          fanApp.reported_at = now;
          fanApp.last_requested = now;
        }
        addEvent(
          DEMO_DEVICE_ID,
          'automation_decision',
          `Physics Temperature Calibration complete: Room reached target ${targetC.toFixed(1)}°C — CH5 Air Conditioner (1100W) resting; CH2 Ceiling Fan (60W) holding setpoint`,
          now
        );
      } else {
        const totalSpan = Math.max(0.2, Math.abs(startT - targetC));
        const covered = Math.max(0, totalSpan - Math.abs(nextRawTemp - targetC));
        simulatorState.calibration_progress_pct = Math.min(
          99,
          Math.max(1, Math.round((covered / totalSpan) * 100))
        );
        const remC = Math.abs(nextRawTemp - targetC);
        simulatorState.estimated_time_to_target_s = Math.max(
          2,
          Math.round((remC / Math.max(0.01, Math.abs(smoothedDeltaC))) * 2.5)
        );
        simulatorState.thermal_rate_c_per_tick = Number(smoothedDeltaC.toFixed(3));
      }
    } else {
      simulatorState.thermal_rate_c_per_tick = Number(smoothedDeltaC.toFixed(3));
      if (nextRawTemp > targetC && smoothedDeltaC < -0.005 && (acOn || fanOn)) {
        const remainingToTargetC = Math.max(0, nextRawTemp - acCutOffC);
        simulatorState.estimated_time_to_target_s = Math.max(
          2,
          Math.round((remainingToTargetC / Math.abs(smoothedDeltaC)) * 2.5)
        );
      } else if (Math.abs(nextRawTemp - targetC) <= toleranceC) {
        simulatorState.estimated_time_to_target_s = 0;
      } else {
        simulatorState.estimated_time_to_target_s = null;
      }
    }

    simulatorState.raw_temperature_c = Number(nextRawTemp.toFixed(3));
    simulatorState.temperature_c = Number(nextRawTemp.toFixed(1));

    // Coupled humidity response (AC dehumidifies; ambient warming increases relative humidity slightly)
    const targetHumidity = acOn ? 46.0 : 55.0;
    const humDelta = (targetHumidity - simulatorState.humidity_pct) * 0.06;
    simulatorState.humidity_pct = Number(
      Math.min(85, Math.max(30, simulatorState.humidity_pct + humDelta)).toFixed(1)
    );
  } else {
    simulatorState.thermal_rate_c_per_tick = 0;
    simulatorState.estimated_time_to_target_s = null;
  }

  const activePowerW = simulatorState.relay_states.reduce(
    (sum, isOn, idx) => sum + (isOn ? simulatorState.channel_watts[idx] : 0),
    0
  );
  const currentA = Number((activePowerW / simulatorState.voltage_v).toFixed(4));

  ingestTelemetryInternal(DEMO_DEVICE_ID, {
    sample_id: `sim-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    measured_at: simulatorState.clock_status === 'reliable' ? new Date().toISOString() : null,
    schema_version: '1.0',
    device_id: DEMO_DEVICE_ID,
    room_id: devices.get(DEMO_DEVICE_ID)?.room_id || 'living-room',
    source: devices.get(DEMO_DEVICE_ID)?.data_source || 'simulation',
    clock_status: simulatorState.clock_status,
    temperature_c: simulatorState.temperature_c,
    humidity_pct: simulatorState.humidity_pct,
    pressure_hpa: simulatorState.pressure_hpa,
    voltage_v: simulatorState.voltage_v,
    current_a: currentA,
    power_w: activePowerW,
    energy_kwh: simulatorState.energy_kwh,
    motion: simulatorState.motion,
    door_open: simulatorState.door_open,
    relay_states: [...simulatorState.relay_states],
  });
}

seedHistoricalData();
setInterval(runSimulatorCycle, 500);
setInterval(emitSimulatorTelemetry, 2500);

// ============================================================================
// Express Server & API Routes
// ============================================================================

async function startServer() {
  const app = express();
  app.use(express.json());

  // Auth Middlewares
  function requireUser(req: Request, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
      res.status(401).json({ detail: 'Bearer token required' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const session = sessions.get(digest(token));
    if (!session || session.expires <= nowSec()) {
      res.status(401).json({ detail: 'Invalid or expired session' });
      return;
    }
    (req as any).userId = session.user_id;
    (req as any).tokenHash = session.token_hash;
    next();
  }

  function requireDevice(req: Request, res: Response, next: NextFunction) {
    const deviceId = req.params.device_id;
    const deviceToken = (req.headers['x-device-token'] as string) || '';
    const dev = devices.get(deviceId);
    if (!dev || dev.token_hash !== digest(deviceToken)) {
      res.status(401).json({ detail: 'Invalid device credentials' });
      return;
    }
    next();
  }

  // 1. System Health
  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      transport: 'HTTP polling',
      hardware: simulatorState.online ? 'ESP32 simulator online' : 'offline',
      version: '2.0.0',
    });
  });

  // 2. Authentication
  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body || {};
    if (
      typeof username !== 'string' ||
      username.length < 1 ||
      username.length > 64 ||
      typeof password !== 'string' ||
      password.length < 1 ||
      password.length > 256
    ) {
      res.status(422).json({
        detail: [{ loc: ['body'], msg: 'Username and password are required', type: 'value_error' }],
      });
      return;
    }

    const now = nowSec();
    const ip = req.ip || 'unknown';
    while (loginAttempts.length > 0 && loginAttempts[0].created < now - 60) {
      loginAttempts.shift();
    }
    const recentCount = loginAttempts.filter((a) => a.address === ip).length;
    if (recentCount >= 15) {
      res.status(429).json({ detail: 'Too many login attempts. Try again after one minute.' });
      return;
    }
    loginAttempts.push({ address: ip, created: now });

    const userRecord = users.find((u) => u.username === username);
    if (!userRecord || !verifyPassword(password, userRecord.password_hash)) {
      res.status(401).json({ detail: 'Invalid username or password' });
      return;
    }

    const token = newToken();
    sessions.set(digest(token), {
      token_hash: digest(token),
      user_id: userRecord.id,
      expires: now + 43200,
    });

    res.json({
      access_token: token,
      token_type: 'bearer',
      expires_in: 43200,
    });
  });

  app.post('/api/auth/logout', requireUser, (req, res) => {
    const tokenHash = (req as any).tokenHash;
    sessions.delete(tokenHash);
    res.json({ logged_out: true });
  });

  // 3. Household Devices & Appliances
  app.get('/api/devices', requireUser, (_req, res) => {
    const now = nowSec();
    const list = Array.from(devices.values()).map((d) => ({
      id: d.id,
      name: d.name,
      last_seen: d.last_seen,
      room_id: d.room_id,
      data_source: d.data_source,
      online: simulatorState.online && d.last_seen !== null && now - d.last_seen < 30,
    }));
    res.json(list);
  });

  app.post('/api/devices', requireUser, (req, res) => {
    const { name, appliance_names, room_id = 'unassigned', data_source = 'hardware' } = req.body || {};
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      !Array.isArray(appliance_names) ||
      appliance_names.length !== 4 ||
      appliance_names.some((n) => typeof n !== 'string' || !n.trim())
    ) {
      res.status(422).json({ detail: 'Device name and exactly 4 appliance names are required' });
      return;
    }
    const id = crypto.randomUUID();
    const token = newToken();
    devices.set(id, {
      id,
      name: name.trim(),
      token_hash: digest(token),
      last_seen: null,
      room_id,
      data_source,
    });
    for (let ch = 1; ch <= 4; ch++) {
      const appId = nextApplianceId++;
      appliances.set(appId, {
        id: appId,
        device_id: id,
        channel: ch,
        name: appliance_names[ch - 1].trim(),
        reported: null,
        reported_at: null,
        last_requested: null,
      });
    }
    addEvent(id, 'device_registered', `Controller ${name.trim()} registered`, nowSec());
    res.status(201).json({
      id,
      device_token: token,
      note: 'Save this token; only its hash is stored.',
    });
  });

  app.post('/api/devices/:device_id/rotate-token', requireUser, (req, res) => {
    const dev = devices.get(req.params.device_id);
    if (!dev) {
      res.status(404).json({ detail: 'Device not found' });
      return;
    }
    const token = newToken();
    dev.token_hash = digest(token);
    if (dev.id === DEMO_DEVICE_ID) {
      privateDeviceToken = token;
    }
    addEvent(dev.id, 'token_rotated', 'Controller credential rotated', nowSec());
    res.json({ id: dev.id, device_token: token });
  });

  app.get('/api/appliances', requireUser, (_req, res) => {
    expireCommands(nowSec());
    const list = Array.from(appliances.values())
      .sort((a, b) => a.id - b.id)
      .map((a) => {
        const pending = Array.from(commands.values()).find(
          (c) => c.appliance_id === a.id && c.status === 'pending'
        );
        return {
          ...a,
          pending_command: pending ? { ...pending } : null,
        };
      });
    res.json(list);
  });

  // Allow renaming appliance / assigning friendly label in Settings
  app.post('/api/appliances/:appliance_id/metadata', requireUser, (req, res) => {
    const appId = Number(req.params.appliance_id);
    const appRec = appliances.get(appId);
    if (!appRec) {
      res.status(404).json({ detail: 'Appliance not found' });
      return;
    }
    const { name } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
      res.status(422).json({ detail: 'Valid appliance name (1-80 chars) required' });
      return;
    }
    appRec.name = name.trim();
    addEvent(appRec.device_id, 'appliance_renamed', `Channel ${appRec.channel} renamed to ${appRec.name}`, nowSec());
    res.json({ ...appRec });
  });

  // 4. Control & Commands
  app.post('/api/appliances/:appliance_id/commands', requireUser, (req, res) => {
    const appId = Number(req.params.appliance_id);
    const { state } = req.body || {};
    if (typeof state !== 'boolean') {
      res.status(422).json({ detail: 'Boolean state is required' });
      return;
    }
    const idempotencyKey = (req.headers['idempotency-key'] as string) || null;
    const uid = (req as any).userId;
    const outcome = enqueueCommand(appId, state, uid, idempotencyKey, { origin: 'manual' });
    res.status(outcome.status).json(outcome.data);
  });

  app.get('/api/commands', requireUser, (req, res) => {
    expireCommands(nowSec());
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const before = req.query.before ? Number(req.query.before) : nowSec() + 1;
    const list = Array.from(commands.values())
      .filter((c) => c.created < before)
      .sort((a, b) => b.created - a.created)
      .slice(0, limit);
    res.json(list);
  });

  app.get('/api/commands/:command_id', requireUser, (req, res) => {
    expireCommands(nowSec());
    const cmd = commands.get(req.params.command_id);
    if (!cmd) {
      res.status(404).json({ detail: 'Command not found' });
      return;
    }
    res.json({ ...cmd });
  });

  // 5. ESP32 Hardware HTTP Contract
  app.get('/api/hardware/:device_id/commands', requireDevice, (req, res) => {
    const now = nowSec();
    const deviceId = req.params.device_id;
    expireCommands(now);
    const dev = devices.get(deviceId)!;
    dev.last_seen = now;
    const pending = Array.from(commands.values())
      .filter((c) => {
        const a = appliances.get(c.appliance_id);
        return a && a.device_id === deviceId && c.status === 'pending';
      })
      .sort((a, b) => a.created - b.created)
      .map((c) => ({
        ...c,
        channel: appliances.get(c.appliance_id)!.channel,
      }));
    res.json({ server_time: now, commands: pending });
  });

  app.post('/api/hardware/:device_id/commands/:command_id/ack', requireDevice, (req, res) => {
    const now = nowSec();
    const { device_id, command_id } = req.params;
    const { success, reported_state = null, reason = null } = req.body || {};
    if (typeof success !== 'boolean') {
      res.status(422).json({ detail: 'Boolean success is required' });
      return;
    }

    const cmd = commands.get(command_id);
    const appRec = cmd ? appliances.get(cmd.appliance_id) : null;
    if (!cmd || !appRec || appRec.device_id !== device_id) {
      res.status(404).json({ detail: 'Command not found' });
      return;
    }

    const targetStatus = success ? 'acknowledged' : 'failed';
    if (success && (reported_state === null || reported_state !== cmd.state)) {
      res.status(422).json({ detail: 'Successful acknowledgement must confirm the requested state' });
      return;
    }

    if (cmd.status === 'acknowledged' || cmd.status === 'failed') {
      if (cmd.status !== targetStatus) {
        res.status(409).json({ detail: 'Conflicting acknowledgement' });
        return;
      }
      res.json({ status: cmd.status, duplicate: true });
      return;
    }

    if (cmd.status !== 'pending' || cmd.expires <= now) {
      res.status(409).json({ detail: 'Command expired; do not execute it' });
      return;
    }

    cmd.status = targetStatus;
    cmd.finished = now;
    cmd.reason = reason;
    if (success) {
      appRec.reported = Boolean(reported_state);
      appRec.reported_at = now;
    }
    const dev = devices.get(device_id)!;
    dev.last_seen = now;
    addEvent(device_id, `command_${targetStatus}`, `Command ${command_id}: ${reason || targetStatus}`, now);
    res.json({ status: targetStatus, duplicate: false });
  });

  app.post('/api/hardware/:device_id/telemetry', requireDevice, (req, res) => {
    const outcome = ingestTelemetryInternal(req.params.device_id, req.body || {});
    res.status(outcome.status).json(outcome.data);
  });

  app.post('/api/hardware/:device_id/events', requireDevice, (req, res) => {
    const { kind, message } = req.body || {};
    if (!['motion', 'door_open', 'safety_trip', 'device_error'].includes(kind) || !message) {
      res.status(422).json({ detail: 'Valid kind and message required' });
      return;
    }
    addEvent(req.params.device_id, kind, message, nowSec());
    res.status(201).json({ stored: true });
  });

  // 6. History & Energy Reports
  app.get('/api/telemetry', requireUser, (req, res) => {
    const deviceId = String(req.query.device_id || DEMO_DEVICE_ID);
    const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 100));
    const before = req.query.before ? Number(req.query.before) : nowSec() + 31;
    const rows = telemetryList
      .filter((t) => t.device_id === deviceId && t.measured < before)
      .sort((a, b) => b.measured - a.measured)
      .slice(0, limit);
    res.json(rows);
  });

  app.get('/api/events', requireUser, (req, res) => {
    const deviceId = req.query.device_id ? String(req.query.device_id) : null;
    const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 100));
    const beforeId = req.query.before_id ? Number(req.query.before_id) : Number.MAX_SAFE_INTEGER;
    const rows = eventsList
      .filter((e) => (!deviceId || e.device_id === deviceId) && e.id < beforeId)
      .sort((a, b) => b.id - a.id)
      .slice(0, limit);
    res.json(rows);
  });

  app.get('/api/energy/summary', requireUser, (req, res) => {
    const deviceId = String(req.query.device_id || DEMO_DEVICE_ID);
    const start = String(req.query.start || '');
    const end = String(req.query.end || '');
    const period = (req.query.period === 'monthly' ? 'monthly' : 'daily') as 'daily' | 'monthly';
    const tz = String(req.query.tz || 'Asia/Kolkata');
    const tariff = Math.max(0, Number(req.query.tariff) || 0);

    if (!devices.has(deviceId)) {
      res.status(404).json({ detail: 'Device not found' });
      return;
    }

    const startMs = Date.parse(`${start}T00:00:00Z`);
    const endMs = Date.parse(`${end}T00:00:00Z`);
    const daysDiff = (endMs - startMs) / 86400000;
    if (Number.isNaN(daysDiff) || daysDiff <= 0 || daysDiff > 366) {
      res.status(422).json({ detail: 'Use an end-exclusive date range of 1–366 days' });
      return;
    }

    const lower = new Date(`${start}T00:00:00+05:30`).getTime() / 1000;
    const upper = new Date(`${end}T00:00:00+05:30`).getTime() / 1000;

    const allWithEnergy = telemetryList
      .filter((t) => t.device_id === deviceId && t.energy_kwh !== null)
      .sort((a, b) => a.measured - b.measured);

    const rowsInRange = allWithEnergy.filter((t) => t.measured >= lower && t.measured <= upper);
    const prior = [...allWithEnergy].reverse().find((t) => t.measured < lower);
    const after = allWithEnergy.find((t) => t.measured > upper);

    const rows = [...rowsInRange];
    if (prior) rows.unshift(prior);
    if (after) rows.push(after);

    const dataSources = Array.from(new Set(rows.map((r) => r.data_source))).sort();
    const summary = summarizeEnergy(rows, start, end, period, tariff);

    res.json({
      device_id: deviceId,
      timezone: tz,
      start,
      end_exclusive: end,
      tariff_per_kwh: tariff,
      cost_unit: 'same currency as tariff',
      meter_scope: 'whole controller meter, not per appliance',
      data_sources: dataSources,
      savings: null,
      savings_note: 'No comparison baseline is configured; savings are not calculated.',
      method:
        'Cumulative meter deltas; uniform allocation between samples. Missing edges and reset intervals are excluded; zero without coverage means unknown.',
      ...summary,
    });
  });

  // 7. v2 Integration Routes (app/integration.py)
  app.post('/api/devices/:device_id/integration', requireUser, (req, res) => {
    const dev = devices.get(req.params.device_id);
    if (!dev) {
      res.status(404).json({ detail: 'Device not found' });
      return;
    }
    const { room_id, data_source } = req.body || {};
    if (
      typeof room_id !== 'string' ||
      !/^[A-Za-z0-9_-]+$/.test(room_id) ||
      !['hardware', 'simulation', 'mock'].includes(data_source)
    ) {
      res.status(422).json({ detail: 'Valid room_id and data_source (hardware|simulation|mock) required' });
      return;
    }
    dev.room_id = room_id;
    dev.data_source = data_source;
    const config = getAutomationSettings(dev.id);
    config.mode = 'manual';
    config.revision += 1;
    cancelAutomaticCommands(dev.id, 'Controller integration settings changed', nowSec());
    addEvent(dev.id, 'integration_configured', 'Room/source configured; mode reset to manual', nowSec());
    res.json({ device_id: dev.id, room_id, data_source, mode: 'manual' });
  });

  app.get('/api/devices/:device_id/snapshot', requireUser, (req, res) => {
    const deviceId = req.params.device_id;
    if (!devices.has(deviceId)) {
      res.status(404).json({ detail: 'Device not found' });
      return;
    }
    let latestSnap: SnapshotPayload | null = null;
    let maxTelId = -1;
    for (const s of snapshots.values()) {
      if (s.device_id === deviceId && s.telemetry_id > maxTelId) {
        maxTelId = s.telemetry_id;
        latestSnap = s.payload;
      }
    }
    if (!latestSnap) {
      res.status(404).json({ detail: 'No versioned snapshot yet; send a new telemetry sample' });
      return;
    }
    res.json(latestSnap);
  });

  app.get('/api/snapshots/:snapshot_id', requireUser, (req, res) => {
    const snap = snapshots.get(req.params.snapshot_id);
    if (!snap) {
      res.status(404).json({ detail: 'Snapshot not found' });
      return;
    }
    res.json(snap.payload);
  });

  app.get('/api/devices/:device_id/automation', requireUser, (req, res) => {
    const deviceId = req.params.device_id;
    if (!devices.has(deviceId)) {
      res.status(404).json({ detail: 'Device not found' });
      return;
    }
    const config = getAutomationSettings(deviceId);
    const rules = deviceRuleConfigs.get(deviceId) || null;
    res.json({
      ...config,
      adapter: configuredAdapter,
      rules,
      budget_telemetry: computeBudgetTelemetry(deviceId),
    });
  });

  app.post('/api/devices/:device_id/automation', requireUser, (req, res) => {
    const deviceId = req.params.device_id;
    const dev = devices.get(deviceId);
    if (!dev) {
      res.status(404).json({ detail: 'Device not found' });
      return;
    }

    const {
      mode,
      allowed_appliance_ids = [],
      max_age_seconds = 30,
      min_switch_seconds = 2,
      allow_unreliable_clock = false,
      adapter,
      rules,
    } = req.body || {};

    if (!['manual', 'automatic'].includes(mode)) {
      res.status(422).json({ detail: 'Mode must be manual or automatic' });
      return;
    }

    if (adapter && ['mock', 'disabled', 'examples.algorithm_template:decide'].includes(adapter)) {
      configuredAdapter = adapter;
    }

    const ownedIds = Array.from(appliances.values())
      .filter((a) => a.device_id === deviceId)
      .map((a) => a.id);

    if (
      !Array.isArray(allowed_appliance_ids) ||
      new Set(allowed_appliance_ids).size !== allowed_appliance_ids.length ||
      allowed_appliance_ids.some((id: number) => !ownedIds.includes(id))
    ) {
      res.status(422).json({ detail: 'Allowlist must contain unique appliances belonging to this controller' });
      return;
    }

    if (mode === 'automatic') {
      if (configuredAdapter === 'disabled') {
        res.status(409).json({ detail: 'Configure AUTOMATION_ADAPTER on the backend first' });
        return;
      }
      if (dev.room_id === 'unassigned' || dev.data_source === 'unknown') {
        res.status(409).json({ detail: 'Configure controller room and source first' });
        return;
      }
      if (allowed_appliance_ids.length === 0) {
        res.status(422).json({ detail: 'Automatic mode requires an appliance allowlist' });
        return;
      }
      if (configuredAdapter === 'mock' && dev.data_source !== 'simulation' && dev.data_source !== 'mock') {
        res.status(409).json({ detail: 'Mock adapter is restricted to simulation/mock controllers' });
        return;
      }
    }

    if (rules) {
      if (
        typeof rules.temp_on_threshold_c === 'number' &&
        typeof rules.temp_off_threshold_c === 'number' &&
        rules.temp_off_threshold_c >= rules.temp_on_threshold_c
      ) {
        res.status(422).json({
          detail: 'Validation Error: Fan OFF temperature threshold must be strictly below the ON threshold.',
        });
        return;
      }
      if (typeof rules.budget_limit_cost === 'number' && rules.budget_limit_cost <= 0) {
        res.status(422).json({
          detail: 'Validation Error: Budget limit must be greater than zero.',
        });
        return;
      }
      const existingRules = deviceRuleConfigs.get(deviceId);
      if (existingRules) {
        deviceRuleConfigs.set(deviceId, { ...existingRules, ...rules });
      }
    }

    const config = getAutomationSettings(deviceId);
    config.mode = mode;
    config.enabled_by = (req as any).userId;
    config.revision += 1;
    config.max_age_seconds = Math.min(300, Math.max(5, Number(max_age_seconds) || 30));
    config.min_switch_seconds = Math.min(3600, Math.max(2, Number(min_switch_seconds) || 2));
    config.allow_unreliable_clock = Boolean(allow_unreliable_clock);
    config.allowed_appliance_ids = allowed_appliance_ids;

    cancelAutomaticCommands(deviceId, 'Automation mode/configuration changed', nowSec());
    const budgetStatus = computeBudgetTelemetry(deviceId);
    addEvent(
      deviceId,
      'automation_configured',
      `Mode set to ${mode}${
        budgetStatus.budget_enabled
          ? ` (Budget Optimizer: ₹${budgetStatus.budget_limit_cost.toFixed(2)}/${budgetStatus.budget_period} · ${budgetStatus.optimization_strategy})`
          : ''
      }`,
      nowSec()
    );

    if (mode === 'automatic' && simulatorState.online && deviceId === DEMO_DEVICE_ID) {
      emitSimulatorTelemetry();
    }

    res.json({
      ...config,
      adapter: configuredAdapter,
      rules: deviceRuleConfigs.get(deviceId) || null,
      budget_telemetry: computeBudgetTelemetry(deviceId),
    });
  });

  app.get('/api/devices/:device_id/automation/runs', requireUser, (req, res) => {
    const deviceId = req.params.device_id;
    if (!devices.has(deviceId)) {
      res.status(404).json({ detail: 'Device not found' });
      return;
    }
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const runs = Array.from(automationRuns.values())
      .filter((r) => r.device_id === deviceId)
      .sort((a, b) => b.created - a.created)
      .slice(0, limit);
    res.json(runs);
  });

  app.get('/api/automation/runs/:run_id', requireUser, (req, res) => {
    const run = automationRuns.get(req.params.run_id);
    if (!run) {
      res.status(404).json({ detail: 'Automation run not found' });
      return;
    }
    res.json(run);
  });

  // 8. Interactive Hardware Simulator Control & Review II Demo Scenarios
  app.get('/api/simulator/state', requireUser, (_req, res) => {
    simulatorState.channel_cooldown_remaining_s = computeChannelCooldownRemaining(DEMO_DEVICE_ID);
    res.json({
      ...simulatorState,
      device_id: DEMO_DEVICE_ID,
      adapter: configuredAdapter,
    });
  });

  app.post('/api/simulator/configure', requireUser, (req, res) => {
    const body = req.body || {};
    if (typeof body.online === 'boolean') {
      simulatorState.online = body.online;
      const dev = devices.get(DEMO_DEVICE_ID);
      if (dev) {
        if (body.online) {
          dev.last_seen = nowSec();
          addEvent(DEMO_DEVICE_ID, 'controller_reconnected', 'ESP32 simulator reconnected to HTTP polling', nowSec());
        } else {
          dev.last_seen = nowSec() - 45; // Immediately mark offline (>30s threshold)
          addEvent(DEMO_DEVICE_ID, 'device_error', 'ESP32 controller heartbeat lost (>30s since last contact)', nowSec());
        }
      }
    }
    if (typeof body.temperature_c === 'number' && body.temperature_c >= -40 && body.temperature_c <= 85) {
      simulatorState.temperature_c = Number(body.temperature_c.toFixed(1));
      simulatorState.raw_temperature_c = Number(body.temperature_c.toFixed(3));
      simulatorState.cooling_start_temp_c = Number(body.temperature_c.toFixed(3));
      simulatorState.thermal_rate_c_per_tick = 0;
      // Clear previous thermal anti-short-cycle timestamps when user explicitly injects a test temperature
      for (const app of appliances.values()) {
        if (app.device_id === DEMO_DEVICE_ID && (app.channel === 2 || app.channel === 5)) {
          app.last_requested = nowSec() - 60;
          app.reported_at = nowSec() - 60;
        }
      }
    }
    if (typeof body.humidity_pct === 'number' && body.humidity_pct >= 0 && body.humidity_pct <= 100) {
      simulatorState.humidity_pct = Number(body.humidity_pct.toFixed(1));
    }
    if (typeof body.pressure_hpa === 'number' && body.pressure_hpa >= 300 && body.pressure_hpa <= 1100) {
      simulatorState.pressure_hpa = Number(body.pressure_hpa.toFixed(1));
    }
    if (typeof body.motion === 'boolean') {
      simulatorState.motion = body.motion;
      if (body.motion) {
        simulatorState.last_motion_at = nowSec();
      }
    }
    if (typeof body.door_open === 'boolean') {
      simulatorState.door_open = body.door_open;
    }
    if (typeof body.simulateFailureNextCommand === 'boolean') {
      simulatorState.simulateFailureNextCommand = body.simulateFailureNextCommand;
    }
    if (body.clock_status === 'reliable' || body.clock_status === 'unreliable') {
      simulatorState.clock_status = body.clock_status;
    }
    if (typeof body.thermal_simulation_enabled === 'boolean') {
      simulatorState.thermal_simulation_enabled = body.thermal_simulation_enabled;
    }
    if (
      typeof body.ambient_temperature_c === 'number' &&
      body.ambient_temperature_c >= 10 &&
      body.ambient_temperature_c <= 50
    ) {
      simulatorState.ambient_temperature_c = Number(body.ambient_temperature_c.toFixed(1));
    }

    if (simulatorState.online) {
      emitSimulatorTelemetry();
    }

    simulatorState.channel_cooldown_remaining_s = computeChannelCooldownRemaining(DEMO_DEVICE_ID);
    res.json({
      ...simulatorState,
      device_id: DEMO_DEVICE_ID,
      adapter: configuredAdapter,
    });
  });

  // Calibrate room temperature to target setpoint within physics-permitted duration (~60s–120s)
  app.post('/api/simulator/calibrate-temperature', requireUser, (req, res) => {
    const body = req.body || {};
    const config = getAutomationSettings(DEMO_DEVICE_ID);
    const rules = deviceRuleConfigs.get(DEMO_DEVICE_ID)!;
    const now = nowSec();

    const targetC =
      typeof body.target_temperature_c === 'number' && body.target_temperature_c >= 18 && body.target_temperature_c <= 30
        ? Number(body.target_temperature_c.toFixed(1))
        : Number((rules.target_temperature_c ?? 24.0).toFixed(1));

    rules.target_temperature_c = targetC;
    rules.temp_maintenance_enabled = true;
    config.mode = 'automatic';
    config.revision += 1;
    if (!config.allowed_appliance_ids.includes(2)) config.allowed_appliance_ids.push(2);
    if (!config.allowed_appliance_ids.includes(5)) config.allowed_appliance_ids.push(5);

    simulatorState.online = true;
    simulatorState.thermal_simulation_enabled = true;
    const dev = devices.get(DEMO_DEVICE_ID);
    if (dev) dev.last_seen = now;

    let startTempC =
      typeof body.start_temperature_c === 'number'
        ? Number(body.start_temperature_c.toFixed(1))
        : Number((simulatorState.raw_temperature_c ?? simulatorState.temperature_c).toFixed(1));

    // If room is already within 0.3 C of target, start a fresh physics calibration sweep from +4.0 C above target (e.g. 28.0 C -> 24.0 C)
    if (Math.abs(startTempC - targetC) < 0.35) {
      startTempC = Number(Math.min(34.0, targetC + 4.0).toFixed(1));
    }

    const deltaC = Math.abs(startTempC - targetC);
    // Physics-permitted duration: ~28 seconds per 1.0 C delta, bounded between 45s and 120s (2 minutes)
    const calibrationSec = Math.min(120, Math.max(45, Math.round(deltaC * 28)));

    simulatorState.temperature_c = startTempC;
    simulatorState.raw_temperature_c = startTempC;
    simulatorState.cooling_start_temp_c = startTempC;
    simulatorState.calibration_active = true;
    simulatorState.calibration_start_temp_c = startTempC;
    simulatorState.calibration_target_temp_c = targetC;
    simulatorState.calibration_total_seconds = calibrationSec;
    simulatorState.estimated_time_to_target_s = calibrationSec;
    simulatorState.calibration_progress_pct = 2;
    simulatorState.thermal_rate_c_per_tick = Number(
      (((targetC - startTempC) / Math.max(16, Math.round(calibrationSec / 2.5)))).toFixed(3)
    );

    const needsCooling = startTempC > targetC;
    // Clear any in-flight pending commands on CH2 or CH5 so they cannot overwrite calibration state
    for (const cmd of commands.values()) {
      if ((cmd.appliance_id === 2 || cmd.appliance_id === 5) && cmd.status === 'pending') {
        cmd.status = 'acknowledged';
        cmd.finished = now;
        cmd.reason = 'Superseded by physics temperature calibration';
      }
    }

    simulatorState.relay_states[1] = needsCooling; // CH2 Ceiling Fan (60W)
    simulatorState.relay_states[4] = needsCooling; // CH5 Air Conditioner (1100W)

    const fanApp = appliances.get(2);
    const acApp = appliances.get(5);
    if (fanApp) {
      fanApp.reported = needsCooling;
      fanApp.reported_at = now;
      fanApp.last_requested = now;
    }
    if (acApp) {
      acApp.reported = needsCooling;
      acApp.reported_at = now;
      acApp.last_requested = now;
    }

    addEvent(
      DEMO_DEVICE_ID,
      'automation_decision',
      `Physics Temperature Calibration started: ${startTempC.toFixed(1)}°C → ${targetC.toFixed(1)}°C (${
        needsCooling ? 'CH5 Air Conditioner 1100W + CH2 Ceiling Fan 60W ON' : 'Passive thermal drift'
      }, est. ${calibrationSec}s / ~${(calibrationSec / 60).toFixed(1)} min)`,
      now
    );

    emitSimulatorTelemetry();
    simulatorState.channel_cooldown_remaining_s = computeChannelCooldownRemaining(DEMO_DEVICE_ID);

    res.json({
      ...simulatorState,
      device_id: DEMO_DEVICE_ID,
      adapter: configuredAdapter,
      message: `Calibrating room from ${startTempC.toFixed(1)}°C to ${targetC.toFixed(1)}°C in ~${calibrationSec}s (${(
        calibrationSec / 60
      ).toFixed(1)} mins) using 2-Stage HVAC thermal physics.`,
    });
  });

  // Trigger one of the 5 repeatable Review II Demonstration Scenarios
  app.post('/api/simulator/scenario', requireUser, (req, res) => {
    const { scenario } = req.body || {};
    const config = getAutomationSettings(DEMO_DEVICE_ID);
    const rules = deviceRuleConfigs.get(DEMO_DEVICE_ID)!;

    if (scenario === 'motion_lighting') {
      // Scenario 1: Motion detection & automatic lighting
      simulatorState.online = true;
      devices.get(DEMO_DEVICE_ID)!.last_seen = nowSec();
      configuredAdapter = 'mock';
      config.mode = 'automatic';
      config.revision += 1;
      if (!config.allowed_appliance_ids.includes(1)) config.allowed_appliance_ids.push(1);
      rules.motion_light_enabled = true;
      // Start light OFF so algorithm triggers ON
      simulatorState.relay_states[0] = false;
      appliances.get(1)!.reported = false;
      appliances.get(1)!.last_requested = null;
      simulatorState.motion = true;
      simulatorState.last_motion_at = nowSec();
      emitSimulatorTelemetry();
      res.json({
        scenario,
        message: 'PIR motion triggered in Living Room with Automatic Mode enabled. Snapshot queued for algorithm evaluation -> Channel 1 Room Light ON.',
      });
      return;
    }

    if (scenario === 'temperature_fan') {
      // Scenario 2: Temperature rises to 30.5 C -> Mock algorithm turns Channel 2 Fan ON
      simulatorState.online = true;
      devices.get(DEMO_DEVICE_ID)!.last_seen = nowSec();
      configuredAdapter = 'mock';
      config.mode = 'automatic';
      config.revision += 1;
      if (!config.allowed_appliance_ids.includes(2)) config.allowed_appliance_ids.push(2);
      rules.temp_fan_enabled = true;
      simulatorState.relay_states[1] = false;
      appliances.get(2)!.reported = false;
      appliances.get(2)!.last_requested = null;
      simulatorState.temperature_c = 30.5;
      emitSimulatorTelemetry();
      res.json({
        scenario,
        message: 'BME280 temperature raised to 30.5 °C (>= 28 °C threshold). Mock adapter queued Channel 2 Ceiling Fan ON command.',
      });
      return;
    }

    if (scenario === 'manual_command_ack') {
      // Scenario 3: Manual appliance command progressing Pending -> Acknowledged
      simulatorState.online = true;
      simulatorState.simulateFailureNextCommand = false;
      devices.get(DEMO_DEVICE_ID)!.last_seen = nowSec();
      const targetApp = appliances.get(3)!; // Porch Light
      targetApp.last_requested = null;
      const desiredState = !targetApp.reported;
      const outcome = enqueueCommand(3, desiredState, (req as any).userId, `demo-manual-${Date.now()}`, {
        origin: 'manual',
      });
      res.json({
        scenario,
        command: outcome.data,
        message: `Submitted manual command for Porch Light -> ${desiredState ? 'ON' : 'OFF'} (202 Pending). Automatic mode paused by manual override; ESP32 simulator will acknowledge in ~1.4s.`,
      });
      return;
    }

    if (scenario === 'offline_or_failed_command') {
      // Scenario 4: Controller safety interlock failure or offline command
      const mode = req.body.submode || 'interlock_failure';
      if (mode === 'offline') {
        simulatorState.online = false;
        devices.get(DEMO_DEVICE_ID)!.last_seen = nowSec() - 45;
        appliances.get(4)!.last_requested = null;
        const outcome = enqueueCommand(4, true, (req as any).userId, `demo-offline-${Date.now()}`, {
          origin: 'manual',
        });
        addEvent(DEMO_DEVICE_ID, 'device_error', 'ESP32 controller unreachable; command queued waiting for poll before 30s expiry', nowSec());
        res.json({
          scenario,
          command: outcome.data,
          message: 'Controller set OFFLINE. Auxiliary Load command is Pending and will not fake a state change—it will remain unconfirmed until reconnect or 30s expiry.',
        });
      } else {
        simulatorState.online = true;
        devices.get(DEMO_DEVICE_ID)!.last_seen = nowSec();
        simulatorState.simulateFailureNextCommand = true;
        appliances.get(4)!.last_requested = null;
        const outcome = enqueueCommand(4, true, (req as any).userId, `demo-fail-${Date.now()}`, {
          origin: 'manual',
        });
        res.json({
          scenario,
          command: outcome.data,
          message: 'Queued Auxiliary Load ON with simulated local safety interlock rejection. Watch status transition from Pending -> Failed with retry option.',
        });
      }
      return;
    }

    if (scenario === 'budget_optimization') {
      // Scenario 5: Energize all 6 channels including Air Conditioner (1100W) & Washing Machine (500W) = 1706W total
      simulatorState.online = true;
      simulatorState.simulateFailureNextCommand = false;
      devices.get(DEMO_DEVICE_ID)!.last_seen = nowSec();
      configuredAdapter = 'mock';
      config.mode = 'automatic';
      config.revision += 1;
      config.allowed_appliance_ids = [1, 2, 3, 4, 5, 6];

      // Energize all 6 relays first so the user sees 1706W draw and then watches the algorithm shed CH6, CH5, CH4, CH3
      simulatorState.relay_states = [true, true, true, true, true, true];
      for (let id = 1; id <= 6; id++) {
        const app = appliances.get(id);
        if (app) {
          app.reported = true;
          app.reported_at = nowSec() - 10;
          app.last_requested = null;
        }
      }
      simulatorState.temperature_c = 28.6;
      simulatorState.motion = true;
      simulatorState.last_motion_at = nowSec();

      // Configure strict daily budget cap so current spend + 1706W projection exceeds the cap
      const currentBudget = computeBudgetTelemetry(DEMO_DEVICE_ID);
      const tightBudgetCost = Number(Math.max(2.0, currentBudget.spent_cost + 0.35).toFixed(2));
      rules.budget_enabled = true;
      rules.budget_period = 'daily';
      rules.budget_limit_cost = tightBudgetCost;
      rules.optimization_strategy = 'balanced';

      addEvent(
        DEMO_DEVICE_ID,
        'budget_optimizer_triggered',
        `Budget cap set to ₹${tightBudgetCost.toFixed(2)}/day with 1706W active load (including 1100W Air Conditioner & 500W Washing Machine); queuing algorithm optimization run`,
        nowSec()
      );
      emitSimulatorTelemetry();

      res.json({
        scenario,
        message: `Energized all 6 appliances (1706W total load including 1100W Air Conditioner & 500W Washing Machine) under a ₹${tightBudgetCost.toFixed(2)}/day budget cap. The algorithm queued automatic OFF commands to shed Washing Machine (500W), Air Conditioner (1100W), Auxiliary Load (25W), and Porch Light (9W) while keeping Room Light (12W) ON!`,
      });
      return;
    }

    res.status(422).json({ detail: 'Unknown scenario identifier' });
  });

  // Vite middleware for development or static serving in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AuraHome Smart Home Backend & Frontend running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
