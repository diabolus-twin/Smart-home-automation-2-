import React, { useState, useEffect } from 'react';
import {
  Cpu,
  Sliders,
  Calendar,
  Play,
  Plus,
  Trash2,
  Thermometer,
  Wind,
  Fan,
} from 'lucide-react';
import {
  Appliance,
  AutomationConfigPayload,
  AutomationConfigResponse,
  AutomationRun,
  BudgetOptimizationStrategy,
  BudgetPeriod,
  Command,
  Device,
  ScheduleItem,
  SensorSnapshot,
  SimulatorState,
  UserPreferences,
} from '../types/smartHome';
import { api } from '../services/api';
import { formatEpochTime } from '../utils/formatters';

interface AutomationScreenProps {
  device: Device | null;
  appliances: Appliance[];
  snapshot?: SensorSnapshot | null;
  simulator?: SimulatorState | null;
  automation: AutomationConfigResponse | null;
  runs: AutomationRun[];
  commands: Command[];
  preferences: UserPreferences;
  onSaveAutomation: (payload: AutomationConfigPayload) => Promise<void>;
  onUpdateSimulator?: (patch: Partial<SimulatorState>) => Promise<void>;
}

export const AutomationScreen: React.FC<AutomationScreenProps> = ({
  device,
  appliances,
  snapshot,
  simulator,
  automation,
  runs,
  commands,
  preferences,
  onSaveAutomation,
  onUpdateSimulator,
}) => {
  const [mode, setMode] = useState<'manual' | 'automatic'>(automation?.mode || 'automatic');
  const [allowedIds, setAllowedIds] = useState<number[]>(
    automation?.allowed_appliance_ids?.length
      ? automation.allowed_appliance_ids
      : appliances.map((a) => a.id)
  );
  const [maxAgeSeconds, setMaxAgeSeconds] = useState<number>(automation?.max_age_seconds ?? 30);
  const [minSwitchSeconds, setMinSwitchSeconds] = useState<number>(
    automation?.min_switch_seconds ?? 2
  );
  const [allowUnreliableClock, setAllowUnreliableClock] = useState<boolean>(
    automation?.allow_unreliable_clock ?? false
  );
  const [adapterName, setAdapterName] = useState<string>(automation?.adapter || 'mock');

  // Rule parameters
  const [motionLightEnabled, setMotionLightEnabled] = useState<boolean>(
    automation?.rules?.motion_light_enabled ?? true
  );
  const [motionTimeoutSec, setMotionTimeoutSec] = useState<number>(
    automation?.rules?.motion_timeout_seconds ?? 300
  );
  const [tempFanEnabled, setTempFanEnabled] = useState<boolean>(
    automation?.rules?.temp_fan_enabled ?? true
  );
  const [tempOnC, setTempOnC] = useState<number>(
    automation?.rules?.temp_on_threshold_c ?? 28.0
  );
  const [tempOffC, setTempOffC] = useState<number>(
    automation?.rules?.temp_off_threshold_c ?? 25.5
  );
  const [tempMaintenanceEnabled, setTempMaintenanceEnabled] = useState<boolean>(
    automation?.rules?.temp_maintenance_enabled ?? true
  );
  const [targetTemperatureC, setTargetTemperatureC] = useState<number>(
    automation?.rules?.target_temperature_c ?? 24.0
  );
  const [tempToleranceC, setTempToleranceC] = useState<number>(
    automation?.rules?.temp_tolerance_c ?? 0.8
  );
  const [compressorMinCycleS, setCompressorMinCycleS] = useState<number>(
    automation?.rules?.compressor_min_cycle_s ?? 20
  );
  const [fanMinCycleS, setFanMinCycleS] = useState<number>(
    automation?.rules?.fan_min_cycle_s ?? 12
  );
  const [ambientTempC, setAmbientTempC] = useState<number>(
    simulator?.ambient_temperature_c ?? 31.5
  );
  const [schedules, setSchedules] = useState<ScheduleItem[]>(
    automation?.rules?.schedules || []
  );

  // Preserve budget config when saving from AutomationScreen
  const [budgetEnabled, setBudgetEnabled] = useState<boolean>(
    automation?.rules?.budget_enabled ?? true
  );
  const [budgetPeriod, setBudgetPeriod] = useState<BudgetPeriod>(
    automation?.rules?.budget_period || 'daily'
  );
  const [budgetLimitCost, setBudgetLimitCost] = useState<number>(
    automation?.rules?.budget_limit_cost ?? 15.0
  );
  const [optimizationStrategy, setOptimizationStrategy] = useState<BudgetOptimizationStrategy>(
    automation?.rules?.optimization_strategy || 'balanced'
  );

  // New Schedule Builder State
  const [newSchedApplianceId, setNewSchedApplianceId] = useState<number>(1);
  const [newSchedName, setNewSchedName] = useState<string>('');
  const [newSchedAction, setNewSchedAction] = useState<'ON' | 'OFF'>('ON');
  const [newSchedTime, setNewSchedTime] = useState<string>('19:00');
  const [executingScheduleId, setExecutingScheduleId] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [fieldErrors, setFieldErrors] = useState<{
    allowlist?: string;
    maxAge?: string;
    minSwitch?: string;
  }>({});

  useEffect(() => {
    if (automation) {
      setMode(automation.mode);
      setAllowedIds(automation.allowed_appliance_ids);
      setMaxAgeSeconds(automation.max_age_seconds);
      setMinSwitchSeconds(automation.min_switch_seconds);
      setAllowUnreliableClock(automation.allow_unreliable_clock);
      setAdapterName(automation.adapter);
      if (automation.rules) {
        setMotionLightEnabled(automation.rules.motion_light_enabled);
        setMotionTimeoutSec(automation.rules.motion_timeout_seconds);
        setTempFanEnabled(automation.rules.temp_fan_enabled);
        setTempOnC(automation.rules.temp_on_threshold_c);
        setTempOffC(automation.rules.temp_off_threshold_c);
        setTempMaintenanceEnabled(automation.rules.temp_maintenance_enabled ?? true);
        setTargetTemperatureC(automation.rules.target_temperature_c ?? 24.0);
        setTempToleranceC(automation.rules.temp_tolerance_c ?? 0.8);
        setCompressorMinCycleS(automation.rules.compressor_min_cycle_s ?? 20);
        setFanMinCycleS(automation.rules.fan_min_cycle_s ?? 12);
        setBudgetEnabled(automation.rules.budget_enabled ?? true);
        setBudgetPeriod(automation.rules.budget_period || 'daily');
        setBudgetLimitCost(
          automation.rules.budget_limit_cost ??
            (automation.rules.budget_period === 'monthly' ? 250.0 : 15.0)
        );
        setOptimizationStrategy(automation.rules.optimization_strategy || 'balanced');
        setSchedules(automation.rules.schedules || []);
      }
    }
  }, [automation]);

  useEffect(() => {
    if (simulator?.ambient_temperature_c !== undefined) {
      setAmbientTempC(simulator.ambient_temperature_c);
    }
  }, [simulator?.ambient_temperature_c]);

  const toggleAllowedId = (id: number) => {
    setAllowedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    setFieldErrors((prev) => ({ ...prev, allowlist: undefined }));
  };

  const validateAndSave = async (
    overrideMode?: 'manual' | 'automatic',
    overrideBudget?: {
      enabled?: boolean;
      period?: BudgetPeriod;
      limitCost?: number;
      strategy?: BudgetOptimizationStrategy;
    },
    overrideTempMaint?: {
      enabled?: boolean;
      targetC?: number;
      toleranceC?: number;
      compressorCycleS?: number;
      fanCycleS?: number;
    }
  ) => {
    const targetMode = overrideMode ?? mode;
    const targetBudgetEnabled = overrideBudget?.enabled ?? budgetEnabled;
    const targetBudgetPeriod = overrideBudget?.period ?? budgetPeriod;
    const targetBudgetLimit = overrideBudget?.limitCost ?? budgetLimitCost;
    const targetStrategy = overrideBudget?.strategy ?? optimizationStrategy;
    const targetTempMaintEnabled = overrideTempMaint?.enabled ?? tempMaintenanceEnabled;
    const targetSetpointC = overrideTempMaint?.targetC ?? targetTemperatureC;
    const targetDeadbandC = overrideTempMaint?.toleranceC ?? tempToleranceC;
    const targetCompCycleS = overrideTempMaint?.compressorCycleS ?? compressorMinCycleS;
    const targetFanCycleS = overrideTempMaint?.fanCycleS ?? fanMinCycleS;

    const errs: typeof fieldErrors = {};
    if (targetMode === 'automatic' && allowedIds.length === 0) {
      errs.allowlist = 'Automatic mode requires at least one allowlisted appliance channel.';
    }
    if (maxAgeSeconds < 5 || maxAgeSeconds > 300) {
      errs.maxAge = 'Snapshot freshness limit must be between 5 and 300 seconds.';
    }
    if (minSwitchSeconds < 2 || minSwitchSeconds > 3600) {
      errs.minSwitch = 'Relay switching guard must be between 2 and 3600 seconds.';
    }

    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    setSaveMessage(null);
    try {
      await onSaveAutomation({
        mode: targetMode,
        allowed_appliance_ids: allowedIds,
        max_age_seconds: maxAgeSeconds,
        min_switch_seconds: minSwitchSeconds,
        allow_unreliable_clock: allowUnreliableClock,
        adapter: adapterName,
        rules: {
          motion_light_enabled: motionLightEnabled,
          motion_target_appliance_id: appliances[0]?.id || 1,
          motion_timeout_seconds: motionTimeoutSec,
          temp_fan_enabled: tempFanEnabled,
          temp_target_appliance_id: appliances[1]?.id || 2,
          temp_on_threshold_c: tempOnC,
          temp_off_threshold_c: tempOffC,
          temp_maintenance_enabled: targetTempMaintEnabled,
          target_temperature_c: targetSetpointC,
          temp_tolerance_c: targetDeadbandC,
          compressor_min_cycle_s: targetCompCycleS,
          fan_min_cycle_s: targetFanCycleS,
          budget_enabled: targetBudgetEnabled,
          budget_period: targetBudgetPeriod,
          budget_limit_cost: targetBudgetLimit,
          tariff_per_kwh: preferences.tariffInr,
          optimization_strategy: targetStrategy,
          schedules,
        },
      });
      setMode(targetMode);
      setBudgetEnabled(targetBudgetEnabled);
      setBudgetPeriod(targetBudgetPeriod);
      setBudgetLimitCost(targetBudgetLimit);
      setOptimizationStrategy(targetStrategy);
      setTempMaintenanceEnabled(targetTempMaintEnabled);
      setTargetTemperatureC(targetSetpointC);
      setTempToleranceC(targetDeadbandC);
      setCompressorMinCycleS(targetCompCycleS);
      setFanMinCycleS(targetFanCycleS);
      setSaveMessage({
        type: 'ok',
        text: `Automation configuration saved (${targetMode.toUpperCase()} · Target ${targetSetpointC.toFixed(
          1
        )}°C ± ${targetDeadbandC.toFixed(1)}°C).`,
      });
    } catch (err: any) {
      setSaveMessage({
        type: 'err',
        text: err?.message || 'Failed to update automation configuration.',
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleSchedule = (id: string) => {
    setSchedules((prev) =>
      prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s))
    );
  };

  const ALL_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const CHANNEL_WATTS: Record<number, number> = {
    1: 12,
    2: 60,
    3: 9,
    4: 25,
    5: 1100,
    6: 500,
  };
  const DEFAULT_CHANNEL_SCHEDULE: Record<
    number,
    { name: string; action: 'ON' | 'OFF'; time_hhmm: string; days: string[] }
  > = {
    1: {
      name: 'Morning Wake-Up Room Illumination',
      action: 'ON',
      time_hhmm: '06:30',
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    },
    2: {
      name: 'Afternoon Ventilation Fan Cycle',
      action: 'ON',
      time_hhmm: '14:00',
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    },
    3: {
      name: 'Evening Porch Illumination',
      action: 'ON',
      time_hhmm: '18:30',
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    },
    4: {
      name: 'Night Auxiliary Load Standby Cutoff',
      action: 'OFF',
      time_hhmm: '23:00',
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    },
    5: {
      name: 'Night AC Pre-Cool Cutoff',
      action: 'OFF',
      time_hhmm: '05:30',
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    },
    6: {
      name: 'Off-Peak Laundry Wash Cycle',
      action: 'ON',
      time_hhmm: '10:30',
      days: ['Mon', 'Wed', 'Fri', 'Sun'],
    },
  };

  const upsertChannelPrimarySchedule = (
    app: Appliance,
    patch: Partial<ScheduleItem>
  ) => {
    setSchedules((prev) => {
      const existing = prev.find((s) => s.appliance_id === app.id);
      if (existing) {
        return prev.map((s) => (s.id === existing.id ? { ...s, ...patch } : s));
      }
      const def = DEFAULT_CHANNEL_SCHEDULE[app.channel] || {
        name: `${app.name} Daily Schedule`,
        action: 'ON' as const,
        time_hhmm: '18:00',
        days: ALL_DAYS,
      };
      const created: ScheduleItem = {
        id: `sched-ch${app.channel}-${Date.now().toString(36)}`,
        name: def.name,
        appliance_id: app.id,
        action: def.action,
        time_hhmm: def.time_hhmm,
        days: def.days,
        enabled: true,
        timezone: preferences.timezone,
        last_executed: null,
        last_outcome: 'Configured in schedule matrix',
        ...patch,
      };
      return [...prev, created];
    });
  };

  const handleAddCustomSchedule = () => {
    const targetApp =
      appliances.find((a) => a.id === newSchedApplianceId) || appliances[0];
    if (!targetApp) return;
    const label =
      newSchedName.trim() ||
      `CH${targetApp.channel} ${targetApp.name} (${newSchedAction} @ ${newSchedTime})`;
    const item: ScheduleItem = {
      id: `sched-custom-${Date.now().toString(36)}`,
      name: label,
      appliance_id: targetApp.id,
      action: newSchedAction,
      time_hhmm: newSchedTime || '19:00',
      days: ALL_DAYS,
      enabled: true,
      timezone: preferences.timezone,
      last_executed: null,
      last_outcome: 'Ready for next scheduled slot',
    };
    setSchedules((prev) => [...prev, item]);
    setNewSchedName('');
  };

  const handleRemoveSchedule = (id: string) => {
    setSchedules((prev) => prev.filter((s) => s.id !== id));
  };

  const handleExecuteScheduleNow = async (app: Appliance, sched: ScheduleItem) => {
    setExecutingScheduleId(sched.id);
    setSaveMessage(null);
    try {
      const desiredState = sched.action === 'ON';
      await api.switchAppliance(app.id, desiredState, `sched-run-${sched.id}-${Date.now()}`);
      const nowEpoch = Math.floor(Date.now() / 1000);
      setSchedules((prev) =>
        prev.map((s) =>
          s.id === sched.id
            ? {
                ...s,
                last_executed: nowEpoch,
                last_outcome: `Queued ${sched.action} command to ESP32 (CH${app.channel})`,
              }
            : s
        )
      );
      setSaveMessage({
        type: 'ok',
        text: `Executed schedule "${sched.name}": queued ${sched.action} command for CH${app.channel} ${app.name}.`,
      });
    } catch (err: any) {
      setSaveMessage({
        type: 'err',
        text: err?.message || `Failed to execute schedule for ${app.name}.`,
      });
    } finally {
      setExecutingScheduleId(null);
    }
  };

  const computeNextExecution = (timeHhmm: string, tz: string): string => {
    const [hh, mm] = timeHhmm.split(':').map(Number);
    const now = new Date();
    const target = new Date();
    target.setHours(hh || 0, mm || 0, 0, 0);
    if (target.getTime() <= now.getTime()) {
      target.setDate(target.getDate() + 1);
    }
    const isTomorrow = target.getDate() !== now.getDate();
    return `${isTomorrow ? 'Tomorrow' : 'Today'} at ${timeHhmm} (${tz})`;
  };

  // Extra custom schedules beyond the primary 1-per-channel card
  const primaryScheduleIds = new Set(
    appliances
      .map((app) => schedules.find((s) => s.appliance_id === app.id)?.id)
      .filter(Boolean)
  );
  const extraCustomSchedules = schedules.filter((s) => !primaryScheduleIds.has(s.id));

  return (
    <div className="space-y-6">
      {/* Top Mode Header */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-slate-400 mb-1">
              <span>{device?.name || 'ESP32 Controller'}</span>
              <span aria-hidden="true">·</span>
              <span>Revision #{automation?.revision ?? 1}</span>
              <span aria-hidden="true">·</span>
              <span>Manual toggles automatically pause Auto mode</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-stone-900 dark:text-white">
              Thermostat, Schedules & Automation Rules
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center p-1 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200 dark:border-slate-800">
              <button
                type="button"
                disabled={saving}
                onClick={() => validateAndSave('automatic')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  mode === 'automatic'
                    ? 'bg-teal-700 text-white'
                    : 'text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                Automatic Mode
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => validateAndSave('manual')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  mode === 'manual'
                    ? 'bg-stone-800 dark:bg-slate-700 text-white'
                    : 'text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                Manual Mode
              </button>
            </div>
          </div>
        </div>

        {saveMessage && (
          <div
            role="status"
            className={`mt-4 p-3 rounded-lg border text-xs flex items-center justify-between ${
              saveMessage.type === 'ok'
                ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800 text-teal-900 dark:text-teal-200'
                : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
            }`}
          >
            <span>{saveMessage.text}</span>
            <button
              type="button"
              onClick={() => setSaveMessage(null)}
              className="underline font-medium cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
      </section>

      {/* Section 1: Closed-Loop 2-Stage Room Thermostat (AC + Ceiling Fan) */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        {(() => {
          const liveRoomTempC =
            snapshot?.readings.temperature_c ?? simulator?.temperature_c ?? 26.8;
          const liveHumidityPct =
            snapshot?.readings.humidity_pct ?? simulator?.humidity_pct ?? 54.0;
          const ch2Fan = appliances.find((a) => a.channel === 2) || appliances[1];
          const ch5Ac = appliances.find((a) => a.channel === 5) || appliances[4];
          const isFanOn = Boolean(ch2Fan?.reported);
          const isAcOn = Boolean(ch5Ac?.reported);
          const thermalSimEnabled = simulator?.thermal_simulation_enabled ?? true;
          const liveRate =
            simulator?.thermal_rate_c_per_tick ??
            (thermalSimEnabled
              ? isAcOn && isFanOn
                ? -0.08
                : isAcOn
                  ? -0.06
                  : isFanOn && liveRoomTempC > 25.8
                    ? -0.045
                    : liveRoomTempC < ambientTempC - 0.15
                      ? 0.024
                      : 0
              : 0);

          const upperDeadband = Number((targetTemperatureC + tempToleranceC).toFixed(1));
          const lowerDeadband = Number((targetTemperatureC - tempToleranceC).toFixed(1));
          const acCutOffC = Number(targetTemperatureC.toFixed(1));
          const withinDeadband =
            liveRoomTempC >= lowerDeadband && liveRoomTempC <= upperDeadband;
          const acCooldownRem = simulator?.channel_cooldown_remaining_s?.[4] ?? 0;
          const fanCooldownRem = simulator?.channel_cooldown_remaining_s?.[1] ?? 0;
          const estSecToTarget =
            simulator?.estimated_time_to_target_s ??
            (isAcOn && liveRoomTempC > targetTemperatureC && liveRate < -0.005
              ? Math.max(2, Math.round(((liveRoomTempC - acCutOffC) / Math.abs(liveRate)) * 2.5))
              : withinDeadband
                ? 0
                : null);
          const formatEta = (sec: number | null) => {
            if (sec === null) return 'Idle / Drift';
            if (sec <= 0) return 'At Target (0s)';
            const m = Math.floor(sec / 60);
            const s = sec % 60;
            return m > 0 ? `~${m}m ${s}s` : `~${s}s`;
          };

          return (
            <>
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-stone-200/80 dark:border-slate-800">
                <div>
                  <h2 className="font-display text-base font-bold text-stone-900 dark:text-white flex items-center gap-2">
                    <Thermometer className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                    <span>2-Stage Room Temperature Maintenance (CH5 AC + CH2 Ceiling Fan)</span>
                  </h2>
                  <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                    Stage 2 AC (1100W) engages at &gt;= {upperDeadband}°C and cools to {acCutOffC.toFixed(1)}°C in ~2 minutes; Stage 1 Ceiling Fan (60W) holds the comfort band with anti-short-cycle relay protection.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      if (onUpdateSimulator) {
                        await onUpdateSimulator({
                          temperature_c: 32.0,
                          thermal_simulation_enabled: true,
                        });
                      }
                      await validateAndSave(
                        'automatic',
                        { enabled: budgetEnabled, limitCost: Math.max(15.0, budgetLimitCost) },
                        {
                          enabled: true,
                          targetC: targetTemperatureC,
                          toleranceC: tempToleranceC,
                          compressorCycleS: compressorMinCycleS,
                          fanCycleS: fanMinCycleS,
                        }
                      );
                    }}
                    className="px-3.5 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Wind className="w-3.5 h-3.5" />
                    <span>Test 32°C Heat Spike → Cool to {targetTemperatureC.toFixed(1)}°C</span>
                  </button>

                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#F7F6F2] dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tempMaintenanceEnabled}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setTempMaintenanceEnabled(next);
                        validateAndSave(undefined, undefined, {
                          enabled: next,
                          targetC: targetTemperatureC,
                          toleranceC: tempToleranceC,
                          compressorCycleS: compressorMinCycleS,
                          fanCycleS: fanMinCycleS,
                        });
                      }}
                      className="w-4 h-4 accent-teal-700 rounded"
                    />
                    <span>{tempMaintenanceEnabled ? 'Thermostat Active' : 'Disabled'}</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-5">
                {/* Left 6 Cols: Target Setpoint, Deadband & Cycle Guards */}
                <div className="lg:col-span-6 space-y-4">
                  <div className="p-4 rounded-xl bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/90 dark:border-slate-800 space-y-4">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="target-temp-slider"
                        className="text-xs font-semibold text-stone-800 dark:text-slate-200"
                      >
                        Target Room Temperature Setpoint
                      </label>
                      <span className="font-mono text-base font-bold text-cyan-700 dark:text-cyan-400">
                        {targetTemperatureC.toFixed(1)} °C ± {tempToleranceC.toFixed(1)} °C
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <input
                        id="target-temp-slider"
                        type="range"
                        min={18}
                        max={30}
                        step={0.5}
                        value={targetTemperatureC}
                        onChange={(e) => setTargetTemperatureC(Number(e.target.value))}
                        className="flex-1 accent-cyan-700 cursor-pointer"
                      />
                      <input
                        type="number"
                        min={18}
                        max={30}
                        step={0.5}
                        value={targetTemperatureC}
                        onChange={(e) =>
                          setTargetTemperatureC(
                            Math.min(30, Math.max(18, Number(e.target.value) || 24.0))
                          )
                        }
                        className="w-20 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 font-mono text-xs text-stone-900 dark:text-white"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { label: '20.0°C Chill', val: 20.0 },
                        { label: '22.0°C Cool', val: 22.0 },
                        { label: '24.0°C Optimal', val: 24.0 },
                        { label: '26.0°C Eco', val: 26.0 },
                      ].map((preset) => (
                        <button
                          key={preset.val}
                          type="button"
                          onClick={() => {
                            setTargetTemperatureC(preset.val);
                            setTempMaintenanceEnabled(true);
                            validateAndSave('automatic', undefined, {
                              enabled: true,
                              targetC: preset.val,
                              toleranceC: tempToleranceC,
                              compressorCycleS: compressorMinCycleS,
                              fanCycleS: fanMinCycleS,
                            });
                          }}
                          className={`px-2.5 py-1 rounded text-[11px] font-mono border cursor-pointer transition-colors ${
                            Math.abs(targetTemperatureC - preset.val) < 0.1
                              ? 'bg-cyan-700 text-white border-cyan-700 font-semibold'
                              : 'bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-300 border-stone-300 dark:border-slate-700 hover:bg-stone-100'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3 border-t border-stone-200/80 dark:border-slate-800 text-xs">
                      <div>
                        <label
                          htmlFor="temp-tolerance-input"
                          className="block text-[11px] text-stone-600 dark:text-slate-400 mb-1"
                        >
                          Deadband (±°C)
                        </label>
                        <input
                          id="temp-tolerance-input"
                          type="number"
                          min={0.4}
                          max={2.5}
                          step={0.1}
                          value={tempToleranceC}
                          onChange={(e) =>
                            setTempToleranceC(
                              Math.min(2.5, Math.max(0.4, Number(e.target.value) || 0.8))
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 font-mono text-stone-900 dark:text-white"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="ambient-temp-input"
                          className="block text-[11px] text-stone-600 dark:text-slate-400 mb-1"
                        >
                          Outdoor Amb (°C)
                        </label>
                        <input
                          id="ambient-temp-input"
                          type="number"
                          min={18}
                          max={42}
                          step={0.5}
                          value={ambientTempC}
                          onChange={(e) => {
                            const nextAmb = Math.min(
                              42,
                              Math.max(18, Number(e.target.value) || 31.5)
                            );
                            setAmbientTempC(nextAmb);
                            if (onUpdateSimulator) {
                              onUpdateSimulator({ ambient_temperature_c: nextAmb });
                            }
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 font-mono text-stone-900 dark:text-white"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="compressor-guard-input"
                          className="block text-[11px] text-stone-600 dark:text-slate-400 mb-1"
                        >
                          AC Min Cycle (s)
                        </label>
                        <input
                          id="compressor-guard-input"
                          type="number"
                          min={6}
                          max={300}
                          step={2}
                          value={compressorMinCycleS}
                          onChange={(e) =>
                            setCompressorMinCycleS(
                              Math.min(300, Math.max(6, Number(e.target.value) || 20))
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 font-mono text-stone-900 dark:text-white"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="fan-guard-input"
                          className="block text-[11px] text-stone-600 dark:text-slate-400 mb-1"
                        >
                          Fan Min Cycle (s)
                        </label>
                        <input
                          id="fan-guard-input"
                          type="number"
                          min={4}
                          max={180}
                          step={2}
                          value={fanMinCycleS}
                          onChange={(e) =>
                            setFanMinCycleS(
                              Math.min(180, Math.max(4, Number(e.target.value) || 12))
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 font-mono text-stone-900 dark:text-white"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          validateAndSave('automatic', undefined, {
                            enabled: tempMaintenanceEnabled,
                            targetC: targetTemperatureC,
                            toleranceC: tempToleranceC,
                            compressorCycleS: compressorMinCycleS,
                            fanCycleS: fanMinCycleS,
                          })
                        }
                        className="px-3.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                      >
                        {saving ? 'Saving...' : 'Apply Thermostat Settings'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Right 6 Cols: Live 2-Stage HVAC Response */}
                <div className="lg:col-span-6 p-4 rounded-xl bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/90 dark:border-slate-800 flex flex-col justify-between space-y-4 text-xs">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <div className="font-display text-sm font-semibold text-stone-900 dark:text-white">
                        Live HVAC Status
                      </div>
                      <span
                        className={`font-mono text-[11px] font-semibold uppercase ${
                          isAcOn
                            ? 'text-cyan-700 dark:text-cyan-400'
                            : withinDeadband && isFanOn
                              ? 'text-teal-700 dark:text-teal-400'
                              : liveRoomTempC > upperDeadband
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-stone-600 dark:text-slate-400'
                        }`}
                      >
                        {isAcOn
                          ? `${isFanOn ? 'AC + FAN ' : 'AC '}COOLING TO ${acCutOffC.toFixed(1)}°C (${formatEta(estSecToTarget)})`
                          : withinDeadband && isFanOn
                            ? `STAGE 1 FAN HOLDING ${targetTemperatureC.toFixed(1)}°C BAND`
                            : withinDeadband
                              ? `AT TARGET ${targetTemperatureC.toFixed(1)}°C · AC & FAN OFF`
                              : liveRoomTempC > upperDeadband
                                ? isFanOn
                                  ? `WARM (${liveRoomTempC.toFixed(1)}°C) · FAN ON / AC STANDBY`
                                  : `ABOVE SETPOINT (${liveRoomTempC.toFixed(1)}°C) · AC & FAN OFF`
                                : `BELOW SETPOINT (${liveRoomTempC.toFixed(1)}°C) · STANDBY`}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 mb-3">
                      <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800">
                        <div className="text-[11px] text-stone-500">Room Temp</div>
                        <div
                          className={`font-mono text-base font-bold mt-0.5 ${
                            liveRoomTempC > upperDeadband
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-teal-700 dark:text-teal-400'
                          }`}
                        >
                          {liveRoomTempC.toFixed(1)} °C
                        </div>
                        <div className="font-mono text-[10px] text-stone-500">
                          {liveHumidityPct.toFixed(0)}% RH
                        </div>
                      </div>

                      <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800">
                        <div className="text-[11px] text-stone-500">Est. Time to Target</div>
                        <div className="font-mono text-base font-bold text-cyan-700 dark:text-cyan-400 mt-0.5">
                          {formatEta(estSecToTarget)}
                        </div>
                        <div className="font-mono text-[10px] text-stone-500">
                          ~2 min cooling drop
                        </div>
                      </div>

                      <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800">
                        <div className="text-[11px] text-stone-500">Thermal Rate</div>
                        <div
                          className={`font-mono text-base font-bold mt-0.5 ${
                            liveRate < 0
                              ? 'text-cyan-700 dark:text-cyan-400'
                              : liveRate > 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-stone-700 dark:text-slate-300'
                          }`}
                        >
                          {liveRate > 0 ? `+${liveRate.toFixed(3)}` : liveRate.toFixed(3)} °C/tick
                        </div>
                        <div className="font-mono text-[10px] text-stone-500">
                          Band: {lowerDeadband}°C–{upperDeadband}°C
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div
                        className={`p-3 rounded-lg border flex flex-col justify-between gap-1.5 ${
                          isAcOn
                            ? 'bg-cyan-50/90 dark:bg-cyan-950/40 border-cyan-400 dark:border-cyan-800'
                            : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="font-semibold text-stone-900 dark:text-white flex items-center gap-1.5">
                            <Wind className="w-3.5 h-3.5 text-cyan-600" />
                            <span>CH5 · Air Conditioner (1100W)</span>
                          </div>
                          <span className="font-mono text-[11px] font-bold text-cyan-700 dark:text-cyan-400">
                            {isAcOn ? 'ON' : 'OFF'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-1 border-t border-stone-200/70 dark:border-slate-800 font-mono text-[10px]">
                          <span className="text-stone-500">Compressor Guard:</span>
                          <span
                            className={
                              acCooldownRem > 0
                                ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                : 'text-teal-700 dark:text-teal-400 font-semibold'
                            }
                          >
                            {acCooldownRem > 0 ? `Locked (${acCooldownRem}s)` : `Ready (${compressorMinCycleS}s)`}
                          </span>
                        </div>
                      </div>

                      <div
                        className={`p-3 rounded-lg border flex flex-col justify-between gap-1.5 ${
                          isFanOn
                            ? 'bg-teal-50/90 dark:bg-teal-950/40 border-teal-400 dark:border-teal-800'
                            : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="font-semibold text-stone-900 dark:text-white flex items-center gap-1.5">
                            <Fan className={`w-3.5 h-3.5 text-teal-600 ${isFanOn ? 'animate-spin' : ''}`} />
                            <span>CH2 · Ceiling Fan (60W)</span>
                          </div>
                          <span className="font-mono text-[11px] font-bold text-teal-700 dark:text-teal-400">
                            {isFanOn ? 'ON' : 'OFF'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-1 border-t border-stone-200/70 dark:border-slate-800 font-mono text-[10px]">
                          <span className="text-stone-500">Motor Guard:</span>
                          <span
                            className={
                              fanCooldownRem > 0
                                ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                : 'text-teal-700 dark:text-teal-400 font-semibold'
                            }
                          >
                            {fanCooldownRem > 0 ? `Locked (${fanCooldownRem}s)` : `Ready (${fanMinCycleS}s)`}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          );
        })()}
      </section>

      {/* Section 2: All-Channel Time-of-Day Schedule Matrix (CH1 – CH6) */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-stone-200/80 dark:border-slate-800">
          <div>
            <h2 className="font-display text-base font-bold text-stone-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>6-Channel Appliance Schedule Matrix (CH1 – CH6)</span>
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
              Daily ON/OFF schedules across all 6 relay channels ({preferences.timezone}).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={() => validateAndSave()}
              className="px-4 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {saving ? 'Saving Schedules...' : 'Save All Schedules'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {appliances.map((app) => {
            const def = DEFAULT_CHANNEL_SCHEDULE[app.channel] || {
              name: `${app.name} Schedule`,
              action: 'ON' as const,
              time_hhmm: '18:00',
              days: ALL_DAYS,
            };
            const primarySched: ScheduleItem = schedules.find(
              (s) => s.appliance_id === app.id
            ) || {
              id: `sched-ch${app.channel}-virtual`,
              name: def.name,
              appliance_id: app.id,
              action: def.action,
              time_hhmm: def.time_hhmm,
              days: def.days,
              enabled: false,
              timezone: preferences.timezone,
              last_executed: null,
              last_outcome: 'Not yet scheduled',
            };
            const watts = CHANNEL_WATTS[app.channel] ?? 25;
            const isConfirmedOn = app.reported === true;

            return (
              <div
                key={app.id}
                className={`p-4 rounded-xl border flex flex-col justify-between text-xs transition-colors ${
                  primarySched.enabled
                    ? 'bg-[#F7F6F2] dark:bg-slate-950 border-teal-600/40 dark:border-teal-700/60'
                    : 'bg-[#F7F6F2]/50 dark:bg-slate-950/50 border-stone-200/90 dark:border-slate-800 opacity-85'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-[11px] text-stone-500 dark:text-slate-400">
                        CH {app.channel} · {watts}W · Now: {isConfirmedOn ? 'ON' : 'OFF'}
                      </div>
                      <h3 className="font-display text-sm font-bold text-stone-900 dark:text-white mt-0.5">
                        {app.name}
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        upsertChannelPrimarySchedule(app, {
                          enabled: !primarySched.enabled,
                        })
                      }
                      className={`px-2.5 py-1 rounded-md font-semibold text-[11px] cursor-pointer shrink-0 ${
                        primarySched.enabled
                          ? 'bg-teal-700 text-white'
                          : 'bg-stone-200 dark:bg-slate-800 text-stone-700 dark:text-slate-300'
                      }`}
                    >
                      {primarySched.enabled ? 'Scheduled' : 'Paused'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-stone-200/70 dark:border-slate-800">
                    <div>
                      <label className="block text-[11px] text-stone-500 dark:text-slate-400 mb-1">
                        Action
                      </label>
                      <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700">
                        <button
                          type="button"
                          onClick={() =>
                            upsertChannelPrimarySchedule(app, {
                              action: 'ON',
                              enabled: true,
                            })
                          }
                          className={`py-1 rounded text-[11px] font-bold cursor-pointer ${
                            primarySched.action === 'ON'
                              ? 'bg-teal-700 text-white'
                              : 'text-stone-600 dark:text-slate-400'
                          }`}
                        >
                          ON
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            upsertChannelPrimarySchedule(app, {
                              action: 'OFF',
                              enabled: true,
                            })
                          }
                          className={`py-1 rounded text-[11px] font-bold cursor-pointer ${
                            primarySched.action === 'OFF'
                              ? 'bg-stone-800 dark:bg-slate-700 text-white'
                              : 'text-stone-600 dark:text-slate-400'
                          }`}
                        >
                          OFF
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-stone-500 dark:text-slate-400 mb-1">
                        Time (24h)
                      </label>
                      <input
                        type="time"
                        aria-label={`Schedule time for ${app.name}`}
                        value={primarySched.time_hhmm}
                        onChange={(e) =>
                          upsertChannelPrimarySchedule(app, {
                            time_hhmm: e.target.value || '18:00',
                            enabled: true,
                          })
                        }
                        className="w-full px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 font-mono text-xs font-semibold text-stone-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center gap-1">
                      {ALL_DAYS.map((day) => {
                        const active = primarySched.days.includes(day);
                        return (
                          <button
                            key={day}
                            type="button"
                            onClick={() => {
                              const nextDays = active
                                ? primarySched.days.filter((d) => d !== day)
                                : [...primarySched.days, day];
                              if (nextDays.length > 0) {
                                upsertChannelPrimarySchedule(app, {
                                  days: nextDays,
                                  enabled: true,
                                });
                              }
                            }}
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold border cursor-pointer ${
                              active
                                ? 'bg-teal-700/15 dark:bg-teal-950/70 border-teal-600 text-teal-900 dark:text-teal-200'
                                : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-800 text-stone-400'
                            }`}
                          >
                            {day}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-stone-200/70 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="text-[10px] font-mono text-stone-500 dark:text-slate-400 truncate">
                    Next: {computeNextExecution(primarySched.time_hhmm, primarySched.timezone)}
                  </div>
                  <button
                    type="button"
                    disabled={executingScheduleId === primarySched.id}
                    onClick={() => handleExecuteScheduleNow(app, primarySched)}
                    className="px-2.5 py-1 rounded bg-stone-900 dark:bg-slate-800 hover:bg-stone-800 text-white font-semibold text-[11px] flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Play className="w-3 h-3 text-teal-400" />
                    <span>
                      {executingScheduleId === primarySched.id
                        ? 'Queuing...'
                        : `Run ${primarySched.action}`}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Compact Add Custom Schedule Row */}
        <div className="p-3.5 rounded-xl bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/90 dark:border-slate-800 space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
            <div>
              <label className="block text-[11px] font-medium text-stone-600 dark:text-slate-400 mb-1">
                Additional Rule Channel
              </label>
              <select
                value={newSchedApplianceId}
                onChange={(e) => setNewSchedApplianceId(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 font-medium"
              >
                {appliances.map((app) => (
                  <option key={app.id} value={app.id}>
                    CH{app.channel} · {app.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-stone-600 dark:text-slate-400 mb-1">
                Label (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Evening AC Pre-Cool"
                value={newSchedName}
                onChange={(e) => setNewSchedName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-stone-600 dark:text-slate-400 mb-1">
                Action
              </label>
              <select
                value={newSchedAction}
                onChange={(e) => setNewSchedAction(e.target.value as 'ON' | 'OFF')}
                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 font-mono font-semibold"
              >
                <option value="ON">Turn ON</option>
                <option value="OFF">Turn OFF</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-stone-600 dark:text-slate-400 mb-1">
                Time (24h)
              </label>
              <input
                type="time"
                value={newSchedTime}
                onChange={(e) => setNewSchedTime(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 font-mono font-semibold"
              />
            </div>

            <button
              type="button"
              onClick={handleAddCustomSchedule}
              className="w-full px-3 py-1.5 rounded-lg bg-stone-900 dark:bg-slate-800 hover:bg-stone-800 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-teal-400" />
              <span>Add Custom Slot</span>
            </button>
          </div>

          {extraCustomSchedules.length > 0 && (
            <div className="pt-2 border-t border-stone-200/80 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {extraCustomSchedules.map((sched) => {
                const targetApp = appliances.find((a) => a.id === sched.appliance_id);
                return (
                  <div
                    key={sched.id}
                    className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-semibold text-stone-900 dark:text-white">
                        CH{targetApp?.channel ?? sched.appliance_id} · {sched.name}
                      </div>
                      <div className="font-mono text-[11px] text-stone-500">
                        {sched.action} at {sched.time_hhmm}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleSchedule(sched.id)}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                          sched.enabled
                            ? 'bg-teal-700 text-white'
                            : 'bg-stone-200 dark:bg-slate-800 text-stone-700 dark:text-slate-300'
                        }`}
                      >
                        {sched.enabled ? 'Active' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveSchedule(sched.id)}
                        className="p-1 rounded text-stone-400 hover:text-red-600 cursor-pointer"
                        title="Remove custom schedule"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Section 3: Motion Rule & Channel Allowlist Guardrails */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white">
                PIR Motion Lighting Rule
              </h2>
              <Sliders className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>

            <div className="p-4 rounded-xl bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/90 dark:border-slate-800 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-stone-900 dark:text-white">
                    Automatic Room Illumination (CH1 · {appliances[0]?.name || 'Room Light'})
                  </div>
                  <p className="text-stone-600 dark:text-slate-300 mt-0.5">
                    Turns CH1 ON when motion is detected and turns it OFF after{' '}
                    <strong className="font-mono">{motionTimeoutSec}s</strong> of inactivity.
                  </p>
                </div>
                <label className="inline-flex items-center gap-1.5 font-medium cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={motionLightEnabled}
                    onChange={(e) => setMotionLightEnabled(e.target.checked)}
                    className="w-4 h-4 accent-teal-700 rounded"
                  />
                  <span>{motionLightEnabled ? 'Active' : 'Off'}</span>
                </label>
              </div>

              <div className="pt-2 border-t border-stone-200/70 dark:border-slate-800 flex items-center justify-between gap-3">
                <label htmlFor="motion-timeout-input" className="text-stone-600 dark:text-slate-400">
                  Inactivity Timeout (seconds)
                </label>
                <input
                  id="motion-timeout-input"
                  type="number"
                  min={10}
                  max={3600}
                  value={motionTimeoutSec}
                  onChange={(e) => setMotionTimeoutSec(Number(e.target.value))}
                  className="w-28 px-2.5 py-1 rounded bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 font-mono"
                />
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-stone-200/80 dark:border-slate-800 flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() => validateAndSave()}
              className="px-4 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Rule & Guardrails'}
            </button>
          </div>
        </section>

        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white">
            Automation Channel Allowlist & Timing Guards
          </h2>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {appliances.map((app) => {
              const checked = allowedIds.includes(app.id);
              return (
                <label
                  key={app.id}
                  className={`p-2 rounded-lg border text-xs flex items-center gap-2 cursor-pointer transition-colors ${
                    checked
                      ? 'bg-teal-50/60 dark:bg-teal-950/30 border-teal-600/50 text-stone-900 dark:text-white'
                      : 'bg-[#F7F6F2] dark:bg-slate-950 border-stone-200 dark:border-slate-800 text-stone-600 dark:text-slate-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleAllowedId(app.id)}
                    className="w-3.5 h-3.5 accent-teal-700 rounded"
                  />
                  <span className="truncate font-medium">
                    CH{app.channel} · {app.name}
                  </span>
                </label>
              );
            })}
          </div>
          {fieldErrors.allowlist && (
            <p className="text-xs text-red-600 dark:text-red-400">{fieldErrors.allowlist}</p>
          )}

          <div className="grid grid-cols-2 gap-3 text-xs pt-1">
            <div>
              <label
                htmlFor="max-age-input"
                className="block text-stone-600 dark:text-slate-400 mb-1"
              >
                Snapshot Freshness Limit (5–300s)
              </label>
              <input
                id="max-age-input"
                type="number"
                min={5}
                max={300}
                value={maxAgeSeconds}
                onChange={(e) => setMaxAgeSeconds(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-mono"
              />
            </div>

            <div>
              <label
                htmlFor="min-switch-input"
                className="block text-stone-600 dark:text-slate-400 mb-1"
              >
                Base Relay Switch Guard (2–3600s)
              </label>
              <input
                id="min-switch-input"
                type="number"
                min={2}
                max={3600}
                value={minSwitchSeconds}
                onChange={(e) => setMinSwitchSeconds(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-mono"
              />
            </div>
          </div>
        </section>
      </div>

      {/* Section 4: Recent Automation Decisions */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-sm font-semibold text-stone-900 dark:text-white flex items-center gap-2">
            <Cpu className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <span>Recent Automation Evaluations</span>
          </h2>
          <span className="text-xs font-mono text-stone-500">
            Latest {Math.min(6, runs.length)} of {runs.length}
          </span>
        </div>

        {runs.length === 0 ? (
          <div className="p-4 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 text-center text-xs text-stone-500 dark:text-slate-400">
            No automation evaluations recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-stone-200 dark:border-slate-800 text-stone-500 dark:text-slate-400">
                  <th className="py-2 pr-4 font-medium">Time</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 px-3 font-medium">Decision Summary</th>
                  <th className="py-2 pl-3 font-medium text-right">Relay Command</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200/70 dark:divide-slate-800 font-mono">
                {runs.slice(0, 6).map((run) => {
                  const correlatedCmds = commands.filter((c) => run.command_ids.includes(c.id));
                  return (
                    <tr key={run.id}>
                      <td className="py-2.5 pr-4 tabular-nums whitespace-nowrap text-stone-600 dark:text-slate-300">
                        {formatEpochTime(run.created, preferences.timezone)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`font-semibold uppercase ${
                            run.status === 'completed'
                              ? 'text-teal-700 dark:text-teal-400'
                              : run.status === 'skipped'
                                ? 'text-stone-500'
                                : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {run.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-sans text-stone-800 dark:text-slate-200">
                        {run.detail}
                      </td>
                      <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                        {correlatedCmds.length === 0 ? (
                          <span className="text-stone-400">—</span>
                        ) : (
                          correlatedCmds.map((c) => (
                            <span
                              key={c.id}
                              className={`ml-2 font-semibold ${
                                c.status === 'acknowledged'
                                  ? 'text-teal-700 dark:text-teal-400'
                                  : c.status === 'pending'
                                    ? 'text-amber-600'
                                    : 'text-red-600'
                              }`}
                            >
                              {c.status.toUpperCase()}
                            </span>
                          ))
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
