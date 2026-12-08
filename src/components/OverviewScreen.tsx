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
  CheckCircle2,
  Clock,
  Lightbulb,
  Fan,
  Power,
  Plug,
  ArrowUpRight,
  RefreshCw,
  Code2,
  Cpu,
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
  formatIsoTime,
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
  onNavigate: (tab: string) => void;
}

export const OverviewScreen: React.FC<OverviewScreenProps> = ({
  device,
  appliances,
  snapshot,
  automation,
  latestRun,
  recentEvents,
  recentCommands,
  energySummary,
  simulator,
  preferences,
  backendReachable,
  pendingRequests,
  onToggleAppliance,
  onToggleAutomationMode,
  onUpdateSimulator,
  onNavigate,
}) => {
  const [showRawSnapshot, setShowRawSnapshot] = useState(false);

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

  // Determine attention items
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
      text: 'ESP32 clock is marked unreliable (NTP unsynchronized). Timestamps use backend receipt time; automatic rules are paused unless explicitly permitted.',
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
      {/* Top Status & Room Context Header */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-slate-400 mb-1.5">
              <span>Room: {formatRoomName(device?.room_id)}</span>
              <span aria-hidden="true">·</span>
              <span>Controller ID: {device?.id || 'Unassigned'}</span>
              <span aria-hidden="true">·</span>
              <span>
                Source:{' '}
                <strong className="font-medium text-stone-800 dark:text-slate-200">
                  {snapshot?.source || device?.data_source || 'unknown'}
                </strong>
              </span>
            </div>
            <h1 className="font-display text-2xl font-bold text-stone-900 dark:text-white tracking-tight">
              {device?.name || 'Smart Home Prototype'} — Room Overview
            </h1>
          </div>

          {/* Immediate 4-Question Status Summary Strip */}
          <div className="flex flex-wrap items-center gap-4 text-xs border-t lg:border-t-0 pt-3 lg:pt-0 border-stone-200/70 dark:border-slate-800">
            <div className="flex items-center gap-2">
              {device?.online && backendReachable ? (
                <Wifi className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              ) : (
                <WifiOff className="w-4 h-4 text-red-600 dark:text-red-400" />
              )}
              <div>
                <div className="font-semibold text-stone-900 dark:text-white">
                  {!backendReachable
                    ? 'Backend Unreachable'
                    : device?.online
                      ? 'Controller Online'
                      : 'Controller Offline'}
                </div>
                <div className="text-stone-500 dark:text-slate-400 font-mono tabular-nums">
                  Last seen: {lastSeenInfo.label}
                </div>
              </div>
            </div>

            <span className="text-stone-300 dark:text-slate-700 hidden sm:inline" aria-hidden="true">
              |
            </span>

            <div>
              <div className="font-semibold text-stone-900 dark:text-white tabular-nums">
                {activeAppliancesCount} of {appliances.length || 4} Appliances ON
              </div>
              <div className="text-stone-500 dark:text-slate-400">
                Mode:{' '}
                <span className="font-medium text-stone-800 dark:text-slate-200 capitalize">
                  {automation?.mode || 'manual'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                onToggleAutomationMode(automation?.mode === 'automatic' ? 'manual' : 'automatic')
              }
              className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                automation?.mode === 'automatic'
                  ? 'bg-teal-700 text-white hover:bg-teal-800'
                  : 'bg-stone-100 dark:bg-slate-800 text-stone-800 dark:text-slate-200 hover:bg-stone-200 dark:hover:bg-slate-700 border border-stone-300 dark:border-slate-700'
              }`}
            >
              {automation?.mode === 'automatic' ? 'Auto Mode Active (Switch to Manual)' : 'Manual Mode (Enable Auto)'}
            </button>
          </div>
        </div>

        {/* Attention Banner if anything requires attention */}
        {attentionItems.length > 0 ? (
          <div className="mt-5 space-y-2">
            {attentionItems.map((item, idx) => (
              <div
                key={idx}
                role="alert"
                className={`p-3.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-3 ${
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
                    Inspect Details
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-4 pt-3 border-t border-stone-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <span>
                All sensors reporting normally. No unacknowledged command failures or safety interlock alerts.
              </span>
            </div>
            <span className="font-mono tabular-nums">
              Snapshot age: {snapshotAgeInfo.label} ({formatIsoTime(snapshot?.effective_at, preferences.timezone)})
            </span>
          </div>
        )}
      </section>

      {/* Environmental & Motion / Door Status Grid (BME280 + PIR + MC-38) */}
      <section aria-label="Room Environmental Conditions">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white">
            Environmental & Sensor Readings
          </h2>
          <div className="text-xs text-stone-500 dark:text-slate-400 font-mono tabular-nums">
            <span>Clock: {snapshot?.clock_status || 'reliable'}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>Basis: {snapshot?.timestamp_basis || 'device'}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {/* Temperature (BME280) */}
          <div className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400 mb-2">
              <span>Temperature (BME280)</span>
              <Thermometer className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div className="font-mono text-2xl font-bold text-stone-900 dark:text-white tabular-nums">
              {formatTemp(snapshot?.readings.temperature_c, preferences.tempUnit)}
            </div>
            <div className="mt-2 text-xs text-stone-500 dark:text-slate-400 flex items-center justify-between">
              <span>
                {snapshot?.readings.temperature_c !== null &&
                snapshot?.readings.temperature_c !== undefined
                  ? snapshot.readings.temperature_c >= 28
                    ? 'Above 28 °C fan threshold'
                    : 'Within normal range'
                  : 'Sensor unavailable'}
              </span>
              {isReadingStale && <span className="text-amber-600 dark:text-amber-400 font-medium">Stale</span>}
            </div>
          </div>

          {/* Humidity (BME280) */}
          <div className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400 mb-2">
              <span>Relative Humidity</span>
              <Droplets className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div className="font-mono text-2xl font-bold text-stone-900 dark:text-white tabular-nums">
              {formatNumber(snapshot?.readings.humidity_pct, 1, '% RH')}
            </div>
            <div className="mt-2 text-xs text-stone-500 dark:text-slate-400">
              BME280 digital humidity channel
            </div>
          </div>

          {/* Atmospheric Pressure (BME280) */}
          <div className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400 mb-2">
              <span>Atmospheric Pressure</span>
              <Gauge className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div className="font-mono text-2xl font-bold text-stone-900 dark:text-white tabular-nums">
              {formatNumber(snapshot?.readings.pressure_hpa, 1, 'hPa')}
            </div>
            <div className="mt-2 text-xs text-stone-500 dark:text-slate-400">
              Valid range: 300–1100 hPa
            </div>
          </div>

          {/* PIR Motion Status — Phrased accurately per review guidelines */}
          <div className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400 mb-2">
              <span>PIR Infrared Sensor</span>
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
                ? 'Sensor Unavailable'
                : snapshot.readings.motion
                  ? 'Motion detected'
                  : 'No recent motion'}
            </div>
            <div className="mt-2 text-[11px] text-stone-500 dark:text-slate-400 leading-tight">
              Detects infrared movement only; does not count people or guarantee room occupancy.
            </div>
          </div>

          {/* MC-38 Magnetic Door/Window Contact */}
          <div className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400 mb-2">
              <span>MC-38 Door Contact</span>
              {snapshot?.readings.door_open ? (
                <DoorOpen className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              ) : (
                <DoorClosed className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              )}
            </div>
            <div className="font-display text-lg font-bold text-stone-900 dark:text-white">
              {snapshot?.readings.door_open === null || snapshot?.readings.door_open === undefined
                ? 'Contact Unavailable'
                : snapshot.readings.door_open
                  ? 'Door Open'
                  : 'Door Closed'}
            </div>
            <div className="mt-2 text-xs text-stone-500 dark:text-slate-400">
              Magnetic reed switch state
            </div>
          </div>
        </div>
      </section>

      {/* Main Two-Column Section: 4-Channel Appliance Controls + Miniature House & Energy Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left 7 Cols: Quick 4-Channel Relay Controls */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white">
                  Relay Appliance Controls (6 Configured Channels)
                </h2>
                <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                  Reported state updates only after ESP32 command acknowledgement or telemetry
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('devices')}
                className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>All Device Details</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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
                    className={`p-4 rounded-xl border transition-colors flex flex-col justify-between ${
                      isConfirmedOn
                        ? 'bg-teal-50/40 dark:bg-teal-950/20 border-teal-600/40 dark:border-teal-700/60'
                        : 'bg-[#F7F6F2]/60 dark:bg-slate-950/60 border-stone-200/90 dark:border-slate-800'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-9 h-9 rounded-lg flex items-center justify-center ${
                              isConfirmedOn
                                ? 'bg-teal-700 text-white'
                                : 'bg-stone-200/80 dark:bg-slate-800 text-stone-600 dark:text-slate-300'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <h3 className="font-display text-sm font-semibold text-stone-900 dark:text-white">
                              {app.name}
                            </h3>
                            <div className="text-[11px] text-stone-500 dark:text-slate-400 font-mono">
                              CH {app.channel} · ID #{app.id}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => onToggleAppliance(app, !isConfirmedOn)}
                          aria-label={`Switch ${app.name} ${isConfirmedOn ? 'OFF' : 'ON'}`}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                            isPending
                              ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 cursor-not-allowed'
                              : isConfirmedOn
                                ? 'bg-teal-700 hover:bg-teal-800 text-white'
                                : 'bg-stone-900 dark:bg-slate-800 hover:bg-stone-800 dark:hover:bg-slate-700 text-white'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                          <span>
                            {isPending
                              ? `Pending ${requestedState ? 'ON' : 'OFF'}...`
                              : isConfirmedOn
                                ? 'Turn OFF'
                                : 'Turn ON'}
                          </span>
                        </button>
                      </div>

                      {/* Reported vs Requested state distinction */}
                      <div className="pt-2.5 border-t border-stone-200/70 dark:border-slate-800/80 flex items-center justify-between text-xs">
                        <div>
                          <span className="text-stone-500 dark:text-slate-400">Reported: </span>
                          <span
                            className={`font-mono font-semibold ${
                              app.reported === null
                                ? 'text-stone-500'
                                : app.reported
                                  ? 'text-teal-700 dark:text-teal-400'
                                  : 'text-stone-700 dark:text-slate-300'
                            }`}
                          >
                            {app.reported === null ? 'UNKNOWN' : app.reported ? 'ON' : 'OFF'}
                          </span>
                        </div>
                        <span className="text-[11px] text-stone-500 dark:text-slate-400 font-mono tabular-nums">
                          {app.reported_at
                            ? formatEpochTime(app.reported_at, preferences.timezone)
                            : 'Unconfirmed'}
                        </span>
                      </div>

                      {isPending && (
                        <div className="mt-2 text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1.5 font-mono">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>
                            Requested {requestedState ? 'ON' : 'OFF'} (202 Queued · awaiting ESP32 ACK)
                          </span>
                        </div>
                      )}

                      {localPending?.error && (
                        <div className="mt-2 p-2 rounded bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/70 text-[11px] text-red-800 dark:text-red-200 flex items-center justify-between gap-2">
                          <span>{localPending.error}</span>
                          <button
                            type="button"
                            onClick={() =>
                              onToggleAppliance(app, localPending.targetState, localPending.requestKey)
                            }
                            className="font-semibold underline flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" /> Retry
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Latest Replaceable Algorithm Run Summary */}
          <div className="mt-5 pt-4 border-t border-stone-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-start gap-2.5">
              <Cpu className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-stone-900 dark:text-white">
                  Latest Algorithm Evaluation ({automation?.adapter || 'mock'}):
                </span>{' '}
                {latestRun ? (
                  <span className="text-stone-600 dark:text-slate-300">
                    Status <strong className="font-mono uppercase">{latestRun.status}</strong> at{' '}
                    {formatEpochTime(latestRun.created, preferences.timezone)} —{' '}
                    {latestRun.detail || 'No actions queued'}
                  </span>
                ) : (
                  <span className="text-stone-500 dark:text-slate-400">
                    No algorithm evaluation run recorded yet.
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('automation')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Configure Rules
            </button>
          </div>
        </section>

        {/* Right 5 Cols: Interactive Animated Simulated House & Compact PZEM-004T Energy Summary */}
        <div className="lg:col-span-5 flex flex-col gap-6 justify-between">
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

          {/* Compact Energy Summary (PZEM-004T Whole Monitored Circuit) */}
          <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-stone-900 dark:text-white flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  <span>PZEM-004T Energy Summary</span>
                </h2>
                <p className="text-xs text-stone-500 dark:text-slate-400">
                  Scope: Whole monitored circuit (shared controller meter)
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('energy')}
                className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>Energy Report</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {snapshot?.energy ? (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/70 dark:border-slate-800">
                    <div className="text-[11px] text-stone-500 dark:text-slate-400">Active Power</div>
                    <div className="font-mono text-base font-bold text-stone-900 dark:text-white tabular-nums mt-0.5">
                      {formatNumber(snapshot.energy.power_w, 1, 'W')}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/70 dark:border-slate-800">
                    <div className="text-[11px] text-stone-500 dark:text-slate-400">Meter Total</div>
                    <div className="font-mono text-base font-bold text-stone-900 dark:text-white tabular-nums mt-0.5">
                      {formatNumber(snapshot.energy.energy_kwh, 3, 'kWh')}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/70 dark:border-slate-800">
                    <div className="text-[11px] text-stone-500 dark:text-slate-400">7-Day Est. Cost</div>
                    <div className="font-mono text-base font-bold text-teal-700 dark:text-teal-400 tabular-nums mt-0.5">
                      {energySummary
                        ? `${preferences.currencySymbol}${(
                            energySummary.total_energy_kwh * preferences.tariffInr
                          ).toFixed(2)}`
                        : '—'}
                    </div>
                  </div>
                </div>

                {/* Live Budget Specifier Status Strip */}
                {automation?.budget_telemetry && (
                  <div className="p-3 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/80 dark:border-slate-800 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-stone-900 dark:text-white">
                        Budget Optimizer ({automation.budget_telemetry.budget_period}):
                      </span>{' '}
                      <span className="font-mono text-stone-600 dark:text-slate-300">
                        {preferences.currencySymbol}
                        {automation.budget_telemetry.spent_cost.toFixed(2)} spent · proj.{' '}
                        {preferences.currencySymbol}
                        {automation.budget_telemetry.projected_cost.toFixed(2)} /{' '}
                        {preferences.currencySymbol}
                        {automation.budget_telemetry.budget_limit_cost.toFixed(2)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('automation')}
                      className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold uppercase cursor-pointer ${
                        automation.budget_telemetry.state === 'budget_exceeded'
                          ? 'bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300'
                          : automation.budget_telemetry.state === 'optimizing_proactive'
                            ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                            : 'bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300'
                      }`}
                    >
                      {automation.budget_telemetry.state === 'budget_exceeded'
                        ? 'Shedding Loads'
                        : automation.budget_telemetry.state === 'optimizing_proactive'
                          ? 'Eco Optimizing'
                          : 'Within Budget'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 text-xs text-stone-500 dark:text-slate-400">
                No electrical measurements present in the latest snapshot (`energy: null`).
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Recent Relevant Events & Expandable Technical Snapshot Contract */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-semibold text-stone-900 dark:text-white">
              Recent Activity & Audit Events
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('activity')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>Full Event Log</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentEvents.length === 0 ? (
            <p className="text-xs text-stone-500 dark:text-slate-400 py-4">
              No events recorded for this controller yet.
            </p>
          ) : (
            <div className="divide-y divide-stone-200/70 dark:divide-slate-800 text-xs">
              {recentEvents.slice(0, 5).map((ev) => (
                <div key={ev.id} className="py-2.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-stone-500 dark:text-slate-400 shrink-0">
                      {ev.kind}
                    </span>
                    <span className="text-stone-400" aria-hidden="true">·</span>
                    <span className="text-stone-800 dark:text-slate-200 truncate">{ev.message}</span>
                  </div>
                  <span className="font-mono text-stone-500 dark:text-slate-400 tabular-nums shrink-0">
                    {formatEpochTime(ev.created, preferences.timezone)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Expandable Technical Contract Inspector */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-sm font-semibold text-stone-900 dark:text-white flex items-center gap-1.5">
                  <Code2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  <span>Canonical Snapshot Contract (v1.0)</span>
                </h2>
                <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                  Immutable JSON passed from `POST /telemetry` to the algorithm adapter
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRawSnapshot(!showRawSnapshot)}
                className="px-2.5 py-1 text-xs font-medium rounded bg-stone-100 dark:bg-slate-800 text-stone-800 dark:text-slate-200 hover:bg-stone-200 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap shrink-0"
              >
                {showRawSnapshot ? 'Hide JSON' : 'Inspect JSON'}
              </button>
            </div>

            <div className="mt-3 text-xs text-stone-600 dark:text-slate-300 space-y-1 font-mono">
              <div>snapshot_id: {snapshot?.snapshot_id || 'None'}</div>
              <div>reading_id: {snapshot?.reading_id || 'None'}</div>
              <div>received_at: {snapshot?.received_at || 'None'}</div>
            </div>

            {showRawSnapshot && snapshot && (
              <pre className="mt-3 p-3 rounded-lg bg-stone-950 text-stone-100 font-mono text-[11px] overflow-x-auto max-h-56">
                {JSON.stringify(snapshot, null, 2)}
              </pre>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
