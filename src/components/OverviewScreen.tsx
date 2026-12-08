import React, { useState } from 'react';
import {
  Wifi,
  WifiOff,
  Thermometer,
  Droplets,
  Gauge,
  Activity,
  DoorOpen,
  DoorClosed,
  Zap,
  AlertTriangle,
  Clock,
  Lightbulb,
  Fan,
  Power,
  Plug,
  ArrowUpRight,
  RefreshCw,
  Wind,
} from 'lucide-react';
import {
  Appliance,
  AutomationConfigResponse,
  AutomationRun,
  Command,
  Device,
  EnergySummary,
  EventRow,
  SensorSnapshot,
  SimulatorState,
  UserPreferences,
} from '../types/smartHome';
import {
  formatEpochTime,
  formatNumber,
  formatRelativeAge,
  formatRoomName,
  formatTemp,
} from '../utils/formatters';
import { SimulatedHouseView } from './SimulatedHouseView';

interface OverviewScreenProps {
  device: Device | null;
  appliances: Appliance[];
  snapshot: SensorSnapshot | null;
  automation: AutomationConfigResponse | null;
  latestRun: AutomationRun | null;
  recentEvents: EventRow[];
  recentCommands: Command[];
  energySummary: EnergySummary | null;
  simulator: SimulatorState | null;
  preferences: UserPreferences;
  backendReachable: boolean;
  pendingRequests: Record<number, { targetState: boolean; requestKey: string; error?: string }>;
  onToggleAppliance: (appliance: Appliance, desiredState: boolean, retryKey?: string) => Promise<void>;
  onToggleAutomationMode: (newMode: 'manual' | 'automatic') => Promise<void>;
  onUpdateSimulator: (patch: Partial<SimulatorState>) => Promise<void>;
  onCalibrateTemperature?: (payload?: {
    target_temperature_c?: number;
    start_temperature_c?: number;
  }) => Promise<SimulatorState & { message?: string }>;
  onNavigate: (tab: string) => void;
}

export const OverviewScreen: React.FC<OverviewScreenProps> = ({
  device,
  appliances,
  snapshot,
  automation,
  recentCommands,
  energySummary,
  simulator,
  preferences,
  backendReachable,
  pendingRequests,
  onToggleAppliance,
  onToggleAutomationMode,
  onUpdateSimulator,
  onCalibrateTemperature,
  onNavigate,
}) => {
  const [calibratingTemp, setCalibratingTemp] = useState(false);
  const [calibrationBanner, setCalibrationBanner] = useState<string | null>(null);

  const targetTempC =
    simulator?.calibration_target_temp_c ??
    automation?.rules?.target_temperature_c ??
    24.0;
  const tempToleranceC = automation?.rules?.temp_tolerance_c ?? 0.8;
  const currentTempC =
    snapshot?.readings.temperature_c ?? simulator?.temperature_c ?? 26.8;
  const calibrationActive = Boolean(simulator?.calibration_active);
  const calibrationProgressPct =
    simulator?.calibration_progress_pct ??
    (Math.abs(currentTempC - targetTempC) <= 0.2 ? 100 : null);
  const estSecToTarget = simulator?.estimated_time_to_target_s ?? null;
  const thermalRate = simulator?.thermal_rate_c_per_tick ?? 0;
  const ch2FanApp = appliances.find((a) => a.channel === 2);
  const ch5AcApp = appliances.find((a) => a.channel === 5);
  const isFanOn = Boolean(ch2FanApp?.reported);
  const isAcOn = Boolean(ch5AcApp?.reported);
  const withinTargetBand = Math.abs(currentTempC - targetTempC) <= tempToleranceC;

  const formatEtaLabel = (sec: number | null) => {
    if (sec === null) return null;
    if (sec <= 0) return 'At Target (0s)';
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? `~${m}m ${s}s remaining` : `~${s}s remaining`;
  };

  const handleStartCalibration = async (customTargetC?: number) => {
    if (!onCalibrateTemperature) return;
    setCalibratingTemp(true);
    try {
      const res = await onCalibrateTemperature({
        target_temperature_c: customTargetC ?? targetTempC,
      });
      if (res?.message) {
        setCalibrationBanner(res.message);
      }
    } finally {
      setCalibratingTemp(false);
    }
  };

  const lastSeenInfo = formatRelativeAge(device?.last_seen);
  const snapshotEffectiveSec = snapshot?.effective_at
    ? Date.parse(snapshot.effective_at) / 1000
    : null;
  const snapshotAgeInfo = formatRelativeAge(snapshotEffectiveSec);
  const isReadingStale =
    snapshotAgeInfo.ageSeconds !== null &&
    snapshotAgeInfo.ageSeconds > preferences.staleThresholdSeconds;

  const activeAppliancesCount = appliances.filter((a) => a.reported === true).length;
  const failedOrExpiredRecent = recentCommands.filter(
    (c) =>
      (c.status === 'failed' || c.status === 'expired') &&
      Date.now() / 1000 - c.created < 180
  );

  const attentionItems: Array<{ severity: 'error' | 'warning'; text: string; actionTab?: string }> = [];
  if (!backendReachable) {
    attentionItems.push({
      severity: 'error',
      text: 'Backend API is currently unreachable. Showing last cached household state.',
      actionTab: 'settings',
    });
  } else if (device && !device.online) {
    attentionItems.push({
      severity: 'error',
      text: `Controller "${device.name}" is offline (last heartbeat ${lastSeenInfo.label}). New commands will remain pending until reconnection or 30s expiry.`,
      actionTab: 'devices',
    });
  }
  if (isReadingStale) {
    attentionItems.push({
      severity: 'warning',
      text: `Sensor readings are stale (measured ${snapshotAgeInfo.label}, threshold ${preferences.staleThresholdSeconds}s).`,
    });
  }
  if (snapshot?.clock_status === 'unreliable') {
    attentionItems.push({
      severity: 'warning',
      text: 'ESP32 clock is marked unreliable. Timestamps use backend receipt time.',
      actionTab: 'automation',
    });
  }
  if (failedOrExpiredRecent.length > 0) {
    const latestFail = failedOrExpiredRecent[0];
    const appName =
      appliances.find((a) => a.id === latestFail.appliance_id)?.name ||
      `Appliance #${latestFail.appliance_id}`;
    attentionItems.push({
      severity: 'error',
      text: `Recent command for ${appName} ${latestFail.status}: ${
        latestFail.reason || 'Controller did not confirm within 30 seconds'
      }.`,
      actionTab: 'devices',
    });
  }

  const getChannelIcon = (channel: number) => {
    switch (channel) {
      case 1:
        return Lightbulb;
      case 2:
        return Fan;
      case 3:
        return Lightbulb;
      case 5:
        return Wind;
      case 6:
        return RefreshCw;
      default:
        return Plug;
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Room Header */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-slate-400 mb-1">
              <span>{formatRoomName(device?.room_id)}</span>
              <span aria-hidden="true">·</span>
              <span>{activeAppliancesCount} of {appliances.length || 6} Channels Active</span>
              <span aria-hidden="true">·</span>
              <span>
                Target Setpoint:{' '}
                <strong className="font-mono text-stone-800 dark:text-slate-200">
                  {targetTempC.toFixed(1)} °C ± {tempToleranceC.toFixed(1)} °C
                </strong>
              </span>
            </div>
            <h1 className="font-display text-2xl font-bold text-stone-900 dark:text-white tracking-tight">
              {device?.name || 'Smart Home Controller'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-2 pr-2">
              {device?.online && backendReachable ? (
                <Wifi className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              ) : (
                <WifiOff className="w-4 h-4 text-red-600 dark:text-red-400" />
              )}
              <span className="font-medium text-stone-800 dark:text-slate-200">
                {!backendReachable
                  ? 'Backend Unreachable'
                  : device?.online
                    ? 'Online'
                    : 'Offline'}
              </span>
            </div>

            {onCalibrateTemperature && (
              <button
                type="button"
                disabled={calibratingTemp}
                onClick={() => handleStartCalibration()}
                className="px-3.5 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-800 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <Wind className={`w-3.5 h-3.5 ${calibrationActive ? 'animate-spin' : ''}`} />
                <span>
                  {calibratingTemp
                    ? 'Starting Calibration...'
                    : calibrationActive
                      ? `Calibrating to ${targetTempC.toFixed(1)}°C (${formatEtaLabel(estSecToTarget) || 'active'})`
                      : Math.abs(currentTempC - targetTempC) <= 0.35
                        ? `Re-Calibrate to ${targetTempC.toFixed(1)}°C`
                        : `Calibrate to ${targetTempC.toFixed(1)}°C`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                onToggleAutomationMode(automation?.mode === 'automatic' ? 'manual' : 'automatic')
              }
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                automation?.mode === 'automatic'
                  ? 'bg-teal-700 text-white hover:bg-teal-800'
                  : 'bg-stone-100 dark:bg-slate-800 text-stone-800 dark:text-slate-200 hover:bg-stone-200 dark:hover:bg-slate-700 border border-stone-300 dark:border-slate-700'
              }`}
            >
              {automation?.mode === 'automatic' ? 'Auto Mode: ON' : 'Manual Mode'}
            </button>
          </div>
        </div>

        {/* Attention Banner only when an alert exists */}
        {attentionItems.length > 0 && (
          <div className="mt-4 pt-4 border-t border-stone-200/70 dark:border-slate-800 space-y-2">
            {attentionItems.map((item, idx) => (
              <div
                key={idx}
                role="alert"
                className={`p-3 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-3 ${
                  item.severity === 'error'
                    ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/80 text-red-900 dark:text-red-200'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/80 text-amber-900 dark:text-amber-200'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 ${
                      item.severity === 'error'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  />
                  <span>{item.text}</span>
                </div>
                {item.actionTab && (
                  <button
                    type="button"
                    onClick={() => onNavigate(item.actionTab!)}
                    className="font-semibold underline hover:opacity-80 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Inspect
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Environmental & Sensor Strip */}
      <section aria-label="Room Environmental Conditions" className="space-y-3">
        {(calibrationActive || calibrationBanner) && (
          <div className="p-3.5 rounded-xl bg-cyan-50/90 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800/80 text-xs text-cyan-950 dark:text-cyan-100 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                <Thermometer className="w-4 h-4 text-cyan-700 dark:text-cyan-400 shrink-0" />
                <span>
                  {calibrationActive
                    ? `Thermal Calibration Active: ${
                        simulator?.calibration_start_temp_c?.toFixed(1) ?? currentTempC.toFixed(1)
                      }°C → ${targetTempC.toFixed(1)}°C (${
                        isAcOn && isFanOn
                          ? 'AC + Fan ON'
                          : isAcOn
                            ? 'AC ON'
                            : isFanOn
                              ? 'Fan ON'
                              : 'Passive Drift'
                      })`
                    : calibrationBanner}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
                <span>
                  Rate: {thermalRate > 0 ? `+${thermalRate.toFixed(3)}` : thermalRate.toFixed(3)} °C/tick
                </span>
                {isAcOn && estSecToTarget !== null && (
                  <span className="font-semibold text-cyan-800 dark:text-cyan-300">
                    {formatEtaLabel(estSecToTarget)}
                  </span>
                )}
                {calibrationBanner && !calibrationActive && (
                  <button
                    type="button"
                    onClick={() => setCalibrationBanner(null)}
                    className="underline text-cyan-800 dark:text-cyan-300 cursor-pointer"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            </div>

            {calibrationActive && calibrationProgressPct !== null && (
              <div className="w-full h-1.5 rounded-full bg-cyan-200/70 dark:bg-cyan-900/60 overflow-hidden">
                <div
                  style={{ width: `${Math.min(100, Math.max(4, calibrationProgressPct))}%` }}
                  className="h-full bg-cyan-600 dark:bg-cyan-400 transition-all duration-500"
                />
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {/* Temperature */}
          <div className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400 mb-1.5">
              <span>Room Temperature</span>
              <Thermometer
                className={`w-4 h-4 ${
                  isAcOn
                    ? 'text-cyan-600 dark:text-cyan-400'
                    : currentTempC > targetTempC + tempToleranceC
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-teal-600 dark:text-teal-400'
                }`}
              />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <div className="font-mono text-2xl font-bold text-stone-900 dark:text-white tabular-nums">
                {formatTemp(snapshot?.readings.temperature_c, preferences.tempUnit)}
              </div>
              <span className="font-mono text-[11px] text-cyan-700 dark:text-cyan-400 font-semibold">
                Target {targetTempC.toFixed(1)}°C
              </span>
            </div>
            <div className="mt-2 space-y-1">
              <div className="w-full h-1.5 rounded-full bg-stone-200 dark:bg-slate-800 overflow-hidden">
                <div
                  style={{
                    width: `${Math.min(100, Math.max(8, ((currentTempC - 18) / 16) * 100))}%`,
                  }}
                  className={`h-full transition-all duration-500 ${
                    isAcOn
                      ? 'bg-cyan-600 dark:bg-cyan-400'
                      : withinTargetBand
                        ? 'bg-teal-600 dark:bg-teal-400'
                        : currentTempC > targetTempC + tempToleranceC
                          ? 'bg-amber-500'
                          : 'bg-sky-500'
                  }`}
                />
              </div>
              <div className="text-[11px] text-stone-500 dark:text-slate-400">
                {isAcOn
                  ? `AC Cooling (${formatEtaLabel(estSecToTarget) || 'active'})`
                  : withinTargetBand
                    ? isFanOn
                      ? `Fan holding ${targetTempC.toFixed(1)}°C`
                      : `At ${targetTempC.toFixed(1)}°C target`
                    : currentTempC > targetTempC + tempToleranceC
                      ? isFanOn
                        ? 'Warm · Fan ON (AC OFF)'
                        : 'Warm · AC & Fan OFF'
                      : 'Below setpoint'}
              </div>
            </div>
          </div>

          {/* Humidity */}
          <div className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400 mb-1.5">
              <span>Relative Humidity</span>
              <Droplets className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div className="font-mono text-2xl font-bold text-stone-900 dark:text-white tabular-nums">
              {formatNumber(snapshot?.readings.humidity_pct, 1, '% RH')}
            </div>
            <div className="mt-2 text-[11px] text-stone-500 dark:text-slate-400">
              {isAcOn ? 'Dehumidifying while AC active' : 'Indoor ambient humidity'}
            </div>
          </div>

          {/* Atmospheric Pressure */}
          <div className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400 mb-1.5">
              <span>Pressure</span>
              <Gauge className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div className="font-mono text-2xl font-bold text-stone-900 dark:text-white tabular-nums">
              {formatNumber(snapshot?.readings.pressure_hpa, 1, 'hPa')}
            </div>
            <div className="mt-2 text-[11px] text-stone-500 dark:text-slate-400">
              Barometric sensor
            </div>
          </div>

          {/* PIR Motion */}
          <div className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400 mb-1.5">
              <span>Motion Sensor</span>
              <Activity
                className={`w-4 h-4 ${
                  snapshot?.readings.motion
                    ? 'text-teal-600 dark:text-teal-400'
                    : 'text-stone-400 dark:text-slate-500'
                }`}
              />
            </div>
            <div className="font-display text-lg font-bold text-stone-900 dark:text-white">
              {snapshot?.readings.motion === null || snapshot?.readings.motion === undefined
                ? 'Unavailable'
                : snapshot.readings.motion
                  ? 'Motion Detected'
                  : 'No Motion'}
            </div>
            <div className="mt-2 text-[11px] text-stone-500 dark:text-slate-400">
              Controls CH1 Room Light in Auto mode
            </div>
          </div>

          {/* Door Contact */}
          <div className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400 mb-1.5">
              <span>Door Contact</span>
              {snapshot?.readings.door_open ? (
                <DoorOpen className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              ) : (
                <DoorClosed className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              )}
            </div>
            <div className="font-display text-lg font-bold text-stone-900 dark:text-white">
              {snapshot?.readings.door_open === null || snapshot?.readings.door_open === undefined
                ? 'Unavailable'
                : snapshot.readings.door_open
                  ? 'Door Open'
                  : 'Door Closed'}
            </div>
            <div className="mt-2 text-[11px] text-stone-500 dark:text-slate-400">
              {snapshot?.readings.door_open ? 'Increased ambient heat drift' : 'Room envelope sealed'}
            </div>
          </div>
        </div>
      </section>

      {/* Main Two-Column Section: Interactive House Floorplan + Quick Appliance & Energy Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left 7 Cols: Interactive Simulated Miniature House */}
        <div className="lg:col-span-7 flex flex-col">
          <SimulatedHouseView
            device={device}
            appliances={appliances}
            snapshot={snapshot}
            automation={automation}
            simulator={simulator}
            preferences={preferences}
            pendingRequests={pendingRequests}
            onToggleAppliance={onToggleAppliance}
            onUpdateSimulator={onUpdateSimulator}
          />
        </div>

        {/* Right 5 Cols: Quick 6-Channel Relay Switches + Live Circuit Power Summary */}
        <div className="lg:col-span-5 flex flex-col gap-6 justify-between">
          <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3.5">
                <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white">
                  Appliance Channels
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('devices')}
                  className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Channel History</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {appliances.map((app) => {
                  const Icon = getChannelIcon(app.channel);
                  const localPending = pendingRequests[app.id];
                  const pendingCmd = app.pending_command;
                  const isPending = Boolean(pendingCmd || (localPending && !localPending.error));
                  const requestedState = pendingCmd
                    ? pendingCmd.state
                    : localPending
                      ? localPending.targetState
                      : null;
                  const isConfirmedOn = app.reported === true;

                  return (
                    <div
                      key={app.id}
                      className={`p-3 rounded-xl border transition-colors flex flex-col justify-between ${
                        isConfirmedOn
                          ? 'bg-teal-50/40 dark:bg-teal-950/20 border-teal-600/40 dark:border-teal-700/60'
                          : 'bg-[#F7F6F2]/60 dark:bg-slate-950/60 border-stone-200/90 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              isConfirmedOn
                                ? 'bg-teal-700 text-white'
                                : 'bg-stone-200/80 dark:bg-slate-800 text-stone-600 dark:text-slate-300'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-display text-xs font-semibold text-stone-900 dark:text-white truncate">
                              {app.name}
                            </h3>
                            <div className="text-[11px] text-stone-500 dark:text-slate-400 font-mono">
                              CH{app.channel} ·{' '}
                              <span
                                className={
                                  isConfirmedOn
                                    ? 'text-teal-700 dark:text-teal-400 font-semibold'
                                    : 'text-stone-500'
                                }
                              >
                                {app.reported === null ? 'UNKNOWN' : isConfirmedOn ? 'ON' : 'OFF'}
                              </span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => onToggleAppliance(app, !isConfirmedOn)}
                          aria-label={`Switch ${app.name} ${isConfirmedOn ? 'OFF' : 'ON'}`}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1 ${
                            isPending
                              ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 cursor-not-allowed'
                              : isConfirmedOn
                                ? 'bg-teal-700 hover:bg-teal-800 text-white'
                                : 'bg-stone-900 dark:bg-slate-800 hover:bg-stone-800 dark:hover:bg-slate-700 text-white'
                          }`}
                        >
                          <Power className="w-3 h-3" />
                          <span>
                            {isPending
                              ? `${requestedState ? 'ON' : 'OFF'}...`
                              : isConfirmedOn
                                ? 'OFF'
                                : 'ON'}
                          </span>
                        </button>
                      </div>

                      {isPending && (
                        <div className="mt-2 text-[10px] text-amber-700 dark:text-amber-300 flex items-center gap-1 font-mono">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>Awaiting ESP32 ACK...</span>
                        </div>
                      )}

                      {localPending?.error && (
                        <div className="mt-2 p-1.5 rounded bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/70 text-[10px] text-red-800 dark:text-red-200 flex items-center justify-between gap-2">
                          <span className="truncate">{localPending.error}</span>
                          <button
                            type="button"
                            onClick={() =>
                              onToggleAppliance(app, localPending.targetState, localPending.requestKey)
                            }
                            className="font-semibold underline shrink-0 cursor-pointer"
                          >
                            Retry
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Compact Energy & Budget Summary */}
          <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-sm font-semibold text-stone-900 dark:text-white flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>Circuit Power & Budget</span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('energy')}
                className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>Energy Analytics</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {snapshot?.energy ? (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="p-2.5 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/70 dark:border-slate-800">
                    <div className="text-[11px] text-stone-500 dark:text-slate-400">Active Load</div>
                    <div className="font-mono text-base font-bold text-stone-900 dark:text-white tabular-nums mt-0.5">
                      {formatNumber(snapshot.energy.power_w, 1, 'W')}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/70 dark:border-slate-800">
                    <div className="text-[11px] text-stone-500 dark:text-slate-400">Meter Total</div>
                    <div className="font-mono text-base font-bold text-stone-900 dark:text-white tabular-nums mt-0.5">
                      {formatNumber(snapshot.energy.energy_kwh, 2, 'kWh')}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/70 dark:border-slate-800">
                    <div className="text-[11px] text-stone-500 dark:text-slate-400">7-Day Cost</div>
                    <div className="font-mono text-base font-bold text-teal-700 dark:text-teal-400 tabular-nums mt-0.5">
                      {energySummary
                        ? `${preferences.currencySymbol}${(
                            energySummary.total_energy_kwh * preferences.tariffInr
                          ).toFixed(2)}`
                        : '—'}
                    </div>
                  </div>
                </div>

                {automation?.budget_telemetry && (
                  <div className="pt-2 border-t border-stone-200/70 dark:border-slate-800 text-xs flex items-center justify-between gap-2">
                    <span className="text-stone-600 dark:text-slate-400 font-mono">
                      Spent: {preferences.currencySymbol}
                      {automation.budget_telemetry.spent_cost.toFixed(2)} /{' '}
                      {preferences.currencySymbol}
                      {automation.budget_telemetry.budget_limit_cost.toFixed(2)} (
                      {automation.budget_telemetry.budget_period})
                    </span>
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        automation.budget_telemetry.state === 'budget_exceeded'
                          ? 'text-red-600 dark:text-red-400'
                          : automation.budget_telemetry.state === 'optimizing_proactive'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-teal-700 dark:text-teal-400'
                      }`}
                    >
                      {automation.budget_telemetry.state === 'budget_exceeded'
                        ? 'Shedding Loads'
                        : automation.budget_telemetry.state === 'optimizing_proactive'
                          ? 'Eco Optimizing'
                          : 'Within Budget'}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-xs text-stone-500 dark:text-slate-400">
                No electrical measurements available.
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
