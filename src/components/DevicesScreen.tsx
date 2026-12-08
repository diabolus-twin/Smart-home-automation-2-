import React, { useState } from 'react';
import {
  Lightbulb,
  Fan,
  Plug,
  Power,
  Clock,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Wifi,
  WifiOff,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  Wind,
} from 'lucide-react';
import {
  Appliance,
  AutomationConfigResponse,
  Command,
  Device,
  SensorSnapshot,
  SimulatorState,
  UserPreferences,
} from '../types/smartHome';
import { formatEpochTime, formatRelativeAge, formatRoomName } from '../utils/formatters';
import { SimulatedHouseView } from './SimulatedHouseView';

interface DevicesScreenProps {
  device: Device | null;
  appliances: Appliance[];
  snapshot: SensorSnapshot | null;
  simulator: SimulatorState | null;
  automation: AutomationConfigResponse | null;
  commands: Command[];
  preferences: UserPreferences;
  pendingRequests: Record<number, { targetState: boolean; requestKey: string; error?: string }>;
  onToggleAppliance: (appliance: Appliance, desiredState: boolean, retryKey?: string) => Promise<void>;
  onUpdateSimulator: (patch: Partial<SimulatorState>) => Promise<void>;
  onAllOff: () => Promise<Array<{ applianceId: number; name: string; outcome: 'queued' | 'already_off' | 'error'; detail: string }>>;
}

export const DevicesScreen: React.FC<DevicesScreenProps> = ({
  device,
  appliances,
  snapshot,
  simulator,
  automation,
  commands,
  preferences,
  pendingRequests,
  onToggleAppliance,
  onUpdateSimulator,
  onAllOff,
}) => {
  const [allOffBusy, setAllOffBusy] = useState(false);
  const [allOffResults, setAllOffResults] = useState<
    Array<{ applianceId: number; name: string; outcome: 'queued' | 'already_off' | 'error'; detail: string }> | null
  >(null);
  const [expandedHistoryId, setExpandedHistoryId] = useState<number | null>(null);

  const handleAllOffClick = async () => {
    setAllOffBusy(true);
    setAllOffResults(null);
    try {
      const results = await onAllOff();
      setAllOffResults(results);
    } finally {
      setAllOffBusy(false);
    }
  };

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

  const lastSeenInfo = formatRelativeAge(device?.last_seen);

  return (
    <div className="space-y-6">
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
      {/* Header & All-Off Batch Control */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-slate-400 mb-1">
              <span>Controller: {device?.name || 'ESP32-WROOM-32'}</span>
              <span aria-hidden="true">·</span>
              <span>Room: {formatRoomName(device?.room_id)}</span>
              <span aria-hidden="true">·</span>
              <span>
                Switching Guard: {automation?.min_switch_seconds ?? 2}s minimum debounce
              </span>
            </div>
            <h1 className="font-display text-2xl font-bold text-stone-900 dark:text-white">
              Appliances & Relay Channel Details (6 Channels)
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={allOffBusy}
              onClick={handleAllOffClick}
              className="px-4 py-2 rounded-lg bg-stone-900 dark:bg-slate-800 hover:bg-stone-800 dark:hover:bg-slate-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Power className="w-3.5 h-3.5 text-red-400" />
              <span>{allOffBusy ? 'Submitting All Off...' : 'Turn All Channels OFF'}</span>
            </button>
          </div>
        </div>

        {/* Hardware Relay Capability Notice */}
        <div className="mt-4 pt-3 border-t border-stone-200/70 dark:border-slate-800 text-xs text-stone-600 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>
            Relay hardware provides binary ON/OFF switching (`StrictBool`) across all 6 appliance channels (Room Light, Ceiling Fan, Porch Light, Auxiliary Load, Air Conditioner, Washing Machine).
          </span>
          <span className="font-mono">
            Command TTL: 30s expiry
          </span>
        </div>

        {/* Per-Device Outcome Report for "All Off" Action */}
        {allOffResults && (
          <div className="mt-4 p-4 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200 dark:border-slate-800">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-semibold text-stone-900 dark:text-white">
                "All Off" Per-Appliance Submission Outcome
              </h2>
              <button
                type="button"
                onClick={() => setAllOffResults(null)}
                className="text-xs text-stone-500 hover:text-stone-900 dark:hover:text-white underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              {allOffResults.map((r) => (
                <div
                  key={r.applianceId}
                  className={`p-2.5 rounded border ${
                    r.outcome === 'error'
                      ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                      : r.outcome === 'queued'
                        ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800 text-teal-900 dark:text-teal-200'
                        : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-800 text-stone-600 dark:text-slate-300'
                  }`}
                >
                  <div className="font-semibold">{r.name}</div>
                  <div className="mt-0.5 text-[11px]">{r.detail}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 4 Configured Appliance Channels Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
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

          const appCommands = commands
            .filter((c) => c.appliance_id === app.id)
            .sort((a, b) => b.created - a.created);
          const lastCmd = appCommands[0] || null;
          const isAllowedInAuto = automation?.allowed_appliance_ids.includes(app.id) ?? false;
          const reportedAge = formatRelativeAge(app.reported_at);

          return (
            <section
              key={app.id}
              className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6 flex flex-col justify-between"
            >
              <div>
                {/* Top Card Header */}
                <div className="flex items-start justify-between gap-4 mb-5">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                        app.reported === true
                          ? 'bg-teal-700 text-white'
                          : 'bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-slate-400">
                        <span>Channel {app.channel}</span>
                        <span aria-hidden="true">·</span>
                        <span>Appliance ID #{app.id}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatRoomName(device?.room_id)}</span>
                      </div>
                      <h2 className="font-display text-lg font-bold text-stone-900 dark:text-white mt-0.5">
                        {app.name}
                      </h2>
                    </div>
                  </div>

                  {/* ON / OFF Control Buttons (Duplicate command protection while pending) */}
                  <div className="flex items-center gap-1.5 bg-[#F7F6F2] dark:bg-slate-950 p-1 rounded-lg border border-stone-200 dark:border-slate-800">
                    <button
                      type="button"
                      disabled={isPending || app.reported === true}
                      onClick={() => onToggleAppliance(app, true)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        app.reported === true
                          ? 'bg-teal-700 text-white'
                          : isPending && requestedState === true
                            ? 'bg-amber-500 text-white cursor-not-allowed'
                            : 'text-stone-700 dark:text-slate-300 hover:bg-stone-200/70 dark:hover:bg-slate-800 disabled:opacity-40'
                      }`}
                    >
                      {isPending && requestedState === true ? 'Requesting ON...' : 'ON'}
                    </button>
                    <button
                      type="button"
                      disabled={isPending || app.reported === false}
                      onClick={() => onToggleAppliance(app, false)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        app.reported === false
                          ? 'bg-stone-800 dark:bg-slate-700 text-white'
                          : isPending && requestedState === false
                            ? 'bg-amber-500 text-white cursor-not-allowed'
                            : 'text-stone-700 dark:text-slate-300 hover:bg-stone-200/70 dark:hover:bg-slate-800 disabled:opacity-40'
                      }`}
                    >
                      {isPending && requestedState === false ? 'Requesting OFF...' : 'OFF'}
                    </button>
                  </div>
                </div>

                {/* Distinguishable Reported State vs Requested State Comparison Box */}
                <div className="grid grid-cols-2 gap-3 p-3.5 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/80 dark:border-slate-800 text-xs">
                  <div>
                    <div className="text-stone-500 dark:text-slate-400 mb-1">
                      Last Confirmed State (ESP32)
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono text-sm font-bold ${
                          app.reported === null
                            ? 'text-stone-500'
                            : app.reported
                              ? 'text-teal-700 dark:text-teal-400'
                              : 'text-stone-800 dark:text-slate-200'
                        }`}
                      >
                        {app.reported === null ? 'UNKNOWN (null)' : app.reported ? 'CONFIRMED ON' : 'CONFIRMED OFF'}
                      </span>
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-slate-400 font-mono tabular-nums mt-1">
                      Updated: {reportedAge.label} ({formatEpochTime(app.reported_at, preferences.timezone)})
                    </div>
                  </div>

                  <div className="border-l border-stone-200 dark:border-slate-800 pl-3">
                    <div className="text-stone-500 dark:text-slate-400 mb-1">
                      Active Request / Command Lifecycle
                    </div>
                    {isPending ? (
                      <div>
                        <div className="font-mono text-sm font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5" />
                          <span>PENDING {requestedState ? 'ON' : 'OFF'}</span>
                        </div>
                        <div className="text-[11px] text-amber-800 dark:text-amber-300 font-mono tabular-nums mt-1">
                          {pendingCmd
                            ? `Expires at ${formatEpochTime(pendingCmd.expires, preferences.timezone)}`
                            : 'Submitting HTTP 202 request...'}
                        </div>
                      </div>
                    ) : lastCmd ? (
                      <div>
                        <div className="font-mono text-sm font-semibold text-stone-800 dark:text-slate-200 flex items-center gap-1.5">
                          {lastCmd.status === 'acknowledged' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                          )}
                          <span className="uppercase">{lastCmd.status}</span>
                        </div>
                        <div className="text-[11px] text-stone-500 dark:text-slate-400 font-mono tabular-nums mt-1">
                          Last req: {lastCmd.state ? 'ON' : 'OFF'} ({lastCmd.origin}) at{' '}
                          {formatEpochTime(lastCmd.created, preferences.timezone)}
                        </div>
                      </div>
                    ) : (
                      <div className="text-stone-500 dark:text-slate-400 font-mono text-xs mt-1">
                        No recent command queued
                      </div>
                    )}
                  </div>
                </div>

                {/* Metadata row: Availability & Control Mode */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600 dark:text-slate-400">
                  <div className="flex items-center gap-1.5">
                    {device?.online ? (
                      <Wifi className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                    ) : (
                      <WifiOff className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                    )}
                    <span>
                      Controller {device?.online ? 'Available' : 'Offline'} ({lastSeenInfo.label})
                    </span>
                  </div>
                  <div>
                    <span>Control Mode: </span>
                    <strong className="font-medium text-stone-900 dark:text-white">
                      {automation?.mode === 'automatic' && isAllowedInAuto
                        ? 'Automatic (Allowlisted)'
                        : 'Manual Control'}
                    </strong>
                  </div>
                </div>

                {/* Error or Command Failure / Expiry Feedback with Idempotent Retry */}
                {(localPending?.error ||
                  (lastCmd &&
                    (lastCmd.status === 'failed' || lastCmd.status === 'expired') &&
                    Date.now() / 1000 - lastCmd.created < 120)) && (
                  <div
                    role="alert"
                    className="mt-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/80 text-xs text-red-900 dark:text-red-200 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">
                          {localPending?.error
                            ? 'Request Rejected by Backend Guard'
                            : `Command ${lastCmd?.status.toUpperCase()} (${
                                lastCmd?.state ? 'ON' : 'OFF'
                              })`}
                        </div>
                        <p className="mt-0.5 text-[11px]">
                          {localPending?.error ||
                            lastCmd?.reason ||
                            'Controller did not acknowledge before the 30-second command deadline.'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onToggleAppliance(
                          app,
                          localPending ? localPending.targetState : Boolean(lastCmd?.state),
                          localPending?.requestKey
                        )
                      }
                      className="px-3 py-1.5 rounded-md bg-red-700 hover:bg-red-800 text-white font-semibold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Expandable Per-Channel Command Audit Trail */}
              <div className="mt-4 pt-3 border-t border-stone-200/70 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedHistoryId(expandedHistoryId === app.id ? null : app.id)
                  }
                  className="w-full flex items-center justify-between text-xs text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                >
                  <span>
                    Channel {app.channel} Command History ({appCommands.length} recorded)
                  </span>
                  {expandedHistoryId === app.id ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>

                {expandedHistoryId === app.id && (
                  <div className="mt-3 space-y-2 max-h-44 overflow-y-auto pr-1 text-xs">
                    {appCommands.length === 0 ? (
                      <p className="text-stone-500">No commands recorded for this channel.</p>
                    ) : (
                      appCommands.slice(0, 6).map((cmd) => (
                        <div
                          key={cmd.id}
                          className="p-2.5 rounded bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/70 dark:border-slate-800 font-mono text-[11px] flex flex-col gap-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">
                              {cmd.state ? 'SET ON' : 'SET OFF'} · {cmd.origin.toUpperCase()}
                            </span>
                            <span
                              className={
                                cmd.status === 'acknowledged'
                                  ? 'text-teal-700 dark:text-teal-400 font-semibold'
                                  : cmd.status === 'pending'
                                    ? 'text-amber-600 font-semibold'
                                    : 'text-red-600 dark:text-red-400 font-semibold'
                              }
                            >
                              {cmd.status.toUpperCase()}
                            </span>
                          </div>
                          <div className="text-stone-500 dark:text-slate-400 flex items-center justify-between">
                            <span>ID: {cmd.id.slice(0, 12)}...</span>
                            <span>{formatEpochTime(cmd.created, preferences.timezone)}</span>
                          </div>
                          {(cmd.reason || cmd.decision_reason) && (
                            <div className="text-stone-600 dark:text-slate-300">
                              Reason: {cmd.reason || cmd.decision_reason}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
