import {
  Appliance,
  AutomationConfigPayload,
  AutomationConfigResponse,
  AutomationRun,
  BudgetTelemetry,
  Command,
  Device,
  EnergyBucket,
  EnergySummary,
  EventRow,
  LoginResponse,
  RuleConfiguration,
  SensorSnapshot,
  SimulatorState,
  TelemetryRow,
} from '../types/smartHome';
import { ApiError } from './api';

const DEMO_DEVICE_ID = 'esp32-living-room-01';

const nowSec = () => Date.now() / 1000;
const isoUtc = (epochSec: number | null) =>
  epochSec === null ? null : new Date(epochSec * 1000).toISOString();

class LocalSmartHomeBackend {
  private device: {
    id: string;
    name: string;
    last_seen: number | null;
    room_id: string;
    data_source: 'hardware' | 'simulation' | 'mock' | 'unknown';
  };

  private extraDevices: Array<{
    id: string;
    name: string;
    last_seen: number | null;
    room_id: string;
    data_source: 'hardware' | 'simulation' | 'mock' | 'unknown';
  }> = [];

  private appliances: Map<
    number,
    {
      id: number;
      device_id: string;
      channel: number;
      name: string;
      reported: boolean | null;
      reported_at: number | null;
      last_requested: number | null;
    }
  > = new Map();

  private commands: Map<string, Command> = new Map();
  private telemetryHistory: TelemetryRow[] = [];
  private snapshots: Map<string, SensorSnapshot> = new Map();
  private latestSnapshotId: string | null = null;
  private events: EventRow[] = [];
  private automationRuns: AutomationRun[] = [];
  private nextEventId = 1;
  private nextRunId = 1;
  private nextTelemetryId = 1;

  private automationConfig: {
    device_id: string;
    mode: 'manual' | 'automatic';
    enabled_by: number | null;
    revision: number;
    max_age_seconds: number;
    min_switch_seconds: number;
    allow_unreliable_clock: boolean;
    allowed_appliance_ids: number[];
    adapter: string;
  };

  private rules: RuleConfiguration;
  private simulator: SimulatorState;

  constructor() {
    const bootNow = nowSec();
    this.device = {
      id: DEMO_DEVICE_ID,
      name: 'Miniature House ESP32-WROOM-32',
      last_seen: bootNow,
      room_id: 'living-room',
      data_source: 'simulation',
    };

    const initialAppliances = [
      { id: 1, channel: 1, name: 'Room Light', reported: true },
      { id: 2, channel: 2, name: 'Ceiling Fan', reported: true },
      { id: 3, channel: 3, name: 'Porch Light', reported: false },
      { id: 4, channel: 4, name: 'Auxiliary Load', reported: false },
      { id: 5, channel: 5, name: 'Air Conditioner', reported: true },
      { id: 6, channel: 6, name: 'Washing Machine', reported: false },
    ];

    for (const a of initialAppliances) {
      this.appliances.set(a.id, {
        id: a.id,
        device_id: DEMO_DEVICE_ID,
        channel: a.channel,
        name: a.name,
        reported: a.reported,
        reported_at: bootNow - 10,
        last_requested: null,
      });
    }

    this.automationConfig = {
      device_id: DEMO_DEVICE_ID,
      mode: 'automatic',
      enabled_by: 1,
      revision: 1,
      max_age_seconds: 30,
      min_switch_seconds: 2,
      allow_unreliable_clock: false,
      allowed_appliance_ids: [1, 2, 3, 4, 5, 6],
      adapter: 'mock',
    };

    this.rules = {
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
          last_executed: bootNow - 43200,
          last_outcome: 'Acknowledged by ESP32 (Channel 1 ON)',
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
          last_executed: bootNow - 25200,
          last_outcome: 'Acknowledged by ESP32 (Channel 2 ON)',
        },
        {
          id: 'sched-evening-porch',
          name: 'Evening Porch Light ON',
          appliance_id: 3,
          action: 'ON',
          time_hhmm: '18:30',
          days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
          enabled: true,
          timezone: 'Asia/Kolkata',
          last_executed: bootNow - 14400,
          last_outcome: 'Acknowledged by ESP32 (Channel 3 ON)',
        },
        {
          id: 'sched-night-cutoff',
          name: 'Night Auxiliary Load Cutoff',
          appliance_id: 4,
          action: 'OFF',
          time_hhmm: '23:00',
          days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
          enabled: true,
          timezone: 'Asia/Kolkata',
          last_executed: bootNow - 36000,
          last_outcome: 'Skipped (Channel 4 already OFF)',
        },
        {
          id: 'sched-ac-pre-cool',
          name: 'Night AC Sleep Cutoff',
          appliance_id: 5,
          action: 'OFF',
          time_hhmm: '05:30',
          days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
          enabled: true,
          timezone: 'Asia/Kolkata',
          last_executed: bootNow - 28800,
          last_outcome: 'Acknowledged by ESP32 (Channel 5 OFF)',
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
          last_executed: bootNow - 86400,
          last_outcome: 'Completed 45-min drum cycle (0.38 kWh)',
        },
      ],
    };

    this.simulator = {
      running: true,
      online: true,
      simulateFailureNextCommand: false,
      failureReason: 'Local safety interlock active on channel',
      clock_status: 'reliable',
      temperature_c: 26.8,
      humidity_pct: 54.0,
      pressure_hpa: 1012.8,
      motion: true,
      door_open: false,
      voltage_v: 230.4,
      energy_kwh: 18.42,
      relay_states: [true, true, false, false, true, false],
      channel_watts: [12, 60, 9, 25, 1100, 500],
      last_motion_at: bootNow,
      ack_delay_ms: 1300,
      device_id: DEMO_DEVICE_ID,
      adapter: 'mock',
      thermal_simulation_enabled: true,
      ambient_temperature_c: 31.5,
      thermal_rate_c_per_tick: -0.058,
      channel_cooldown_remaining_s: [0, 0, 0, 0, 0, 0],
      estimated_time_to_target_s: 120,
      calibration_active: false,
      calibration_start_temp_c: null,
      calibration_target_temp_c: null,
      calibration_total_seconds: null,
      calibration_progress_pct: null,
    };

    this.seedHistoricalEnergyData(bootNow);
    this.emitSimulatorTelemetry();

    // Run 2.5-second live simulator loop in browser (48 ticks = 120 seconds = 2 minutes)
    if (typeof window !== 'undefined') {
      window.setInterval(() => {
        this.tickSimulator();
      }, 2500);
    }
  }

  private rawTempC = 26.8;
  private coolingStartTempC = 26.8;

  private getChannelMinAutoCycleSeconds(channel: number): number {
    const minSwitch = this.automationConfig.min_switch_seconds ?? 2;
    if (channel === 5 || channel === 6) {
      return Math.max(minSwitch, this.rules.compressor_min_cycle_s ?? 20);
    }
    if (channel === 2) {
      return Math.max(minSwitch, this.rules.fan_min_cycle_s ?? 12);
    }
    return Math.max(4, minSwitch);
  }

  private computeChannelCooldownRemaining(): number[] {
    const now = nowSec();
    const res = [0, 0, 0, 0, 0, 0];
    for (const app of this.appliances.values()) {
      if (app.channel >= 1 && app.channel <= 6) {
        const minCycle = this.getChannelMinAutoCycleSeconds(app.channel);
        const lastTs = app.last_requested ?? 0;
        const elapsed = now - lastTs;
        res[app.channel - 1] = elapsed < minCycle ? Math.ceil(minCycle - elapsed) : 0;
      }
    }
    return res;
  }

  private addEvent(deviceId: string | null, kind: string, message: string, created = nowSec()) {
    this.events.push({
      id: this.nextEventId++,
      device_id: deviceId,
      kind,
      message,
      created,
    });
    if (this.events.length > 300) {
      this.events.shift();
    }
  }

  private seedHistoricalEnergyData(bootNow: number) {
    const daysToSeed = 14;
    let cumulativeKwh = 10.2;
    const startEpoch = bootNow - daysToSeed * 86400;

    for (let d = 0; d < daysToSeed; d++) {
      const dayBase = startEpoch + d * 86400;
      const dailyKwh = 0.42 + (d % 4) * 0.14 + (d % 2 === 0 ? 0.08 : -0.03);
      const samplesPerDay = 6;
      const stepKwh = dailyKwh / samplesPerDay;

      for (let s = 0; s < samplesPerDay; s++) {
        const ts = dayBase + s * (86400 / samplesPerDay);
        cumulativeKwh = Number((cumulativeKwh + stepKwh).toFixed(4));
        const temp = Number((24.5 + Math.sin((s / samplesPerDay) * Math.PI) * 5.0).toFixed(1));
        const fanOn = temp >= 28.0;
        const lightOn = s >= 3;
        const powerW = (lightOn ? 12 : 0) + (fanOn ? 60 : 0) + 4;

        this.telemetryHistory.push({
          id: this.nextTelemetryId++,
          device_id: DEMO_DEVICE_ID,
          sample_id: `seed-${d}-${s}`,
          measured: ts,
          received: ts + 0.2,
          temperature_c: temp,
          humidity_pct: Number((50 + (s % 3) * 4).toFixed(1)),
          pressure_hpa: 1012.5,
          voltage_v: 230.2,
          current_a: Number((powerW / 230.2).toFixed(3)),
          power_w: powerW,
          energy_kwh: cumulativeKwh,
          motion: lightOn,
          door_open: false,
          clock_status: 'reliable',
          device_measured: ts,
          data_source: 'simulation',
          room_id: 'living-room',
        });
      }
    }

    this.simulator.energy_kwh = Number((cumulativeKwh + 0.05).toFixed(4));

    this.addEvent(
      DEMO_DEVICE_ID,
      'device_created',
      'Provisioned ESP32-WROOM-32 miniature smart home controller (living-room)',
      bootNow - 3600
    );
    this.addEvent(
      DEMO_DEVICE_ID,
      'integration_configured',
      'Configured canonical snapshot pipeline v1.0 & 6-channel relay mapping (including Air Conditioner & Washing Machine)',
      bootNow - 1800
    );
  }

  private expireCommands(ts = nowSec()) {
    for (const cmd of this.commands.values()) {
      if (cmd.status === 'pending' && cmd.expires <= ts) {
        cmd.status = 'expired';
        cmd.finished = ts;
        cmd.reason = 'Controller did not confirm command before 30s deadline';
        const app = this.appliances.get(cmd.appliance_id);
        this.addEvent(
          app?.device_id || DEMO_DEVICE_ID,
          'command_expired',
          `${app?.name || 'Appliance'} command ${cmd.id.slice(0, 8)} expired after 30s without ESP32 ACK`,
          ts
        );
      }
    }
  }

  private pendingForAppliance(applianceId: number): Command | null {
    let latest: Command | null = null;
    for (const cmd of this.commands.values()) {
      if (cmd.appliance_id === applianceId && cmd.status === 'pending') {
        if (!latest || cmd.created > latest.created) {
          latest = cmd;
        }
      }
    }
    return latest;
  }

  private computeBudgetTelemetry(): BudgetTelemetry {
    const now = nowSec();
    const tzOffsetSec = 5.5 * 3600;
    const localDate = new Date((now + tzOffsetSec) * 1000);
    const period: 'daily' | 'monthly' = this.rules.budget_period || 'daily';

    let windowStartEpoch: number;
    let windowEndEpoch: number;
    if (period === 'monthly') {
      const startUtcMs = Date.UTC(localDate.getUTCFullYear(), localDate.getUTCMonth(), 1);
      const endUtcMs = Date.UTC(localDate.getUTCFullYear(), localDate.getUTCMonth() + 1, 1);
      windowStartEpoch = startUtcMs / 1000 - tzOffsetSec;
      windowEndEpoch = endUtcMs / 1000 - tzOffsetSec;
    } else {
      const startUtcMs = Date.UTC(
        localDate.getUTCFullYear(),
        localDate.getUTCMonth(),
        localDate.getUTCDate()
      );
      windowStartEpoch = startUtcMs / 1000 - tzOffsetSec;
      windowEndEpoch = windowStartEpoch + 86400;
    }

    const rowsInWindow = this.telemetryHistory.filter(
      (r) => r.measured >= windowStartEpoch && r.measured <= now && r.energy_kwh !== null
    );

    let spentKwh = 0;
    for (let i = 1; i < rowsInWindow.length; i++) {
      const delta = (rowsInWindow[i].energy_kwh ?? 0) - (rowsInWindow[i - 1].energy_kwh ?? 0);
      if (delta > 0) spentKwh += delta;
    }
    if (spentKwh < 0.05) {
      spentKwh = 0.42;
    }

    let activePowerW = 3.5;
    this.simulator.relay_states.forEach((on, idx) => {
      if (on) activePowerW += this.simulator.channel_watts[idx] || 0;
    });
    activePowerW = Number(activePowerW.toFixed(1));

    const shiftableLoadsOn =
      (this.simulator.relay_states[3] ? 1 : 0) + (this.simulator.relay_states[5] ? 1 : 0);
    const acOn = Boolean(this.simulator.relay_states[4]);
    const effectiveProjectedPowerW =
      acOn &&
      shiftableLoadsOn === 0 &&
      ((this.rules.temp_maintenance_enabled ?? true) || this.simulator.calibration_active)
        ? Math.max(75, activePowerW - 1100 + 1100 * 0.04)
        : activePowerW;

    const remainingHours = Math.max(0.25, (windowEndEpoch - now) / 3600);
    const projectedAdditionalKwh =
      period === 'daily'
        ? (effectiveProjectedPowerW / 1000) * Math.min(remainingHours, 8)
        : (effectiveProjectedPowerW / 1000) * Math.min(remainingHours, 120);

    const projectedKwh = Number((spentKwh + projectedAdditionalKwh).toFixed(4));
    const tariff = Math.max(0.5, this.rules.tariff_per_kwh || 8.0);
    const budgetLimitCost = Math.max(
      1,
      this.rules.budget_limit_cost || (period === 'daily' ? 11.5 : 250.0)
    );
    const budgetLimitKwh = Number((budgetLimitCost / tariff).toFixed(4));
    const spentCost = Number((spentKwh * tariff).toFixed(2));
    const projectedCost = Number((projectedKwh * tariff).toFixed(2));

    const utilizationPct = Number(
      Math.min(999, (spentCost / Math.max(0.01, budgetLimitCost)) * 100).toFixed(1)
    );
    const projectedUtilizationPct = Number(
      Math.min(999, (projectedCost / Math.max(0.01, budgetLimitCost)) * 100).toFixed(1)
    );

    const strategy = this.rules.optimization_strategy || 'balanced';
    const proactiveThresholdPct =
      strategy === 'eco_strict' ? 68 : strategy === 'balanced' ? 80 : 92;
    const hardCapThresholdPct =
      strategy === 'eco_strict' ? 88 : strategy === 'balanced' ? 98 : 105;

    let state: BudgetTelemetry['state'] = 'inactive';
    const shedChannels: number[] = [];
    const activeOptimizations: string[] = [];
    let effectiveTempOnC = this.rules.temp_on_threshold_c ?? 28.0;
    let effectiveMotionTimeoutS = this.rules.motion_timeout_seconds ?? 300;

    if (this.rules.budget_enabled) {
      const pressurePct = Math.max(utilizationPct, projectedUtilizationPct);
      if (utilizationPct >= 100 || pressurePct >= hardCapThresholdPct) {
        state = 'budget_exceeded';
        shedChannels.push(6, 5, 4, 3);
        if (strategy !== 'comfort_first') {
          shedChannels.push(2);
        }
        effectiveTempOnC = Number((effectiveTempOnC + 2.5).toFixed(1));
        effectiveMotionTimeoutS = Math.max(30, Math.round(effectiveMotionTimeoutS * 0.4));
        activeOptimizations.push(
          `Hard budget cap reached (${projectedUtilizationPct}% projected): shedding CH6 Washing Machine (500W), CH5 Air Conditioner (1100W), CH4 Aux (25W) & CH3 Porch (9W)${
            strategy !== 'comfort_first' ? ' + CH2 Fan (60W)' : ''
          }`
        );
        activeOptimizations.push(
          `Thermal setpoint shifted to ${effectiveTempOnC} °C; PIR lighting timeout shortened to ${effectiveMotionTimeoutS}s`
        );
      } else if (pressurePct >= proactiveThresholdPct) {
        state = 'optimizing_proactive';
        shedChannels.push(6, 5, 4);
        if (strategy === 'eco_strict') {
          shedChannels.push(3);
        }
        const shift = strategy === 'eco_strict' ? 2.0 : 1.5;
        effectiveTempOnC = Number((effectiveTempOnC + shift).toFixed(1));
        effectiveMotionTimeoutS = Math.max(45, Math.round(effectiveMotionTimeoutS * 0.6));
        activeOptimizations.push(
          `Proactive eco-saving (${projectedUtilizationPct}% projected of ₹${budgetLimitCost} cap): deferring CH6 Washing Machine (500W), substituting CH5 AC (1100W) with Fan, & shedding CH4 Aux Load (25W)`
        );
        activeOptimizations.push(
          `Fan ON threshold raised +${shift.toFixed(1)} °C to ${effectiveTempOnC} °C`
        );
      } else {
        state = 'within_budget';
        activeOptimizations.push(
          `Within ${period} budget (${utilizationPct}% spent, ${projectedUtilizationPct}% projected at ${activePowerW}W active load)`
        );
      }
    }

    return {
      budget_enabled: Boolean(this.rules.budget_enabled),
      budget_period: period,
      budget_limit_cost: budgetLimitCost,
      budget_limit_kwh: budgetLimitKwh,
      tariff_per_kwh: tariff,
      optimization_strategy: strategy,
      spent_kwh: Number(spentKwh.toFixed(4)),
      spent_cost: spentCost,
      projected_kwh: projectedKwh,
      projected_cost: projectedCost,
      utilization_pct: utilizationPct,
      projected_utilization_pct: projectedUtilizationPct,
      active_power_w: activePowerW,
      remaining_hours: Number(remainingHours.toFixed(1)),
      state,
      effective_temp_on_c: effectiveTempOnC,
      effective_motion_timeout_s: effectiveMotionTimeoutS,
      shed_channels: shedChannels,
      active_optimizations: activeOptimizations,
    };
  }

  private enqueueCommand(
    applianceId: number,
    desiredState: boolean,
    requestKey: string | null,
    options: {
      origin: 'manual' | 'automatic';
      snapshotId?: string | null;
      decisionReason?: string | null;
      simulateFailure?: boolean;
    }
  ): Command {
    this.expireCommands();
    const app = this.appliances.get(applianceId);
    if (!app) {
      throw new ApiError(404, 'Appliance not found');
    }

    if (requestKey) {
      for (const cmd of this.commands.values()) {
        if (cmd.request_key === requestKey && cmd.appliance_id === applianceId) {
          return cmd;
        }
      }
    }

    if (options.origin === 'manual' && this.automationConfig.mode === 'automatic') {
      this.automationConfig.mode = 'manual';
      this.automationConfig.revision += 1;
      for (const cmd of this.commands.values()) {
        if (cmd.status === 'pending' && cmd.origin === 'automatic') {
          cmd.status = 'failed';
          cmd.finished = nowSec();
          cmd.reason = 'Superseded by manual override';
        }
      }
      this.addEvent(
        app.device_id,
        'automation_paused_by_manual_override',
        `Manual command on ${app.name} paused automatic mode (revision #${this.automationConfig.revision})`
      );
    }

    const existingPending = this.pendingForAppliance(applianceId);
    if (existingPending) {
      if (existingPending.state === desiredState) {
        return existingPending;
      }
      throw new ApiError(409, 'Conflicting pending command already queued for this appliance');
    }

    const now = nowSec();
    const minSwitch = this.automationConfig.min_switch_seconds ?? 2;
    if (app.last_requested !== null && now - app.last_requested < minSwitch) {
      const waitSec = Math.ceil(minSwitch - (now - app.last_requested));
      throw new ApiError(
        429,
        `Switching guard active (${minSwitch}s minimum interval). Wait ${waitSec}s before toggling ${app.name}.`
      );
    }

    const cmdId = `cmd-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
    const cmd: Command = {
      id: cmdId,
      appliance_id: applianceId,
      user_id: 1,
      state: desiredState,
      status: 'pending',
      created: now,
      expires: now + 30,
      finished: null,
      reason: null,
      origin: options.origin,
      snapshot_id: options.snapshotId ?? null,
      decision_reason: options.decisionReason ?? null,
      request_key: requestKey,
    };

    this.commands.set(cmdId, cmd);
    app.last_requested = now;

    this.addEvent(
      app.device_id,
      'command_queued',
      `Queued ${desiredState ? 'ON' : 'OFF'} for ${app.name} (CH${app.channel}, ${options.origin})`,
      now
    );

    // Simulate ESP32 hardware polling & ACK after ~1.3s if controller is online
    if (this.simulator.online) {
      const shouldFail = Boolean(options.simulateFailure);
      setTimeout(() => {
        const current = this.commands.get(cmdId);
        if (!current || current.status !== 'pending') return;
        const ackTs = nowSec();
        if (shouldFail) {
          current.status = 'failed';
          current.finished = ackTs;
          current.reason = 'Simulated local hardware thermal/safety interlock rejection on relay channel';
          this.addEvent(
            app.device_id,
            'command_failed',
            `ESP32 rejected command for ${app.name}: ${current.reason}`,
            ackTs
          );
        } else {
          current.status = 'acknowledged';
          current.finished = ackTs;
          app.reported = desiredState;
          app.reported_at = ackTs;
          const idx = app.channel - 1;
          if (idx >= 0 && idx < this.simulator.relay_states.length) {
            this.simulator.relay_states[idx] = desiredState;
          }
          this.addEvent(
            app.device_id,
            'command_acknowledged',
            `ESP32 confirmed ${app.name} (CH${app.channel}) is now ${desiredState ? 'ON' : 'OFF'}`,
            ackTs
          );
        }
      }, 1300);
    }

    return cmd;
  }

  private runAlgorithmOnSnapshot(snap: SensorSnapshot) {
    if (this.automationConfig.mode !== 'automatic') return;

    const now = nowSec();
    const budget = this.computeBudgetTelemetry();
    const decisions: Array<{ applianceId: number; state: boolean; reason: string }> = [];

    const lightApp = this.appliances.get(1);
    const fanApp = this.appliances.get(2);
    const porchApp = this.appliances.get(3);
    const auxApp = this.appliances.get(4);
    const acApp = this.appliances.get(5);
    const washerApp = this.appliances.get(6);

    // 1. Budget Optimizer Load Shedding
    if (budget.budget_enabled && !this.simulator.calibration_active) {
      if (budget.shed_channels.includes(6) && washerApp?.reported === true) {
        decisions.push({
          applianceId: 6,
          state: false,
          reason: `Budget Optimizer (${budget.state}): deferring 500W Washing Machine (${budget.projected_utilization_pct}% of ₹${budget.budget_limit_cost} cap)`,
        });
      }
      if (budget.shed_channels.includes(5) && acApp?.reported === true) {
        decisions.push({
          applianceId: 5,
          state: false,
          reason: `Budget Optimizer (${budget.state}): shedding 1100W Air Conditioner (${budget.projected_utilization_pct}% of ₹${budget.budget_limit_cost} cap)`,
        });
      }
      if (budget.shed_channels.includes(4) && auxApp?.reported === true) {
        decisions.push({
          applianceId: 4,
          state: false,
          reason: `Budget Optimizer (${budget.state}): shedding 25W Auxiliary Load (${budget.projected_utilization_pct}% of ₹${budget.budget_limit_cost} cap)`,
        });
      }
      if (budget.shed_channels.includes(3) && porchApp?.reported === true) {
        decisions.push({
          applianceId: 3,
          state: false,
          reason: `Budget Optimizer (${budget.state}): shedding 9W Porch Light`,
        });
      }
      if (budget.shed_channels.includes(2) && fanApp?.reported === true) {
        decisions.push({
          applianceId: 2,
          state: false,
          reason: `Budget Optimizer (${budget.state}): hard budget cap reached; shedding 60W Ceiling Fan`,
        });
      }
    }

    // 2. PIR Motion Lighting Rule (Channel 1)
    if (this.rules.motion_light_enabled && lightApp) {
      if (snap.readings.motion === true && lightApp.reported !== true) {
        decisions.push({
          applianceId: 1,
          state: true,
          reason: 'PIR motion detected in room -> turning Room Light ON',
        });
      } else if (
        snap.readings.motion === false &&
        lightApp.reported === true &&
        now - this.simulator.last_motion_at >= budget.effective_motion_timeout_s
      ) {
        decisions.push({
          applianceId: 1,
          state: false,
          reason: `No motion for ${budget.effective_motion_timeout_s}s -> turning Room Light OFF`,
        });
      }
    }

    // 3. Closed-Loop Target Temperature Maintenance (Staged HVAC: CH2 Ceiling Fan 60W + CH5 Air Conditioner 1100W)
    //    with Anti-Short-Cycle Hardware Protection & Full-Sweep Hysteresis
    const tempC = snap.readings.temperature_c;
    const maintenanceActive = Boolean(this.rules.temp_maintenance_enabled);
    const baseTargetC = this.rules.target_temperature_c ?? 24.0;
    const toleranceC = Math.max(0.4, this.rules.temp_tolerance_c ?? 0.8);
    const budgetTempShift =
      budget.budget_enabled && budget.state === 'budget_exceeded'
        ? 2.0
        : budget.budget_enabled && budget.state === 'optimizing_proactive'
          ? 1.0
          : 0;
    const effectiveTargetC = Number((baseTargetC + budgetTempShift).toFixed(1));

    const canAutoSwitch = (applianceId: number, desiredState: boolean): boolean => {
      const app = this.appliances.get(applianceId);
      if (!app || app.reported === desiredState) return false;
      const minCycle = this.getChannelMinAutoCycleSeconds(app.channel);
      const lastTs = app.last_requested ?? 0;
      return now - lastTs >= minCycle;
    };

    if (maintenanceActive && tempC !== null) {
      const upperDeadband = Number((effectiveTargetC + toleranceC).toFixed(1));
      const lowerDeadband = Number((effectiveTargetC - toleranceC).toFixed(1));
      const fanEngageC = effectiveTargetC;
      const acCutOffC = effectiveTargetC;

      // Stage 1: CH2 Ceiling Fan (60W) — Continuous Low-Power Circulation Hold
      if (fanApp && !budget.shed_channels.includes(2)) {
        if (tempC > fanEngageC && fanApp.reported !== true && canAutoSwitch(2, true)) {
          decisions.push({
            applianceId: 2,
            state: true,
            reason: `Stage 1 Thermal Hold (${effectiveTargetC}°C ± ${toleranceC}°C): Room at ${tempC.toFixed(1)}°C > ${fanEngageC}°C — Ceiling Fan ON for continuous air circulation`,
          });
        } else if (tempC <= lowerDeadband && fanApp.reported === true && canAutoSwitch(2, false)) {
          decisions.push({
            applianceId: 2,
            state: false,
            reason: `Stage 1 Thermal Hold (${effectiveTargetC}°C ± ${toleranceC}°C): Room cooled to ${tempC.toFixed(1)}°C <= ${lowerDeadband}°C lower deadband — Ceiling Fan OFF`,
          });
        }
      }

      // Stage 2: CH5 Air Conditioner (1100W Compressor) — Full-Sweep Hysteresis + Anti-Short-Cycle Guard
      if (acApp && !budget.shed_channels.includes(5)) {
        if (tempC >= upperDeadband && acApp.reported !== true && canAutoSwitch(5, true)) {
          decisions.push({
            applianceId: 5,
            state: true,
            reason: `Stage 2 Compressor Cooling (${effectiveTargetC}°C ± ${toleranceC}°C): Room reached ${tempC.toFixed(1)}°C >= ${upperDeadband}°C upper deadband — Air Conditioner ON (cools to ${acCutOffC}°C, ${this.rules.compressor_min_cycle_s ?? 20}s anti-short-cycle lock)`,
          });
        } else if (tempC <= acCutOffC && acApp.reported === true && canAutoSwitch(5, false)) {
          decisions.push({
            applianceId: 5,
            state: false,
            reason: `Stage 2 Compressor Rest (${effectiveTargetC}°C ± ${toleranceC}°C): Sub-cooled to ${tempC.toFixed(1)}°C <= ${acCutOffC}°C — Air Conditioner OFF while Ceiling Fan (60W) holds comfort band`,
          });
        }
      }
    } else if (this.rules.temp_fan_enabled && tempC !== null) {
      if (
        !budget.shed_channels.includes(2) &&
        tempC >= budget.effective_temp_on_c &&
        fanApp?.reported !== true &&
        canAutoSwitch(2, true)
      ) {
        decisions.push({
          applianceId: 2,
          state: true,
          reason: `BME280 temperature ${tempC.toFixed(1)} °C >= ${budget.effective_temp_on_c.toFixed(1)} °C threshold -> turning Ceiling Fan ON`,
        });
      } else if (tempC <= this.rules.temp_off_threshold_c && fanApp?.reported === true && canAutoSwitch(2, false)) {
        decisions.push({
          applianceId: 2,
          state: false,
          reason: `BME280 temperature ${tempC.toFixed(1)} °C <= ${this.rules.temp_off_threshold_c.toFixed(1)} °C -> turning Ceiling Fan OFF`,
        });
      }

      if (acApp && !budget.shed_channels.includes(5)) {
        if (tempC >= 30.0 && acApp.reported !== true && budget.state === 'within_budget' && canAutoSwitch(5, true)) {
          decisions.push({
            applianceId: 5,
            state: true,
            reason: `High heat ${tempC.toFixed(1)} °C >= 30.0 °C within budget cap -> turning Air Conditioner ON`,
          });
        } else if (tempC <= 26.0 && acApp.reported === true && canAutoSwitch(5, false)) {
          decisions.push({
            applianceId: 5,
            state: false,
            reason: `Room cooled to ${tempC.toFixed(1)} °C <= 26.0 °C -> turning Air Conditioner OFF`,
          });
        }
      }
    }

    const allowedDecisions = decisions.filter((d) =>
      this.automationConfig.allowed_appliance_ids.includes(d.applianceId)
    );

    const queuedSummaries: string[] = [];
    for (const d of allowedDecisions) {
      const app = this.appliances.get(d.applianceId);
      if (!app) continue;
      if (this.pendingForAppliance(d.applianceId)) continue;
      if (!canAutoSwitch(d.applianceId, d.state)) {
        continue;
      }
      try {
        this.enqueueCommand(d.applianceId, d.state, `auto-${snap.snapshot_id}-${d.applianceId}`, {
          origin: 'automatic',
          snapshotId: snap.snapshot_id,
          decisionReason: d.reason,
        });
        queuedSummaries.push(`CH${app.channel} ${app.name} -> ${d.state ? 'ON' : 'OFF'} (${d.reason})`);
      } catch {
        // ignore guard collision
      }
    }

    if (queuedSummaries.length > 0 || this.automationRuns.length === 0) {
      const cmdIds = Array.from(this.commands.values())
        .filter((c) => c.snapshot_id === snap.snapshot_id)
        .map((c) => c.id);
      this.automationRuns.unshift({
        id: `run-${this.nextRunId++}`,
        device_id: DEMO_DEVICE_ID,
        snapshot_id: snap.snapshot_id,
        revision: this.automationConfig.revision,
        adapter: this.automationConfig.adapter,
        status: queuedSummaries.length > 0 ? 'completed' : 'skipped',
        detail:
          queuedSummaries.length > 0
            ? `Queued ${queuedSummaries.length} action(s): ${queuedSummaries.join('; ')}`
            : `Evaluated snapshot (${tempC?.toFixed(1)} °C, motion=${snap.readings.motion}); all channels match desired policy`,
        created: now,
        started: now,
        finished: now,
        output: {
          schema_version: '1.0',
          snapshot_id: snap.snapshot_id,
          actions: allowedDecisions.map((d) => ({
            appliance_id: d.applianceId,
            action: d.state ? 'ON' : 'OFF',
            reason: d.reason,
          })),
        },
        command_ids: cmdIds,
      });
      if (this.automationRuns.length > 60) {
        this.automationRuns.pop();
      }
    }
  }

  private emitSimulatorTelemetry() {
    this.expireCommands();
    if (!this.simulator.online) return;

    const ts = nowSec();
    this.device.last_seen = ts;

    let activePowerW = 3.5;
    this.simulator.relay_states.forEach((on, idx) => {
      if (on) activePowerW += this.simulator.channel_watts[idx] || 0;
    });
    activePowerW = Number(activePowerW.toFixed(1));
    const currentA = Number((activePowerW / this.simulator.voltage_v).toFixed(3));
    const deltaKwh = (activePowerW / 1000) * (2 / 3600);
    this.simulator.energy_kwh = Number((this.simulator.energy_kwh + deltaKwh).toFixed(5));

    const row: TelemetryRow = {
      id: this.nextTelemetryId++,
      device_id: DEMO_DEVICE_ID,
      sample_id: `sim-${Date.now()}`,
      measured: ts,
      received: ts,
      temperature_c: Number(this.simulator.temperature_c.toFixed(1)),
      humidity_pct: Number(this.simulator.humidity_pct.toFixed(1)),
      pressure_hpa: Number(this.simulator.pressure_hpa.toFixed(1)),
      voltage_v: Number(this.simulator.voltage_v.toFixed(1)),
      current_a: currentA,
      power_w: activePowerW,
      energy_kwh: this.simulator.energy_kwh,
      motion: this.simulator.motion,
      door_open: this.simulator.door_open,
      clock_status: this.simulator.clock_status,
      device_measured: ts,
      data_source: this.device.data_source,
      room_id: this.device.room_id,
    };

    this.telemetryHistory.push(row);
    if (this.telemetryHistory.length > 600) {
      this.telemetryHistory.shift();
    }

    const snapId = `snap-${row.id}-${Date.now().toString(36)}`;
    const snapshot: SensorSnapshot = {
      schema_version: '1.0',
      snapshot_id: snapId,
      reading_id: String(row.id),
      device_id: DEMO_DEVICE_ID,
      room_id: this.device.room_id,
      measured_at: isoUtc(ts),
      received_at: isoUtc(ts)!,
      effective_at: isoUtc(ts)!,
      clock_status: this.simulator.clock_status,
      timestamp_basis: this.simulator.clock_status === 'reliable' ? 'device' : 'backend_receipt',
      source: this.device.data_source,
      readings: {
        temperature_c: row.temperature_c,
        humidity_pct: row.humidity_pct,
        pressure_hpa: row.pressure_hpa,
        motion: row.motion,
        door_open: row.door_open,
      },
      energy: {
        voltage_v: row.voltage_v,
        current_a: row.current_a,
        power_w: row.power_w,
        energy_kwh: row.energy_kwh,
      },
      appliances: Array.from(this.appliances.values()).map((a) => {
        const pending = this.pendingForAppliance(a.id);
        return {
          appliance_id: a.id,
          channel: a.channel,
          name: a.name,
          reported_state: a.reported,
          reported_at: isoUtc(a.reported_at),
          requested_state: pending ? pending.state : null,
          pending_command_id: pending ? pending.id : null,
        };
      }),
    };

    this.snapshots.set(snapId, snapshot);
    this.latestSnapshotId = snapId;

    this.runAlgorithmOnSnapshot(snapshot);
  }

  private tickSimulator() {
    this.expireCommands();
    this.simulator.channel_cooldown_remaining_s = this.computeChannelCooldownRemaining();
    if (!this.simulator.running || !this.simulator.online) return;
    // Slight natural micro-drift on voltage
    const jitter = (Math.random() - 0.5) * 0.2;
    this.simulator.voltage_v = Number(Math.min(234, Math.max(227, 230.4 + jitter)).toFixed(1));

    // Dynamic Room Thermal Physics with First-Order Thermal Inertia:
    // Responsive to CH5 Air Conditioner (1100W) & CH2 Ceiling Fan (60W) without rapid oscillation
    if (this.simulator.thermal_simulation_enabled !== false) {
      const acOn = Boolean(this.simulator.relay_states[4]); // CH5 Air Conditioner
      const fanOn = Boolean(this.simulator.relay_states[1]); // CH2 Ceiling Fan
      const washerOn = Boolean(this.simulator.relay_states[5]); // CH6 Washing Machine
      const auxOn = Boolean(this.simulator.relay_states[3]); // CH4 Aux Load
      const ambientC = this.simulator.ambient_temperature_c ?? 31.5;
      const rawCurrentC = this.rawTempC ?? this.simulator.temperature_c;
      const targetC = this.simulator.calibration_active
        ? (this.simulator.calibration_target_temp_c ?? this.rules.target_temperature_c ?? 24.0)
        : (this.rules.target_temperature_c ?? 24.0);
      const toleranceC = Math.max(0.4, this.rules.temp_tolerance_c ?? 0.8);
      const acCutOffC = targetC;

      // If calibration was active but the user manually switched OFF both AC and Fan while room is above target, cancel calibration
      if (this.simulator.calibration_active && !acOn && !fanOn && rawCurrentC > targetC + 0.15) {
        this.simulator.calibration_active = false;
        this.simulator.calibration_progress_pct = null;
      }

      if (acOn) {
        if (
          !this.coolingStartTempC ||
          this.coolingStartTempC <= acCutOffC + 0.3 ||
          rawCurrentC > this.coolingStartTempC
        ) {
          this.coolingStartTempC = Math.max(rawCurrentC, targetC + toleranceC);
        }
      } else if (!this.simulator.calibration_active) {
        this.coolingStartTempC = 0;
      }

      const startRefC =
        this.simulator.calibration_active && this.simulator.calibration_start_temp_c !== null && this.simulator.calibration_start_temp_c !== undefined
          ? this.simulator.calibration_start_temp_c
          : this.coolingStartTempC || Math.max(rawCurrentC, targetC + 2.8);
      const totalCoolingSpanC = Math.max(1.2, Math.abs(startRefC - acCutOffC));
      const totalCalibrationSec =
        this.simulator.calibration_active && this.simulator.calibration_total_seconds
          ? this.simulator.calibration_total_seconds
          : 120;
      const ticksForSweep = Math.max(16, Math.round(totalCalibrationSec / 2.5));

      let targetDeltaC = 0;
      if (this.simulator.calibration_active && (acOn || fanOn || rawCurrentC < targetC)) {
        const diffToTarget = targetC - rawCurrentC;
        if (Math.abs(diffToTarget) <= 0.12) {
          targetDeltaC = diffToTarget;
        } else if (diffToTarget < 0) {
          const stageFactor = acOn && fanOn ? 1.0 : acOn ? 0.85 : 0.35;
          targetDeltaC = -(totalCoolingSpanC / ticksForSweep) * stageFactor;
        } else {
          targetDeltaC = totalCoolingSpanC / ticksForSweep;
        }
      } else if (acOn && fanOn) {
        targetDeltaC = -(totalCoolingSpanC / 46);
      } else if (acOn) {
        targetDeltaC = -(totalCoolingSpanC / 54);
      } else if (fanOn) {
        if (rawCurrentC > targetC + 1.5) {
          targetDeltaC = -0.045;
        } else if (rawCurrentC < ambientC - 0.3) {
          targetDeltaC = this.simulator.door_open ? 0.045 : 0.024;
        }
      } else {
        const diffToAmbient = ambientC - rawCurrentC;
        const doorFactor = this.simulator.door_open ? 1.7 : 1.0;
        if (Math.abs(diffToAmbient) > 0.15) {
          const baseDrift =
            diffToAmbient > 0
              ? Math.min(0.055, diffToAmbient * 0.007 + 0.022)
              : Math.max(-0.05, diffToAmbient * 0.007 - 0.018);
          targetDeltaC = baseDrift * doorFactor;
        }
      }

      if (!this.simulator.calibration_active) {
        if (washerOn) targetDeltaC += 0.008;
        if (auxOn) targetDeltaC += 0.004;
      }

      const prevRate = this.simulator.thermal_rate_c_per_tick || 0;
      const smoothedDeltaC = this.simulator.calibration_active
        ? prevRate * 0.15 + targetDeltaC * 0.85
        : prevRate * 0.25 + targetDeltaC * 0.75;

      let nextRawTemp = Math.min(42.0, Math.max(16.0, rawCurrentC + smoothedDeltaC));

      if (this.simulator.calibration_active) {
        const startT = this.simulator.calibration_start_temp_c ?? nextRawTemp;
        const crossedTarget =
          (startT >= targetC && nextRawTemp <= targetC + 0.08) ||
          (startT <= targetC && nextRawTemp >= targetC - 0.08);
        if (crossedTarget) {
          nextRawTemp = targetC;
          this.simulator.calibration_active = false;
          this.simulator.calibration_progress_pct = 100;
          this.simulator.estimated_time_to_target_s = 0;
          this.simulator.thermal_rate_c_per_tick = 0;
          this.simulator.relay_states[4] = false;
          this.simulator.relay_states[1] = true;
          const acApp = this.appliances.get(5);
          const fanApp = this.appliances.get(2);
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
          this.addEvent(
            DEMO_DEVICE_ID,
            'automation_decision',
            `Physics Temperature Calibration complete: Room reached target ${targetC.toFixed(1)}°C — CH5 Air Conditioner (1100W) resting; CH2 Ceiling Fan (60W) holding setpoint`,
            now
          );
        } else {
          const totalSpan = Math.max(0.2, Math.abs(startT - targetC));
          const covered = Math.max(0, totalSpan - Math.abs(nextRawTemp - targetC));
          this.simulator.calibration_progress_pct = Math.min(
            99,
            Math.max(1, Math.round((covered / totalSpan) * 100))
          );
          const remC = Math.abs(nextRawTemp - targetC);
          this.simulator.estimated_time_to_target_s = Math.max(
            2,
            Math.round((remC / Math.max(0.01, Math.abs(smoothedDeltaC))) * 2.5)
          );
          this.simulator.thermal_rate_c_per_tick = Number(smoothedDeltaC.toFixed(3));
        }
      } else {
        this.simulator.thermal_rate_c_per_tick = Number(smoothedDeltaC.toFixed(3));
        if (nextRawTemp > targetC && smoothedDeltaC < -0.005) {
          const remainingToTargetC = Math.max(0, nextRawTemp - acCutOffC);
          this.simulator.estimated_time_to_target_s = Math.max(
            2,
            Math.round((remainingToTargetC / Math.abs(smoothedDeltaC)) * 2.5)
          );
        } else if (Math.abs(nextRawTemp - targetC) <= toleranceC) {
          this.simulator.estimated_time_to_target_s = 0;
        } else {
          this.simulator.estimated_time_to_target_s = null;
        }
      }

      this.rawTempC = Number(nextRawTemp.toFixed(3));
      this.simulator.temperature_c = Number(nextRawTemp.toFixed(1));

      const targetHumidity = acOn ? 46.0 : 55.0;
      const humDelta = (targetHumidity - this.simulator.humidity_pct) * 0.06;
      this.simulator.humidity_pct = Number(
        Math.min(85, Math.max(30, this.simulator.humidity_pct + humDelta)).toFixed(1)
      );
    } else {
      this.simulator.thermal_rate_c_per_tick = 0;
      this.simulator.estimated_time_to_target_s = null;
    }

    this.emitSimulatorTelemetry();
  }

  async handleRequest<T>(path: string, options: RequestInit = {}, token: string | null = null): Promise<T> {
    const url = new URL(path, 'http://localhost');
    const pathname = url.pathname;
    const method = (options.method || 'GET').toUpperCase();
    const body = options.body ? JSON.parse(String(options.body)) : {};

    // 1. Health
    if (pathname === '/health') {
      return {
        status: 'ok',
        transport: 'http-polling',
        hardware: 'esp32-wroom-32',
      } as unknown as T;
    }

    // 2. Auth Login
    if (pathname === '/api/auth/login' && method === 'POST') {
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const valid =
        (username === 'demo' && password === 'smart-home-demo-2026') ||
        (username === 'student1' && password === 'review2-showcase-2026') ||
        (username === 'admin' && password === 'smarthome123') ||
        (username === 'reviewer' && password === 'review2025');

      if (!valid) {
        throw new ApiError(401, 'Invalid username or password. Use demo / smart-home-demo-2026.');
      }

      const session: LoginResponse = {
        access_token: `local-session-${Date.now().toString(36)}`,
        token_type: 'bearer',
        expires_in: 8 * 3600,
      };
      return session as unknown as T;
    }

    // 3. Auth Logout
    if (pathname === '/api/auth/logout' && method === 'POST') {
      return { status: 'logged_out' } as unknown as T;
    }

    // Require token for protected routes
    if (!token) {
      throw new ApiError(401, 'Authentication required');
    }

    // 4. Devices
    if (pathname === '/api/devices' && method === 'GET') {
      const now = nowSec();
      const all = [this.device, ...this.extraDevices].map((d) => ({
        id: d.id,
        name: d.name,
        online: d.id === DEMO_DEVICE_ID ? this.simulator.online && d.last_seen !== null && now - d.last_seen <= 30 : false,
        last_seen: d.last_seen,
        room_id: d.room_id,
        data_source: d.data_source,
      }));
      return all as unknown as T;
    }

    if (pathname === '/api/devices' && method === 'POST') {
      const newId = `esp32-${String(body.room_id || 'room').toLowerCase()}-${Date.now().toString(36).slice(-4)}`;
      const devToken = `esp32_tok_${Math.random().toString(36).slice(2, 14)}${Math.random().toString(36).slice(2, 10)}`;
      this.extraDevices.push({
        id: newId,
        name: body.name || 'ESP32 Controller',
        last_seen: null,
        room_id: body.room_id || 'bedroom-2',
        data_source: body.data_source || 'hardware',
      });
      this.addEvent(newId, 'device_created', `Provisioned controller "${body.name}" (${newId})`);
      return {
        id: newId,
        device_token: devToken,
        note: 'Store this token in ESP32 firmware; it is hashed at rest and shown only once.',
      } as unknown as T;
    }

    const rotateMatch = pathname.match(/^\/api\/devices\/([^/]+)\/rotate-token$/);
    if (rotateMatch && method === 'POST') {
      const devId = decodeURIComponent(rotateMatch[1]);
      const devToken = `esp32_rot_${Math.random().toString(36).slice(2, 14)}${Math.random().toString(36).slice(2, 10)}`;
      this.addEvent(devId, 'token_rotated', `Rotated ESP32 bearer token for ${devId}`);
      return { id: devId, device_token: devToken } as unknown as T;
    }

    const integrationMatch = pathname.match(/^\/api\/devices\/([^/]+)\/integration$/);
    if (integrationMatch && method === 'POST') {
      const devId = decodeURIComponent(integrationMatch[1]);
      if (devId === DEMO_DEVICE_ID) {
        this.device.room_id = body.room_id || this.device.room_id;
        this.device.data_source = body.data_source || this.device.data_source;
      }
      this.addEvent(
        devId,
        'integration_configured',
        `Updated room_id="${body.room_id}", data_source="${body.data_source}"`
      );
      return {
        device_id: devId,
        room_id: this.device.room_id,
        data_source: this.device.data_source,
        mode: this.automationConfig.mode,
      } as unknown as T;
    }

    // 5. Appliances
    if (pathname === '/api/appliances' && method === 'GET') {
      this.expireCommands();
      const list: Appliance[] = Array.from(this.appliances.values()).map((a) => {
        const p = this.pendingForAppliance(a.id);
        return {
          id: a.id,
          device_id: a.device_id,
          channel: a.channel,
          name: a.name,
          reported: a.reported,
          reported_at: a.reported_at,
          last_requested: a.last_requested,
          pending_command: p,
        };
      });
      return list as unknown as T;
    }

    const renameMatch = pathname.match(/^\/api\/appliances\/(\d+)\/metadata$/);
    if (renameMatch && method === 'POST') {
      const appId = Number(renameMatch[1]);
      const app = this.appliances.get(appId);
      if (!app) throw new ApiError(404, 'Appliance not found');
      app.name = String(body.name || app.name).trim();
      const p = this.pendingForAppliance(app.id);
      return {
        id: app.id,
        device_id: app.device_id,
        channel: app.channel,
        name: app.name,
        reported: app.reported,
        reported_at: app.reported_at,
        last_requested: app.last_requested,
        pending_command: p,
      } as unknown as T;
    }

    // 6. Snapshots
    const snapMatch = pathname.match(/^\/api\/devices\/([^/]+)\/snapshot$/);
    if (snapMatch && method === 'GET') {
      if (!this.latestSnapshotId) {
        this.emitSimulatorTelemetry();
      }
      return this.snapshots.get(this.latestSnapshotId!) as unknown as T;
    }

    const snapByIdMatch = pathname.match(/^\/api\/snapshots\/([^/]+)$/);
    if (snapByIdMatch && method === 'GET') {
      const snapId = decodeURIComponent(snapByIdMatch[1]);
      const snap = this.snapshots.get(snapId) || this.snapshots.get(this.latestSnapshotId!);
      if (!snap) throw new ApiError(404, 'Snapshot not found');
      return snap as unknown as T;
    }

    // 7. Automation Config & Runs
    const autoMatch = pathname.match(/^\/api\/devices\/([^/]+)\/automation$/);
    if (autoMatch && method === 'GET') {
      const resp: AutomationConfigResponse = {
        ...this.automationConfig,
        rules: this.rules,
        budget_telemetry: this.computeBudgetTelemetry(),
      };
      return resp as unknown as T;
    }

    if (autoMatch && method === 'POST') {
      const payload = body as AutomationConfigPayload;
      this.automationConfig.mode = payload.mode;
      if (payload.allowed_appliance_ids) {
        this.automationConfig.allowed_appliance_ids = payload.allowed_appliance_ids;
      }
      this.automationConfig.max_age_seconds = payload.max_age_seconds ?? 30;
      this.automationConfig.min_switch_seconds = payload.min_switch_seconds ?? 2;
      this.automationConfig.allow_unreliable_clock = payload.allow_unreliable_clock ?? false;
      this.automationConfig.adapter = payload.adapter || this.automationConfig.adapter;
      this.automationConfig.revision += 1;

      if (payload.rules) {
        this.rules = {
          ...this.rules,
          ...payload.rules,
        };
      }

      this.addEvent(
        DEMO_DEVICE_ID,
        'automation_configured',
        `Automation set to ${this.automationConfig.mode.toUpperCase()} (revision #${this.automationConfig.revision}, budget=${
          this.rules.budget_enabled ? `₹${this.rules.budget_limit_cost}/${this.rules.budget_period}` : 'OFF'
        })`
      );

      this.emitSimulatorTelemetry();

      const resp: AutomationConfigResponse = {
        ...this.automationConfig,
        rules: this.rules,
        budget_telemetry: this.computeBudgetTelemetry(),
      };
      return resp as unknown as T;
    }

    const autoRunsMatch = pathname.match(/^\/api\/devices\/([^/]+)\/automation\/runs$/);
    if (autoRunsMatch && method === 'GET') {
      const limit = Number(url.searchParams.get('limit') || 50);
      return this.automationRuns.slice(0, limit) as unknown as T;
    }

    // 8. Commands
    const cmdAppMatch = pathname.match(/^\/api\/appliances\/(\d+)\/commands$/);
    if (cmdAppMatch && method === 'POST') {
      const appId = Number(cmdAppMatch[1]);
      if (typeof body.state !== 'boolean') {
        throw new ApiError(422, 'state must be a strict boolean (true or false)');
      }
      const headers = (options.headers as Record<string, string>) || {};
      const reqKey = headers['Idempotency-Key'] || headers['idempotency-key'] || null;
      const cmd = this.enqueueCommand(appId, body.state, reqKey, { origin: 'manual' });
      return cmd as unknown as T;
    }

    const cmdIdMatch = pathname.match(/^\/api\/commands\/([^/]+)$/);
    if (cmdIdMatch && method === 'GET') {
      this.expireCommands();
      const cmd = this.commands.get(decodeURIComponent(cmdIdMatch[1]));
      if (!cmd) throw new ApiError(404, 'Command not found');
      return cmd as unknown as T;
    }

    if (pathname === '/api/commands' && method === 'GET') {
      this.expireCommands();
      const limit = Number(url.searchParams.get('limit') || 100);
      const list = Array.from(this.commands.values())
        .sort((a, b) => b.created - a.created)
        .slice(0, limit);
      return list as unknown as T;
    }

    // 9. Telemetry & Events
    if (pathname === '/api/telemetry' && method === 'GET') {
      const limit = Number(url.searchParams.get('limit') || 100);
      return [...this.telemetryHistory].reverse().slice(0, limit) as unknown as T;
    }

    if (pathname === '/api/events' && method === 'GET') {
      const limit = Number(url.searchParams.get('limit') || 100);
      return [...this.events].reverse().slice(0, limit) as unknown as T;
    }

    // 10. Energy Summary
    if (pathname === '/api/energy/summary' && method === 'GET') {
      const startStr = url.searchParams.get('start') || '';
      const endStr = url.searchParams.get('end') || '';
      const period = (url.searchParams.get('period') || 'daily') as 'daily' | 'monthly';
      const tariff = Number(url.searchParams.get('tariff') || 8);
      const tz = url.searchParams.get('tz') || 'Asia/Kolkata';

      return this.computeEnergySummary(startStr, endStr, period, tariff, tz) as unknown as T;
    }

    // 11. Simulator State, Configure & Review II Scenarios
    if (pathname === '/api/simulator/state' && method === 'GET') {
      this.simulator.channel_cooldown_remaining_s = this.computeChannelCooldownRemaining();
      return { ...this.simulator } as unknown as T;
    }

    if (pathname === '/api/simulator/configure' && method === 'POST') {
      const prevMotion = this.simulator.motion;
      this.simulator = {
        ...this.simulator,
        ...body,
      };
      if (typeof body.temperature_c === 'number') {
        this.rawTempC = Number(body.temperature_c);
        this.coolingStartTempC = Number(body.temperature_c);
        this.simulator.thermal_rate_c_per_tick = 0;
        // Clear previous thermal anti-short-cycle timestamps when user explicitly injects a test temperature
        const fan = this.appliances.get(2);
        const ac = this.appliances.get(5);
        if (fan) {
          fan.last_requested = nowSec() - 60;
          fan.reported_at = nowSec() - 60;
        }
        if (ac) {
          ac.last_requested = nowSec() - 60;
          ac.reported_at = nowSec() - 60;
        }
      }
      if (this.simulator.motion && !prevMotion) {
        this.simulator.last_motion_at = nowSec();
      }
      if (this.simulator.online) {
        this.device.last_seen = nowSec();
        this.emitSimulatorTelemetry();
      } else {
        this.device.last_seen = nowSec() - 45;
      }
      this.simulator.channel_cooldown_remaining_s = this.computeChannelCooldownRemaining();
      return { ...this.simulator } as unknown as T;
    }

    if (pathname === '/api/simulator/calibrate-temperature' && method === 'POST') {
      const now = nowSec();
      const targetC =
        typeof body.target_temperature_c === 'number' &&
        body.target_temperature_c >= 18 &&
        body.target_temperature_c <= 30
          ? Number(body.target_temperature_c.toFixed(1))
          : Number((this.rules.target_temperature_c ?? 24.0).toFixed(1));

      this.rules.target_temperature_c = targetC;
      this.rules.temp_maintenance_enabled = true;
      this.automationConfig.mode = 'automatic';
      this.automationConfig.revision += 1;
      if (!this.automationConfig.allowed_appliance_ids.includes(2)) {
        this.automationConfig.allowed_appliance_ids.push(2);
      }
      if (!this.automationConfig.allowed_appliance_ids.includes(5)) {
        this.automationConfig.allowed_appliance_ids.push(5);
      }

      this.simulator.online = true;
      this.simulator.thermal_simulation_enabled = true;
      this.device.last_seen = now;

      let startTempC =
        typeof body.start_temperature_c === 'number'
          ? Number(body.start_temperature_c.toFixed(1))
          : Number((this.rawTempC ?? this.simulator.temperature_c).toFixed(1));

      if (Math.abs(startTempC - targetC) < 0.35) {
        startTempC = Number(Math.min(34.0, targetC + 4.0).toFixed(1));
      }

      const deltaC = Math.abs(startTempC - targetC);
      const calibrationSec = Math.min(120, Math.max(45, Math.round(deltaC * 28)));

      this.simulator.temperature_c = startTempC;
      this.rawTempC = startTempC;
      this.coolingStartTempC = startTempC;
      this.simulator.calibration_active = true;
      this.simulator.calibration_start_temp_c = startTempC;
      this.simulator.calibration_target_temp_c = targetC;
      this.simulator.calibration_total_seconds = calibrationSec;
      this.simulator.estimated_time_to_target_s = calibrationSec;
      this.simulator.calibration_progress_pct = 2;
      this.simulator.thermal_rate_c_per_tick = Number(
        ((targetC - startTempC) / Math.max(16, Math.round(calibrationSec / 2.5))).toFixed(3)
      );

      const needsCooling = startTempC > targetC;
      this.simulator.relay_states[1] = needsCooling; // CH2 Ceiling Fan (60W)
      this.simulator.relay_states[4] = needsCooling; // CH5 Air Conditioner (1100W)

      for (const cmd of this.commands.values()) {
        if ((cmd.appliance_id === 2 || cmd.appliance_id === 5) && cmd.status === 'pending') {
          cmd.status = 'acknowledged';
          cmd.finished = now;
        }
      }

      const fanApp = this.appliances.get(2);
      const acApp = this.appliances.get(5);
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

      this.addEvent(
        DEMO_DEVICE_ID,
        'automation_decision',
        `Physics Temperature Calibration started: ${startTempC.toFixed(1)}°C → ${targetC.toFixed(1)}°C (${
          needsCooling ? 'CH5 Air Conditioner 1100W + CH2 Ceiling Fan 60W ON' : 'Passive thermal drift'
        }, est. ${calibrationSec}s / ~${(calibrationSec / 60).toFixed(1)} min)`,
        now
      );

      this.emitSimulatorTelemetry();
      this.simulator.channel_cooldown_remaining_s = this.computeChannelCooldownRemaining();
      return {
        ...this.simulator,
        message: `Calibrating room from ${startTempC.toFixed(1)}°C to ${targetC.toFixed(1)}°C in ~${calibrationSec}s (${(
          calibrationSec / 60
        ).toFixed(1)} mins) using 2-Stage HVAC thermal physics.`,
      } as unknown as T;
    }

    if (pathname === '/api/simulator/scenario' && method === 'POST') {
      return this.runDemoScenario(body.scenario, body.submode) as unknown as T;
    }

    throw new ApiError(404, `Endpoint not found: ${pathname}`);
  }

  private computeEnergySummary(
    startStr: string,
    endStr: string,
    period: 'daily' | 'monthly',
    tariff: number,
    timezone: string
  ): EnergySummary {
    const startMs = Date.parse(`${startStr}T00:00:00Z`);
    const endMs = Date.parse(`${endStr}T00:00:00Z`);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      throw new ApiError(422, 'Invalid date range: end date must be after start date.');
    }

    const buckets: EnergyBucket[] = [];
    const cursor = new Date(startMs);
    const endDate = new Date(endMs);

    while (cursor < endDate) {
      const y = cursor.getUTCFullYear();
      const m = String(cursor.getUTCMonth() + 1).padStart(2, '0');
      const d = String(cursor.getUTCDate()).padStart(2, '0');
      const label = period === 'monthly' ? `${y}-${m}` : `${y}-${m}-${d}`;
      if (!buckets.some((b) => b.period === label)) {
        buckets.push({
          period: label,
          energy_kwh: 0,
          estimated_cost: 0,
          coverage_seconds: 0,
          has_data: false,
        });
      }
      if (period === 'monthly') {
        cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1);
      } else {
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
    }

    const sorted = [...this.telemetryHistory].sort((a, b) => a.measured - b.measured);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      if (prev.energy_kwh === null || curr.energy_kwh === null) continue;
      const deltaKwh = curr.energy_kwh - prev.energy_kwh;
      const dt = curr.measured - prev.measured;
      if (deltaKwh < 0 || dt <= 0 || dt > 86400) continue;

      const sampleDate = new Date((curr.measured + 5.5 * 3600) * 1000);
      const y = sampleDate.getUTCFullYear();
      const m = String(sampleDate.getUTCMonth() + 1).padStart(2, '0');
      const d = String(sampleDate.getUTCDate()).padStart(2, '0');
      const label = period === 'monthly' ? `${y}-${m}` : `${y}-${m}-${d}`;

      const bucket = buckets.find((b) => b.period === label);
      if (bucket) {
        bucket.energy_kwh = Number((bucket.energy_kwh + deltaKwh).toFixed(4));
        bucket.coverage_seconds = Math.min(
          period === 'monthly' ? 30 * 86400 : 86400,
          bucket.coverage_seconds + dt
        );
        bucket.has_data = true;
      }
    }

    let totalKwh = 0;
    for (const b of buckets) {
      b.estimated_cost = Number((b.energy_kwh * tariff).toFixed(2));
      totalKwh += b.energy_kwh;
    }
    totalKwh = Number(totalKwh.toFixed(4));

    return {
      device_id: DEMO_DEVICE_ID,
      meter_scope: 'whole controller meter, not per appliance',
      method: 'Cumulative meter deltas; uniform allocation between samples.',
      timezone,
      start: startStr,
      end_exclusive: endStr,
      tariff_per_kwh: tariff,
      cost_unit: 'INR',
      total_energy_kwh: totalKwh,
      data_sources: [this.device.data_source],
      meter_reset_intervals_excluded: 0,
      source_change_intervals_excluded: 0,
      buckets,
      savings: null,
      savings_note: 'No comparison baseline is configured; savings are not calculated.',
    };
  }

  private runDemoScenario(scenario: string, submode?: string) {
    const now = nowSec();

    if (scenario === 'motion_lighting') {
      this.simulator.online = true;
      this.device.last_seen = now;
      this.automationConfig.mode = 'automatic';
      this.automationConfig.revision += 1;
      const light = this.appliances.get(1)!;
      light.reported = false;
      light.last_requested = null;
      this.simulator.relay_states[0] = false;
      this.simulator.motion = true;
      this.simulator.last_motion_at = now;
      this.emitSimulatorTelemetry();
      return {
        scenario,
        message:
          'Scenario 1 triggered: PIR motion detected in Automatic mode. Snapshot evaluated -> Channel 1 Room Light ON queued and awaiting ESP32 ACK.',
      };
    }

    if (scenario === 'temperature_fan') {
      this.simulator.online = true;
      this.device.last_seen = now;
      this.automationConfig.mode = 'automatic';
      this.automationConfig.revision += 1;
      this.rules.budget_limit_cost = 14.0;
      const fan = this.appliances.get(2)!;
      fan.reported = false;
      fan.last_requested = null;
      this.simulator.relay_states[1] = false;
      this.simulator.temperature_c = 30.5;
      this.emitSimulatorTelemetry();
      return {
        scenario,
        message:
          'Scenario 2 triggered: BME280 temperature raised to 30.5 °C (above 28.0 °C threshold). Algorithm queued Channel 2 Ceiling Fan ON.',
      };
    }

    if (scenario === 'manual_command_ack') {
      this.simulator.online = true;
      this.device.last_seen = now;
      this.automationConfig.mode = 'automatic';
      const porch = this.appliances.get(3)!;
      porch.last_requested = null;
      const targetState = !porch.reported;
      const cmd = this.enqueueCommand(3, targetState, `demo-manual-${Date.now()}`, {
        origin: 'manual',
      });
      return {
        scenario,
        command: cmd,
        message: `Scenario 3 triggered: Submitted manual ${
          targetState ? 'ON' : 'OFF'
        } for Porch Light (HTTP 202 Pending). Automatic mode paused immediately; ESP32 will acknowledge in ~1.3s.`,
      };
    }

    if (scenario === 'offline_or_failed_command') {
      const aux = this.appliances.get(4)!;
      aux.last_requested = null;
      if (submode === 'offline') {
        this.simulator.online = false;
        this.device.last_seen = now - 45;
        const cmd = this.enqueueCommand(4, true, `demo-offline-${Date.now()}`, {
          origin: 'manual',
        });
        return {
          scenario,
          command: cmd,
          message:
            'Controller set OFFLINE. Auxiliary Load command is Pending and will remain unconfirmed until reconnect or 30s expiry.',
        };
      }
      this.simulator.online = true;
      this.device.last_seen = now;
      const cmd = this.enqueueCommand(4, true, `demo-fail-${Date.now()}`, {
        origin: 'manual',
        simulateFailure: true,
      });
      return {
        scenario,
        command: cmd,
        message:
          'Scenario 4 triggered: Queued Auxiliary Load ON with simulated local safety interlock rejection. Watch status transition from Pending -> Failed with retry button.',
      };
    }

    if (scenario === 'budget_optimization') {
      this.simulator.online = true;
      this.device.last_seen = now;
      this.automationConfig.mode = 'automatic';
      this.automationConfig.revision += 1;
      this.automationConfig.allowed_appliance_ids = [1, 2, 3, 4, 5, 6];
      this.simulator.relay_states = [true, true, true, true, true, true];
      for (let id = 1; id <= 6; id++) {
        const app = this.appliances.get(id);
        if (app) {
          app.reported = true;
          app.reported_at = now - 10;
          app.last_requested = null;
        }
      }
      this.simulator.temperature_c = 28.6;
      this.simulator.motion = true;
      this.simulator.last_motion_at = now;

      const currentBudget = this.computeBudgetTelemetry();
      const tightBudgetCost = Number(Math.max(2.0, currentBudget.spent_cost + 0.35).toFixed(2));
      this.rules.budget_enabled = true;
      this.rules.budget_period = 'daily';
      this.rules.budget_limit_cost = tightBudgetCost;
      this.rules.optimization_strategy = 'balanced';

      this.addEvent(
        DEMO_DEVICE_ID,
        'budget_optimizer_triggered',
        `Budget cap set to ₹${tightBudgetCost.toFixed(2)}/day with 1706W active load (including 1100W Air Conditioner & 500W Washing Machine); queuing algorithm optimization run`,
        now
      );
      this.emitSimulatorTelemetry();

      return {
        scenario,
        message: `Energized all 6 appliances (1706W total load including 1100W Air Conditioner & 500W Washing Machine) under a ₹${tightBudgetCost.toFixed(2)}/day budget cap. The algorithm queued automatic OFF commands to shed Washing Machine (500W), Air Conditioner (1100W), Auxiliary Load (25W), and Porch Light (9W) while keeping Room Light (12W) ON!`,
      };
    }

    throw new ApiError(422, 'Unknown scenario identifier');
  }
}

export const localBackend = new LocalSmartHomeBackend();
