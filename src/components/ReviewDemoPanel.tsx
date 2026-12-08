import React, { useState } from 'react';
import {
  Sliders,
  Play,
  Wifi,
  WifiOff,
  Thermometer,
  Activity,
  DoorOpen,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Sparkles,
} from 'lucide-react';
import { SimulatorState } from '../types/smartHome';
import { api } from '../services/api';

interface ReviewDemoPanelProps {
  simulator: SimulatorState | null;
  onRefreshNow: () => Promise<void>;
  onNavigateTab: (tab: string) => void;
}

export const ReviewDemoPanel: React.FC<ReviewDemoPanelProps> = ({
  simulator,
  onRefreshNow,
  onNavigateTab,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [busyScenario, setBusyScenario] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  if (!simulator) return null;

  const runScenario = async (
    scenario:
      | 'motion_lighting'
      | 'temperature_fan'
      | 'manual_command_ack'
      | 'offline_or_failed_command'
      | 'budget_optimization',
    submode?: 'interlock_failure' | 'offline'
  ) => {
    setBusyScenario(scenario + (submode || ''));
    setFeedbackMessage(null);
    try {
      const res = await api.triggerScenario(scenario, submode);
      setFeedbackMessage(res.message);
      await onRefreshNow();
    } catch (err: any) {
      setFeedbackMessage(`Scenario error: ${err?.message || 'Failed'}`);
    } finally {
      setBusyScenario(null);
    }
  };

  const updateSimParam = async (patch: Partial<SimulatorState>) => {
    setBusyScenario('param');
    try {
      await api.configureSimulator(patch);
      await onRefreshNow();
    } finally {
      setBusyScenario(null);
    }
  };

  return (
    <div className="bg-stone-900 dark:bg-slate-900 text-stone-100 border-b border-stone-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-xs">
          <span className="font-mono font-semibold text-teal-400">
            SIMULATION & REVIEW II DEMO BENCH
          </span>
          <span className="text-stone-400" aria-hidden="true">·</span>
          <span className="text-stone-300">
            ESP32 Simulator: {simulator.online ? 'Polling HTTP (2s)' : 'Disconnected (Offline)'}
          </span>
          <span className="text-stone-400 hidden sm:inline" aria-hidden="true">·</span>
          <span className="text-stone-300 hidden sm:inline font-mono tabular-nums">
            {simulator.temperature_c.toFixed(1)} °C / {simulator.humidity_pct.toFixed(0)}% RH / Motion: {simulator.motion ? 'YES' : 'NO'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="px-3 py-1 text-xs font-medium rounded-md bg-stone-800 hover:bg-stone-700 text-stone-100 border border-stone-700 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sliders className="w-3.5 h-3.5 text-teal-400" />
            <span>{expanded ? 'Hide Review Scenarios & Sensor Controls' : 'Open Review II Demo Controls'}</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 border-t border-stone-800 space-y-4">
          {feedbackMessage && (
            <div className="p-3 rounded-lg bg-teal-950/70 border border-teal-700/80 text-xs text-teal-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
                <span>{feedbackMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackMessage(null)}
                className="text-teal-300 hover:text-white text-xs underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* 5 Repeatable Review II Demonstration Scenarios */}
          <div>
            <p className="text-xs font-medium text-stone-400 mb-2.5">
              One-Click Repeatable Review II Demonstration Sequence (executes real HTTP contract & snapshots):
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <button
                type="button"
                disabled={busyScenario !== null}
                onClick={() => runScenario('motion_lighting')}
                className="p-3 text-left rounded-lg bg-stone-800/90 hover:bg-stone-800 border border-stone-700 transition-colors cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="text-xs font-semibold text-teal-400 mb-1">
                    1. Motion & Auto Light
                  </div>
                  <p className="text-xs text-stone-300 leading-snug">
                    Sets PIR motion=true in Automatic mode; queues Channel 1 Room Light ON.
                  </p>
                </div>
                <span className="mt-2.5 text-[11px] font-mono text-stone-400 flex items-center gap-1">
                  <Play className="w-3 h-3 text-teal-400" /> Run Scenario 1
                </span>
              </button>

              <button
                type="button"
                disabled={busyScenario !== null}
                onClick={() => runScenario('temperature_fan')}
                className="p-3 text-left rounded-lg bg-stone-800/90 hover:bg-stone-800 border border-stone-700 transition-colors cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="text-xs font-semibold text-teal-400 mb-1">
                    2. 30.5 °C & Fan Control
                  </div>
                  <p className="text-xs text-stone-300 leading-snug">
                    Raises BME280 above 28 °C threshold; mock adapter triggers Channel 2 Fan ON.
                  </p>
                </div>
                <span className="mt-2.5 text-[11px] font-mono text-stone-400 flex items-center gap-1">
                  <Play className="w-3 h-3 text-teal-400" /> Run Scenario 2
                </span>
              </button>

              <button
                type="button"
                disabled={busyScenario !== null}
                onClick={() => runScenario('manual_command_ack')}
                className="p-3 text-left rounded-lg bg-stone-800/90 hover:bg-stone-800 border border-stone-700 transition-colors cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="text-xs font-semibold text-teal-400 mb-1">
                    3. Manual Command → ACK
                  </div>
                  <p className="text-xs text-stone-300 leading-snug">
                    Toggles Porch Light (202 Pending → pauses Auto mode → ESP32 ACK in 1.4s).
                  </p>
                </div>
                <span className="mt-2.5 text-[11px] font-mono text-stone-400 flex items-center gap-1">
                  <Play className="w-3 h-3 text-teal-400" /> Run Scenario 3
                </span>
              </button>

              <button
                type="button"
                disabled={busyScenario !== null}
                onClick={() => runScenario('offline_or_failed_command', 'interlock_failure')}
                className="p-3 text-left rounded-lg bg-stone-800/90 hover:bg-stone-800 border border-stone-700 transition-colors cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="text-xs font-semibold text-amber-400 mb-1">
                    4. Failed / Offline Command
                  </div>
                  <p className="text-xs text-stone-300 leading-snug">
                    Simulates local safety interlock rejection on Channel 4 with retry action.
                  </p>
                </div>
                <span className="mt-2.5 text-[11px] font-mono text-stone-400 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 text-amber-400" /> Run Scenario 4
                </span>
              </button>

              <button
                type="button"
                disabled={busyScenario !== null}
                onClick={() => runScenario('budget_optimization')}
                className="p-3 text-left rounded-lg bg-stone-800/90 hover:bg-stone-800 border border-stone-700 transition-colors cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="text-xs font-semibold text-teal-400 mb-1">
                    5. Budget Optimizer Shedding
                  </div>
                  <p className="text-xs text-stone-300 leading-snug">
                    Energizes all 6 loads (1706W incl. AC & Washer) & applies strict cap; sheds CH6, CH5, CH4 & CH3.
                  </p>
                </div>
                <span className="mt-2.5 text-[11px] font-mono text-stone-400 flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-teal-400" /> Run Scenario 5
                </span>
              </button>
            </div>
          </div>

          {/* Direct Hardware Simulator Parameter Sliders & Toggles */}
          <div className="pt-3 border-t border-stone-800 grid grid-cols-1 md:grid-cols-4 gap-4 items-center text-xs">
            <div className="flex items-center justify-between bg-stone-950/70 px-3 py-2 rounded-lg border border-stone-800">
              <div className="flex items-center gap-2">
                <Thermometer className="w-4 h-4 text-teal-400" />
                <span>BME280 Temp:</span>
                <span className="font-mono font-semibold">{simulator.temperature_c.toFixed(1)} °C</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => updateSimParam({ temperature_c: 24.5 })}
                  className="px-2 py-1 rounded bg-stone-800 hover:bg-stone-700 font-mono text-[11px] cursor-pointer"
                >
                  24.5°C
                </button>
                <button
                  type="button"
                  onClick={() => updateSimParam({ temperature_c: 30.5 })}
                  className="px-2 py-1 rounded bg-stone-800 hover:bg-stone-700 font-mono text-[11px] cursor-pointer"
                >
                  30.5°C
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between bg-stone-950/70 px-3 py-2 rounded-lg border border-stone-800">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-teal-400" />
                <span>PIR Motion Sensor:</span>
              </div>
              <button
                type="button"
                onClick={() => updateSimParam({ motion: !simulator.motion })}
                className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                  simulator.motion
                    ? 'bg-teal-600 text-white'
                    : 'bg-stone-800 text-stone-300 hover:bg-stone-700'
                }`}
              >
                {simulator.motion ? 'Motion Detected' : 'No Motion'}
              </button>
            </div>

            <div className="flex items-center justify-between bg-stone-950/70 px-3 py-2 rounded-lg border border-stone-800">
              <div className="flex items-center gap-2">
                <DoorOpen className="w-4 h-4 text-teal-400" />
                <span>MC-38 Contact:</span>
              </div>
              <button
                type="button"
                onClick={() => updateSimParam({ door_open: !simulator.door_open })}
                className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                  simulator.door_open
                    ? 'bg-amber-600 text-white'
                    : 'bg-stone-800 text-stone-300 hover:bg-stone-700'
                }`}
              >
                {simulator.door_open ? 'Door Open' : 'Door Closed'}
              </button>
            </div>

            <div className="flex items-center justify-between bg-stone-950/70 px-3 py-2 rounded-lg border border-stone-800">
              <div className="flex items-center gap-2">
                {simulator.online ? (
                  <Wifi className="w-4 h-4 text-teal-400" />
                ) : (
                  <WifiOff className="w-4 h-4 text-red-400" />
                )}
                <span>ESP32 Heartbeat:</span>
              </div>
              <button
                type="button"
                onClick={() => updateSimParam({ online: !simulator.online })}
                className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                  simulator.online
                    ? 'bg-stone-800 text-stone-200 hover:bg-red-900/60'
                    : 'bg-red-600 text-white hover:bg-red-500'
                }`}
              >
                {simulator.online ? 'Simulate Disconnect' : 'Reconnect ESP32'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
