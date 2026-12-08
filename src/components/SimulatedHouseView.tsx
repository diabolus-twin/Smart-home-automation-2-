import React, { useState } from 'react';
import {
  Lightbulb,
  Fan,
  Plug,
  Activity,
  DoorOpen,
  DoorClosed,
  Thermometer,
  Zap,
  Cpu,
  Maximize2,
  Minimize2,
  Sparkles,
} from 'lucide-react';
import {
  Appliance,
  AutomationConfigResponse,
  Device,
  SensorSnapshot,
  SimulatorState,
  UserPreferences,
} from '../types/smartHome';
import { formatNumber, formatTemp } from '../utils/formatters';

interface SimulatedHouseViewProps {
  device: Device | null;
  appliances: Appliance[];
  snapshot: SensorSnapshot | null;
  automation: AutomationConfigResponse | null;
  simulator: SimulatorState | null;
  preferences: UserPreferences;
  pendingRequests: Record<number, { targetState: boolean; requestKey: string; error?: string }>;
  onToggleAppliance: (appliance: Appliance, desiredState: boolean) => Promise<void>;
  onUpdateSimulator?: (patch: Partial<SimulatorState>) => Promise<void>;
}

export const SimulatedHouseView: React.FC<SimulatedHouseViewProps> = ({
  device,
  appliances,
  snapshot,
  automation,
  simulator,
  preferences,
  pendingRequests,
  onToggleAppliance,
  onUpdateSimulator,
}) => {
  const [expanded, setExpanded] = useState(false);

  const ch1Light = appliances.find((a) => a.channel === 1) || appliances[0];
  const ch2Fan = appliances.find((a) => a.channel === 2) || appliances[1];
  const ch3Porch = appliances.find((a) => a.channel === 3) || appliances[2];
  const ch4Aux = appliances.find((a) => a.channel === 4) || appliances[3];
  const ch5Ac = appliances.find((a) => a.channel === 5) || appliances[4];
  const ch6Washer = appliances.find((a) => a.channel === 6) || appliances[5];

  const isLightOn = Boolean(ch1Light?.reported);
  const isFanOn = Boolean(ch2Fan?.reported);
  const isPorchOn = Boolean(ch3Porch?.reported);
  const isAuxOn = Boolean(ch4Aux?.reported);
  const isAcOn = Boolean(ch5Ac?.reported);
  const isWasherOn = Boolean(ch6Washer?.reported);

  const isLightPending = Boolean(
    ch1Light && (ch1Light.pending_command || (pendingRequests[ch1Light.id] && !pendingRequests[ch1Light.id].error))
  );
  const isFanPending = Boolean(
    ch2Fan && (ch2Fan.pending_command || (pendingRequests[ch2Fan.id] && !pendingRequests[ch2Fan.id].error))
  );
  const isPorchPending = Boolean(
    ch3Porch && (ch3Porch.pending_command || (pendingRequests[ch3Porch.id] && !pendingRequests[ch3Porch.id].error))
  );
  const isAuxPending = Boolean(
    ch4Aux && (ch4Aux.pending_command || (pendingRequests[ch4Aux.id] && !pendingRequests[ch4Aux.id].error))
  );
  const isAcPending = Boolean(
    ch5Ac && (ch5Ac.pending_command || (pendingRequests[ch5Ac.id] && !pendingRequests[ch5Ac.id].error))
  );
  const isWasherPending = Boolean(
    ch6Washer && (ch6Washer.pending_command || (pendingRequests[ch6Washer.id] && !pendingRequests[ch6Washer.id].error))
  );

  const motionActive = Boolean(snapshot?.readings.motion ?? simulator?.motion);
  const doorOpen = Boolean(snapshot?.readings.door_open ?? simulator?.door_open);
  const tempC = snapshot?.readings.temperature_c ?? simulator?.temperature_c ?? 26.8;
  const humidityPct = snapshot?.readings.humidity_pct ?? simulator?.humidity_pct ?? 54.0;
  const powerW = snapshot?.energy?.power_w ?? 0;
  const voltageV = snapshot?.energy?.voltage_v ?? 230.0;
  const isControllerOnline = Boolean(device?.online);

  const tempMaintenanceEnabled = automation?.rules?.temp_maintenance_enabled ?? true;
  const targetTempC = automation?.rules?.target_temperature_c ?? 24.0;
  const tempToleranceC = automation?.rules?.temp_tolerance_c ?? 0.8;
  const thermalSimEnabled = simulator?.thermal_simulation_enabled ?? true;
  const ambientTempC = simulator?.ambient_temperature_c ?? 31.5;
  const acCooldownRem = simulator?.channel_cooldown_remaining_s?.[4] ?? 0;
  const fanCooldownRem = simulator?.channel_cooldown_remaining_s?.[1] ?? 0;
  const thermalRate =
    simulator?.thermal_rate_c_per_tick ??
    (thermalSimEnabled
      ? isAcOn && isFanOn
        ? -0.08
        : isAcOn
          ? -0.06
          : isFanOn && tempC > 25.8
            ? -0.045
            : tempC < ambientTempC - 0.15
              ? isFanOn
                ? 0.024
                : 0.038
              : 0
      : 0);
  const acCutOffC = Number(targetTempC.toFixed(1));
  const withinTargetBand = Math.abs(tempC - targetTempC) <= tempToleranceC;
  const isHighTempDemand = tempC > targetTempC + 0.4;
  const estSecToTarget =
    simulator?.estimated_time_to_target_s ??
    (isAcOn && tempC > targetTempC && thermalRate < -0.005
      ? Math.max(2, Math.round(((tempC - acCutOffC) / Math.abs(thermalRate)) * 2.5))
      : withinTargetBand
        ? 0
        : null);
  const formatEta = (sec: number | null) => {
    if (sec === null) return null;
    if (sec <= 0) return 'At Target';
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? `~${m}m ${s}s to ${targetTempC.toFixed(1)}°C` : `~${s}s to ${targetTempC.toFixed(1)}°C`;
  };
  // Normalized thermometer fill (18°C = 0%, 34°C = 100%)
  const tempGaugePct = Math.min(100, Math.max(6, ((tempC - 18) / 16) * 100));
  const targetMarkerPct = Math.min(96, Math.max(8, ((targetTempC - 18) / 16) * 100));

  const anyPending =
    isLightPending ||
    isFanPending ||
    isPorchPending ||
    isAuxPending ||
    isAcPending ||
    isWasherPending;

  return (
    <section
      aria-label="Interactive Simulated Miniature Smart Home"
      className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6 flex flex-col justify-between"
    >
      {/* Header & Interactive Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
        <div>
          <h2 className="font-display text-base font-bold text-stone-900 dark:text-white">
            Interactive Room Floorplan
          </h2>
          <p className="text-xs text-stone-500 dark:text-slate-400">
            Click any appliance or sensor node in the floorplan to toggle
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onUpdateSimulator && (
            <>
              <button
                type="button"
                onClick={() => onUpdateSimulator({ motion: !motionActive })}
                className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap ${
                  motionActive
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-[#F7F6F2] dark:bg-slate-800 text-stone-700 dark:text-slate-200 border-stone-300 dark:border-slate-700 hover:bg-stone-200/70'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>{motionActive ? 'PIR Motion: Active' : 'Trigger PIR Motion'}</span>
              </button>

              <button
                type="button"
                onClick={() => onUpdateSimulator({ door_open: !doorOpen })}
                className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap ${
                  doorOpen
                    ? 'bg-amber-600 text-white border-amber-600'
                    : 'bg-[#F7F6F2] dark:bg-slate-800 text-stone-700 dark:text-slate-200 border-stone-300 dark:border-slate-700 hover:bg-stone-200/70'
                }`}
              >
                {doorOpen ? <DoorOpen className="w-3.5 h-3.5" /> : <DoorClosed className="w-3.5 h-3.5" />}
                <span>{doorOpen ? 'Close Door' : 'Open Door'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="p-1.5 rounded-md bg-[#F7F6F2] dark:bg-slate-800 text-stone-600 dark:text-slate-300 border border-stone-200 dark:border-slate-700 hover:text-stone-900 dark:hover:text-white cursor-pointer"
            title={expanded ? 'Compact view' : 'Expand simulation canvas'}
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Animated SVG Architectural House & Hardware Topology */}
      <div
        className={`relative rounded-xl overflow-hidden border border-stone-200 dark:border-slate-800 bg-[#F3F1EC] dark:bg-slate-950 transition-all ${
          expanded ? 'p-4 md:p-6' : 'p-2.5'
        }`}
      >
        <svg
          viewBox="0 0 760 410"
          className="w-full h-auto select-none"
          role="img"
          aria-label="Animated smart home floorplan showing Room Light, spinning Ceiling Fan, Air Conditioner, Porch Light, Washing Machine, Auxiliary Load, PIR Motion radar, swinging MC-38 Door, BME280, PZEM-004T energy meter, and ESP32 controller"
        >
          <defs>
            {/* Room Light Warm Glow Gradient */}
            <radialGradient id="roomLightGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.48" />
              <stop offset="55%" stopColor="#FBBF24" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#FBBF24" stopOpacity="0" />
            </radialGradient>

            {/* Porch Light Warm Glow Gradient */}
            <radialGradient id="porchLightGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.52" />
              <stop offset="60%" stopColor="#FBBF24" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#FBBF24" stopOpacity="0" />
            </radialGradient>

            {/* Fan Breeze Gradient */}
            <radialGradient id="fanAirflowGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#0D9488" stopOpacity="0.22" />
              <stop offset="70%" stopColor="#14B8A6" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#14B8A6" stopOpacity="0" />
            </radialGradient>

            {/* Air Conditioner Cooling Plume Gradient */}
            <linearGradient id="acCoolGlow" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.38" />
              <stop offset="70%" stopColor="#38BDF8" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
            </linearGradient>

            {/* Washing Machine Active Glow */}
            <radialGradient id="washerGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#0284C7" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#0284C7" stopOpacity="0" />
            </radialGradient>

            {/* Auxiliary Load Warm Aura */}
            <radialGradient id="auxLoadGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#10B981" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
            </radialGradient>

            <style>{`
              @keyframes spinFanBlades {
                from { transform: rotate(0deg); }
                to { transform: rotate(360deg); }
              }
              @keyframes flowPowerDash {
                to { stroke-dashoffset: -24; }
              }
              @keyframes pirWavePulse {
                0% { r: 10px; opacity: 0.75; }
                100% { r: 78px; opacity: 0; }
              }
              @keyframes acBreezeWave {
                0% { transform: translateY(0px); opacity: 0.85; }
                100% { transform: translateY(22px); opacity: 0.1; }
              }
              .fan-spinning-fast {
                transform-origin: 274px 125px;
                animation: spinFanBlades 0.45s linear infinite;
              }
              .fan-spinning-hold {
                transform-origin: 274px 125px;
                animation: spinFanBlades 0.95s linear infinite;
              }
              .fan-pending-spin {
                transform-origin: 274px 125px;
                animation: spinFanBlades 2.8s linear infinite;
              }
              .washer-drum-spinning {
                transform-origin: 678px 198px;
                animation: spinFanBlades 1.1s linear infinite;
              }
              .washer-drum-pending {
                transform-origin: 678px 198px;
                animation: spinFanBlades 3.0s linear infinite;
              }
              .ac-wave-fast-1 {
                animation: acBreezeWave 0.95s ease-out infinite;
              }
              .ac-wave-fast-2 {
                animation: acBreezeWave 0.95s ease-out 0.48s infinite;
              }
              .ac-wave-1 {
                animation: acBreezeWave 1.4s ease-out infinite;
              }
              .ac-wave-2 {
                animation: acBreezeWave 1.4s ease-out 0.7s infinite;
              }
              .power-trace-active {
                stroke-dasharray: 6 6;
                animation: flowPowerDash 0.8s linear infinite;
              }
              .pir-radar-1 {
                animation: pirWavePulse 1.8s ease-out infinite;
              }
              .pir-radar-2 {
                animation: pirWavePulse 1.8s ease-out 0.6s infinite;
              }
              .door-leaf {
                transform-origin: 485px 150px;
                transition: transform 0.45s cubic-bezier(0.16, 1, 0.3, 1);
              }
              .door-leaf-open {
                transform: rotate(-58deg);
              }
              .door-leaf-closed {
                transform: rotate(0deg);
              }
            `}</style>
          </defs>

          {/* ============================================================== */}
          {/* 1. ARCHITECTURAL WALLS & ZONES (LIVING ROOM, PORCH, CONTROL BAY) */}
          {/* ============================================================== */}

          {/* Main Living Room Floor */}
          <rect
            x="24"
            y="24"
            width="461"
            height="256"
            rx="10"
            className="fill-white dark:fill-slate-900 stroke-stone-400 dark:stroke-slate-700"
            strokeWidth="3"
          />

          {/* Dynamic Room Temperature Ambience Tint (responds smoothly as tempC varies) */}
          <rect
            x="27"
            y="27"
            width="455"
            height="250"
            rx="8"
            fill={
              isAcOn
                ? '#06B6D4'
                : tempC > targetTempC + tempToleranceC
                  ? '#F59E0B'
                  : withinTargetBand
                    ? '#14B8A6'
                    : '#38BDF8'
            }
            fillOpacity={
              isAcOn
                ? Math.min(0.14, 0.05 + Math.max(0, tempC - targetTempC) * 0.015)
                : tempC > targetTempC + tempToleranceC
                  ? Math.min(0.14, 0.04 + (tempC - targetTempC) * 0.015)
                  : 0.04
            }
            className="pointer-events-none transition-all duration-500"
          />

          {/* Exterior Front Porch & Utility Zone */}
          <rect
            x="485"
            y="24"
            width="251"
            height="256"
            rx="10"
            className="fill-[#FAF8F5] dark:fill-slate-900/60 stroke-stone-300 dark:stroke-slate-700"
            strokeWidth="2"
            strokeDasharray="6 4"
          />

          {/* Bottom Hardware & Controller Bus Bay (ESP32 + 6-Ch Relay + PZEM-004T) */}
          <rect
            x="24"
            y="296"
            width="712"
            height="92"
            rx="10"
            className="fill-stone-900 dark:fill-slate-900 stroke-stone-700 dark:stroke-slate-800"
            strokeWidth="2"
          />

          {/* Room Section Labels */}
          <text
            x="42"
            y="46"
            className="fill-stone-500 dark:fill-slate-400 text-[11px] font-bold tracking-wider"
          >
            LIVING ROOM PROTOTYPE (INTERIOR)
          </text>
          <text
            x="502"
            y="46"
            className="fill-stone-500 dark:fill-slate-400 text-[11px] font-bold tracking-wider"
          >
            PORCH & LAUNDRY UTILITY BAY
          </text>

          {/* ============================================================== */}
          {/* 2. ANIMATED ELECTRICAL & SIGNAL TRACES (BOTTOM BAY -> DEVICES) */}
          {/* ============================================================== */}

          {/* Trace to CH1 Room Light */}
          <path
            d="M 304 296 L 304 272 L 145 272 L 145 155"
            fill="none"
            stroke={isLightOn ? '#F59E0B' : '#78716C'}
            strokeWidth={isLightOn ? '2.5' : '1.2'}
            strokeOpacity={isLightOn ? '0.85' : '0.3'}
            className={isLightOn ? 'power-trace-active' : ''}
          />

          {/* Trace to CH2 Ceiling Fan */}
          <path
            d="M 338 296 L 338 264 L 274 264 L 274 165"
            fill="none"
            stroke={isFanOn ? '#0D9488' : '#78716C'}
            strokeWidth={isFanOn ? '2.5' : '1.2'}
            strokeOpacity={isFanOn ? '0.85' : '0.3'}
            className={isFanOn ? 'power-trace-active' : ''}
          />

          {/* Trace to CH3 Porch Light */}
          <path
            d="M 372 296 L 372 268 L 575 268 L 575 140"
            fill="none"
            stroke={isPorchOn ? '#F59E0B' : '#78716C'}
            strokeWidth={isPorchOn ? '2.5' : '1.2'}
            strokeOpacity={isPorchOn ? '0.85' : '0.3'}
            className={isPorchOn ? 'power-trace-active' : ''}
          />

          {/* Trace to CH4 Auxiliary Load */}
          <path
            d="M 406 296 L 406 250 L 385 250 L 385 235"
            fill="none"
            stroke={isAuxOn ? '#10B981' : '#78716C'}
            strokeWidth={isAuxOn ? '2.5' : '1.2'}
            strokeOpacity={isAuxOn ? '0.85' : '0.3'}
            className={isAuxOn ? 'power-trace-active' : ''}
          />

          {/* Trace to CH5 Air Conditioner */}
          <path
            d="M 440 296 L 440 258 L 414 258 L 414 140"
            fill="none"
            stroke={isAcOn ? '#06B6D4' : '#78716C'}
            strokeWidth={isAcOn ? '2.5' : '1.2'}
            strokeOpacity={isAcOn ? '0.9' : '0.3'}
            className={isAcOn ? 'power-trace-active' : ''}
          />

          {/* Trace to CH6 Washing Machine */}
          <path
            d="M 474 296 L 474 274 L 678 274 L 678 250"
            fill="none"
            stroke={isWasherOn ? '#0284C7' : '#78716C'}
            strokeWidth={isWasherOn ? '2.5' : '1.2'}
            strokeOpacity={isWasherOn ? '0.9' : '0.3'}
            className={isWasherOn ? 'power-trace-active' : ''}
          />

          {/* ============================================================== */}
          {/* 3. CHANNEL 1: ROOM LIGHT (INTERACTIVE + ANIMATED ILLUMINATION) */}
          {/* ============================================================== */}

          {isLightOn && (
            <circle
              cx="145"
              cy="125"
              r="85"
              fill="url(#roomLightGlow)"
              className="pointer-events-none"
            />
          )}

          <g
            onClick={() => ch1Light && !isLightPending && onToggleAppliance(ch1Light, !isLightOn)}
            className="cursor-pointer group"
            role="button"
            tabIndex={0}
            aria-label={`Channel 1 ${ch1Light?.name || 'Room Light'}: ${
              isLightPending ? 'Pending' : isLightOn ? 'ON' : 'OFF'
            }. Click to toggle.`}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && ch1Light && !isLightPending) {
                e.preventDefault();
                onToggleAppliance(ch1Light, !isLightOn);
              }
            }}
          >
            {/* Light Rays when ON */}
            {isLightOn && (
              <g stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" opacity="0.85">
                <line x1="145" y1="77" x2="145" y2="67" />
                <line x1="145" y1="173" x2="145" y2="183" />
                <line x1="97" y1="125" x2="87" y2="125" />
                <line x1="193" y1="125" x2="203" y2="125" />
                <line x1="111" y1="91" x2="103" y2="83" />
                <line x1="179" y1="91" x2="187" y2="83" />
                <line x1="111" y1="159" x2="103" y2="167" />
                <line x1="179" y1="159" x2="187" y2="167" />
              </g>
            )}

            {/* Pending Command Ring */}
            {isLightPending && (
              <circle
                cx="145"
                cy="125"
                r="41"
                fill="none"
                stroke="#D97706"
                strokeWidth="2.5"
                strokeDasharray="6 4"
                className="power-trace-active"
              />
            )}

            {/* Outer Fixture Housing */}
            <circle
              cx="145"
              cy="125"
              r="33"
              fill={isLightOn ? '#FEF3C7' : '#F5F5F4'}
              stroke={isLightPending ? '#D97706' : isLightOn ? '#F59E0B' : '#A8A29E'}
              strokeWidth="2.5"
            />

            {/* Inner Bulb Core */}
            <circle
              cx="145"
              cy="125"
              r="16"
              fill={isLightOn ? '#F59E0B' : '#D6D3D1'}
            />

            {/* Bulb Filament Icon */}
            <path
              d="M 140 128 L 140 121 C 140 117 150 117 150 121 L 150 128 M 141 132 L 149 132"
              fill="none"
              stroke={isLightOn ? '#FFFFFF' : '#57534E'}
              strokeWidth="2"
              strokeLinecap="round"
            />

            {/* Label Plaque */}
            <rect
              x="92"
              y="170"
              width="106"
              height="34"
              rx="6"
              className="fill-white/95 dark:fill-slate-900/95 stroke-stone-300 dark:stroke-slate-700"
              strokeWidth="1.2"
            />
            <text
              x="145"
              y="184"
              textAnchor="middle"
              className="fill-stone-900 dark:fill-white text-[10px] font-bold"
            >
              CH1 · {ch1Light?.name || 'Room Light'}
            </text>
            <text
              x="145"
              y="197"
              textAnchor="middle"
              className={`text-[9.5px] font-mono font-bold ${
                isLightPending
                  ? 'fill-amber-600'
                  : isLightOn
                    ? 'fill-amber-600 dark:fill-amber-400'
                    : 'fill-stone-500'
              }`}
            >
              {isLightPending ? 'PENDING ACK...' : isLightOn ? 'ILLUMINATED (12W)' : 'OFF (0W)'}
            </text>
          </g>

          {/* ============================================================== */}
          {/* 4. CHANNEL 2: CEILING FAN (INTERACTIVE + SPINNING ROTOR BLADES) */}
          {/* ============================================================== */}

          {isFanOn && (
            <circle
              cx="274"
              cy="125"
              r="76"
              fill="url(#fanAirflowGlow)"
              className="pointer-events-none"
            />
          )}

          <g
            onClick={() => ch2Fan && !isFanPending && onToggleAppliance(ch2Fan, !isFanOn)}
            className="cursor-pointer group"
            role="button"
            tabIndex={0}
            aria-label={`Channel 2 ${ch2Fan?.name || 'Ceiling Fan'}: ${
              isFanPending ? 'Pending' : isFanOn ? 'ON' : 'OFF'
            }. Click to toggle.`}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && ch2Fan && !isFanPending) {
                e.preventDefault();
                onToggleAppliance(ch2Fan, !isFanOn);
              }
            }}
          >
            {/* Outer Airflow Ring */}
            <circle
              cx="274"
              cy="125"
              r="42"
              fill="none"
              stroke={isFanPending ? '#D97706' : isFanOn ? '#0D9488' : '#D6D3D1'}
              strokeWidth={isFanOn || isFanPending ? '2' : '1.5'}
              strokeDasharray={isFanOn || isFanPending ? '8 5' : 'none'}
              className={isFanOn ? 'power-trace-active' : ''}
            />

            {/* Spinning 4-Blade Assembly — speed responds to temperature demand when ON */}
            <g
              className={
                isFanOn
                  ? isHighTempDemand
                    ? 'fan-spinning-fast'
                    : 'fan-spinning-hold'
                  : isFanPending
                    ? 'fan-pending-spin'
                    : ''
              }
            >
              {/* Top Blade */}
              <rect
                x="268"
                y="86"
                width="12"
                height="31"
                rx="6"
                fill={isFanOn ? '#0D9488' : '#A8A29E'}
              />
              {/* Bottom Blade */}
              <rect
                x="268"
                y="133"
                width="12"
                height="31"
                rx="6"
                fill={isFanOn ? '#0D9488' : '#A8A29E'}
              />
              {/* Left Blade */}
              <rect
                x="235"
                y="119"
                width="31"
                height="12"
                rx="6"
                fill={isFanOn ? '#0F766E' : '#A8A29E'}
              />
              {/* Right Blade */}
              <rect
                x="282"
                y="119"
                width="31"
                height="12"
                rx="6"
                fill={isFanOn ? '#0F766E' : '#A8A29E'}
              />
            </g>

            {/* Center Motor Hub */}
            <circle
              cx="274"
              cy="125"
              r="12"
              fill={isFanOn ? '#115E59' : '#57534E'}
              stroke="#FFFFFF"
              strokeWidth="2"
            />
            <circle
              cx="274"
              cy="125"
              r="4"
              fill={isFanOn ? '#5EEAD4' : '#D6D3D1'}
            />

            {/* Label Plaque */}
            <rect
              x="217"
              y="170"
              width="114"
              height="34"
              rx="6"
              className="fill-white/95 dark:fill-slate-900/95 stroke-stone-300 dark:stroke-slate-700"
              strokeWidth="1.2"
            />
            <text
              x="274"
              y="184"
              textAnchor="middle"
              className="fill-stone-900 dark:fill-white text-[10px] font-bold"
            >
              CH2 · {ch2Fan?.name || 'Ceiling Fan'}
            </text>
            <text
              x="274"
              y="197"
              textAnchor="middle"
              className={`text-[9px] font-mono font-bold ${
                isFanPending
                  ? 'fill-amber-600'
                  : isFanOn
                    ? 'fill-teal-700 dark:fill-teal-400'
                    : 'fill-stone-500'
              }`}
            >
              {isFanPending
                ? 'PENDING ACK...'
                : isFanOn
                  ? isHighTempDemand
                    ? 'TURBO COOL (60W)'
                    : `HOLD ${targetTempC.toFixed(1)}°C (60W)`
                  : 'OFF · STOPPED (0W)'}
            </text>
          </g>

          {/* ============================================================== */}
          {/* 5. CHANNEL 5: AIR CONDITIONER (SPLIT WALL UNIT + COOL BREEZE)  */}
          {/* ============================================================== */}

          {isAcOn && (
            <rect
              x="358"
              y="98"
              width="112"
              height="68"
              rx="8"
              fill="url(#acCoolGlow)"
              className="pointer-events-none"
            />
          )}

          <g
            onClick={() => ch5Ac && !isAcPending && onToggleAppliance(ch5Ac, !isAcOn)}
            className="cursor-pointer group"
            role="button"
            tabIndex={0}
            aria-label={`Channel 5 ${ch5Ac?.name || 'Air Conditioner'}: ${
              isAcPending ? 'Pending' : isAcOn ? 'ON' : 'OFF'
            }. Click to toggle.`}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && ch5Ac && !isAcPending) {
                e.preventDefault();
                onToggleAppliance(ch5Ac, !isAcOn);
              }
            }}
          >
            {/* Split AC Wall Chassis */}
            <rect
              x="356"
              y="56"
              width="116"
              height="44"
              rx="8"
              fill={isAcOn ? '#ECFEFF' : '#F5F5F4'}
              stroke={isAcPending ? '#D97706' : isAcOn ? '#0891B2' : '#A8A29E'}
              strokeWidth="2.2"
            />
            {/* Front Louver Vent Grill */}
            <line
              x1="366"
              y1="86"
              x2="462"
              y2="86"
              stroke={isAcOn ? '#0891B2' : '#A8A29E'}
              strokeWidth="2"
              strokeLinecap="round"
            />
            <line
              x1="370"
              y1="92"
              x2="458"
              y2="92"
              stroke={isAcOn ? '#06B6D4' : '#D6D3D1'}
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            {/* Digital Setpoint LED Display on AC — shows live tempC -> targetTempC when ON */}
            <rect
              x="418"
              y="62"
              width="48"
              height="16"
              rx="3"
              fill={isAcOn ? '#083344' : '#44403C'}
            />
            <text
              x="442"
              y="73"
              textAnchor="middle"
              className={`text-[8px] font-mono font-bold ${
                isAcOn ? 'fill-cyan-300' : 'fill-stone-400'
              }`}
            >
              {isAcOn ? `${tempC.toFixed(1)}→${targetTempC.toFixed(0)}°` : 'OFF'}
            </text>
            <text
              x="388"
              y="73"
              textAnchor="middle"
              className="fill-stone-700 text-[8.5px] font-mono font-bold"
            >
              STAGE 2 AC
            </text>

            {/* Animated Cool Breeze Waves when AC is ON (wave speed scales with temperature delta) */}
            {isAcOn && (
              <g stroke="#06B6D4" strokeWidth="2" fill="none" strokeLinecap="round">
                <path
                  d="M 372 108 Q 382 115 392 108 T 412 108"
                  className={isHighTempDemand ? 'ac-wave-fast-1' : 'ac-wave-1'}
                />
                <path
                  d="M 416 108 Q 426 115 436 108 T 456 108"
                  className={isHighTempDemand ? 'ac-wave-fast-1' : 'ac-wave-1'}
                />
                <path
                  d="M 376 118 Q 386 125 396 118 T 416 118"
                  className={isHighTempDemand ? 'ac-wave-fast-2' : 'ac-wave-2'}
                />
                <path
                  d="M 420 118 Q 430 125 440 118 T 460 118"
                  className={isHighTempDemand ? 'ac-wave-fast-2' : 'ac-wave-2'}
                />
              </g>
            )}

            {/* Label Plaque */}
            <rect
              x="352"
              y="142"
              width="124"
              height="34"
              rx="6"
              className="fill-white/95 dark:fill-slate-900/95 stroke-stone-300 dark:stroke-slate-700"
              strokeWidth="1.2"
            />
            <text
              x="414"
              y="156"
              textAnchor="middle"
              className="fill-stone-900 dark:fill-white text-[10px] font-bold"
            >
              CH5 · {ch5Ac?.name || 'Air Conditioner'}
            </text>
            <text
              x="414"
              y="169"
              textAnchor="middle"
              className={`text-[9px] font-mono font-bold ${
                isAcPending
                  ? 'fill-amber-600'
                  : isAcOn
                    ? 'fill-cyan-700 dark:fill-cyan-400'
                    : 'fill-stone-500'
              }`}
            >
              {isAcPending
                ? 'PENDING ACK...'
                : isAcOn
                  ? `COOLING → ${targetTempC.toFixed(1)}°C (1100W)`
                  : withinTargetBand
                    ? 'OFF · TARGET MET (0W)'
                    : 'OFF · STANDBY (0W)'}
            </text>
          </g>

          {/* ============================================================== */}
          {/* 6. CHANNEL 3: PORCH LIGHT (INTERACTIVE EXTERIOR LANTERN)       */}
          {/* ============================================================== */}

          {isPorchOn && (
            <circle
              cx="565"
              cy="102"
              r="72"
              fill="url(#porchLightGlow)"
              className="pointer-events-none"
            />
          )}

          <g
            onClick={() => ch3Porch && !isPorchPending && onToggleAppliance(ch3Porch, !isPorchOn)}
            className="cursor-pointer group"
            role="button"
            tabIndex={0}
            aria-label={`Channel 3 ${ch3Porch?.name || 'Porch Light'}: ${
              isPorchPending ? 'Pending' : isPorchOn ? 'ON' : 'OFF'
            }. Click to toggle.`}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && ch3Porch && !isPorchPending) {
                e.preventDefault();
                onToggleAppliance(ch3Porch, !isPorchOn);
              }
            }}
          >
            {isPorchOn && (
              <g stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" opacity="0.8">
                <line x1="565" y1="60" x2="565" y2="52" />
                <line x1="523" y1="102" x2="515" y2="102" />
                <line x1="607" y1="102" x2="615" y2="102" />
                <line x1="535" y1="73" x2="528" y2="66" />
                <line x1="595" y1="73" x2="602" y2="66" />
              </g>
            )}

            {isPorchPending && (
              <circle
                cx="565"
                cy="102"
                r="36"
                fill="none"
                stroke="#D97706"
                strokeWidth="2.5"
                strokeDasharray="6 4"
                className="power-trace-active"
              />
            )}

            <circle
              cx="565"
              cy="102"
              r="27"
              fill={isPorchOn ? '#FEF3C7' : '#F5F5F4'}
              stroke={isPorchPending ? '#D97706' : isPorchOn ? '#F59E0B' : '#A8A29E'}
              strokeWidth="2.5"
            />
            <circle
              cx="565"
              cy="102"
              r="13"
              fill={isPorchOn ? '#F59E0B' : '#D6D3D1'}
            />

            <rect
              x="511"
              y="138"
              width="108"
              height="34"
              rx="6"
              className="fill-white/95 dark:fill-slate-900/95 stroke-stone-300 dark:stroke-slate-700"
              strokeWidth="1.2"
            />
            <text
              x="565"
              y="152"
              textAnchor="middle"
              className="fill-stone-900 dark:fill-white text-[10px] font-bold"
            >
              CH3 · {ch3Porch?.name || 'Porch Light'}
            </text>
            <text
              x="565"
              y="165"
              textAnchor="middle"
              className={`text-[9.5px] font-mono font-bold ${
                isPorchPending
                  ? 'fill-amber-600'
                  : isPorchOn
                    ? 'fill-amber-600 dark:fill-amber-400'
                    : 'fill-stone-500'
              }`}
            >
              {isPorchPending ? 'PENDING ACK...' : isPorchOn ? 'ILLUMINATED (9W)' : 'OFF (0W)'}
            </text>
          </g>

          {/* ============================================================== */}
          {/* 7. CHANNEL 6: WASHING MACHINE (SPINNING DRUM IN LAUNDRY BAY)   */}
          {/* ============================================================== */}

          {isWasherOn && (
            <circle
              cx="678"
              cy="198"
              r="56"
              fill="url(#washerGlow)"
              className="pointer-events-none"
            />
          )}

          <g
            onClick={() => ch6Washer && !isWasherPending && onToggleAppliance(ch6Washer, !isWasherOn)}
            className="cursor-pointer group"
            role="button"
            tabIndex={0}
            aria-label={`Channel 6 ${ch6Washer?.name || 'Washing Machine'}: ${
              isWasherPending ? 'Pending' : isWasherOn ? 'ON' : 'OFF'
            }. Click to toggle.`}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && ch6Washer && !isWasherPending) {
                e.preventDefault();
                onToggleAppliance(ch6Washer, !isWasherOn);
              }
            }}
          >
            {/* Front-Load Washer Cabinet */}
            <rect
              x="634"
              y="148"
              width="88"
              height="86"
              rx="8"
              fill={isWasherOn ? '#EFF6FF' : '#FFFFFF'}
              stroke={isWasherPending ? '#D97706' : isWasherOn ? '#0284C7' : '#A8A29E'}
              strokeWidth="2.2"
            />
            {/* Top Control Panel Strip */}
            <line
              x1="636"
              y1="166"
              x2="720"
              y2="166"
              stroke={isWasherOn ? '#93C5FD' : '#E7E5E4'}
              strokeWidth="1.5"
            />
            <rect
              x="642"
              y="153"
              width="24"
              height="8"
              rx="2"
              fill={isWasherOn ? '#0284C7' : '#D6D3D1'}
            />
            <circle
              cx="708"
              cy="157"
              r="4.5"
              fill={isWasherOn ? '#0284C7' : '#A8A29E'}
            />

            {/* Outer Porthole Door Ring */}
            <circle
              cx="678"
              cy="198"
              r="24"
              fill={isWasherOn ? '#DBEAFE' : '#F5F5F4'}
              stroke={isWasherOn ? '#0284C7' : '#78716C'}
              strokeWidth="2.5"
            />

            {/* Spinning Laundry Drum & Agitator Paddles */}
            <g className={isWasherOn ? 'washer-drum-spinning' : isWasherPending ? 'washer-drum-pending' : ''}>
              <circle
                cx="678"
                cy="198"
                r="17"
                fill="none"
                stroke={isWasherOn ? '#0369A1' : '#A8A29E'}
                strokeWidth="1.5"
                strokeDasharray="5 3"
              />
              {/* Water / Suds Swirl Wave */}
              <path
                d="M 663 198 Q 670 190 678 198 T 693 198 A 15 15 0 0 1 663 198 Z"
                fill={isWasherOn ? '#38BDF8' : '#E7E5E4'}
                fillOpacity={isWasherOn ? '0.75' : '0.45'}
              />
              {/* 3 Drum Agitator Spokes */}
              <line
                x1="678"
                y1="181"
                x2="678"
                y2="189"
                stroke={isWasherOn ? '#0284C7' : '#78716C'}
                strokeWidth="2"
              />
              <line
                x1="663"
                y1="206"
                x2="670"
                y2="202"
                stroke={isWasherOn ? '#0284C7' : '#78716C'}
                strokeWidth="2"
              />
              <line
                x1="693"
                y1="206"
                x2="686"
                y2="202"
                stroke={isWasherOn ? '#0284C7' : '#78716C'}
                strokeWidth="2"
              />
            </g>

            {/* Label Plaque */}
            <rect
              x="625"
              y="240"
              width="106"
              height="34"
              rx="6"
              className="fill-white/95 dark:fill-slate-900/95 stroke-stone-300 dark:stroke-slate-700"
              strokeWidth="1.2"
            />
            <text
              x="678"
              y="254"
              textAnchor="middle"
              className="fill-stone-900 dark:fill-white text-[10px] font-bold"
            >
              CH6 · {ch6Washer?.name || 'Washing Machine'}
            </text>
            <text
              x="678"
              y="267"
              textAnchor="middle"
              className={`text-[9.5px] font-mono font-bold ${
                isWasherPending
                  ? 'fill-amber-600'
                  : isWasherOn
                    ? 'fill-sky-700 dark:fill-sky-400'
                    : 'fill-stone-500'
              }`}
            >
              {isWasherPending ? 'PENDING ACK...' : isWasherOn ? 'WASHING (500W)' : 'IDLE (0W)'}
            </text>
          </g>

          {/* ============================================================== */}
          {/* 8. CHANNEL 4: AUXILIARY LOAD SOCKET (INTERACTIVE + ACTIVE WAVE) */}
          {/* ============================================================== */}

          {isAuxOn && (
            <circle
              cx="385"
              cy="242"
              r="45"
              fill="url(#auxLoadGlow)"
              className="pointer-events-none"
            />
          )}

          <g
            onClick={() => ch4Aux && !isAuxPending && onToggleAppliance(ch4Aux, !isAuxOn)}
            className="cursor-pointer group"
            role="button"
            tabIndex={0}
            aria-label={`Channel 4 ${ch4Aux?.name || 'Auxiliary Load'}: ${
              isAuxPending ? 'Pending' : isAuxOn ? 'ON' : 'OFF'
            }. Click to toggle.`}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && ch4Aux && !isAuxPending) {
                e.preventDefault();
                onToggleAppliance(ch4Aux, !isAuxOn);
              }
            }}
          >
            <rect
              x="315"
              y="222"
              width="140"
              height="44"
              rx="8"
              fill={isAuxOn ? '#065F46' : '#FFFFFF'}
              stroke={isAuxPending ? '#D97706' : isAuxOn ? '#10B981' : '#A8A29E'}
              strokeWidth="2"
            />
            {/* Socket / Appliance Indicator */}
            <circle
              cx="336"
              cy="244"
              r="10"
              fill={isAuxOn ? '#10B981' : '#E7E5E4'}
            />
            <text
              x="392"
              y="241"
              textAnchor="middle"
              className={`text-[10px] font-bold ${
                isAuxOn ? 'fill-white' : 'fill-stone-900'
              }`}
            >
              CH4 · {ch4Aux?.name || 'Aux Load'}
            </text>
            <text
              x="392"
              y="255"
              textAnchor="middle"
              className={`text-[9px] font-mono font-bold ${
                isAuxPending
                  ? 'fill-amber-500'
                  : isAuxOn
                    ? 'fill-emerald-200'
                    : 'fill-stone-500'
              }`}
            >
              {isAuxPending ? 'PENDING ACK...' : isAuxOn ? 'ENERGIZED (25W)' : 'STANDBY (0W)'}
            </text>
          </g>

          {/* ============================================================== */}
          {/* 9. PIR MOTION SENSOR (RADAR WAVES) & BME280 ENVIRONMENT NODE   */}
          {/* ============================================================== */}

          {/* PIR Radar Waves when motion is detected */}
          {motionActive && (
            <g className="pointer-events-none">
              <circle
                cx="78"
                cy="90"
                r="24"
                fill="none"
                stroke="#0D9488"
                strokeWidth="2"
                className="pir-radar-1"
              />
              <circle
                cx="78"
                cy="90"
                r="45"
                fill="none"
                stroke="#14B8A6"
                strokeWidth="1.5"
                className="pir-radar-2"
              />
            </g>
          )}

          {/* PIR Sensor Node (Click to toggle motion in simulator) */}
          <g
            onClick={() => onUpdateSimulator && onUpdateSimulator({ motion: !motionActive })}
            className={onUpdateSimulator ? 'cursor-pointer' : ''}
            role={onUpdateSimulator ? 'button' : undefined}
            aria-label="PIR Infrared Motion Sensor"
          >
            <rect
              x="38"
              y="68"
              width="52"
              height="44"
              rx="6"
              fill={motionActive ? '#0F766E' : '#FFFFFF'}
              stroke={motionActive ? '#14B8A6' : '#A8A29E'}
              strokeWidth="1.8"
            />
            <circle
              cx="64"
              cy="83"
              r="7"
              fill={motionActive ? '#5EEAD4' : '#D6D3D1'}
            />
            <text
              x="64"
              y="104"
              textAnchor="middle"
              className={`text-[8px] font-mono font-bold ${
                motionActive ? 'fill-white' : 'fill-stone-700'
              }`}
            >
              PIR: {motionActive ? 'MOTION' : 'IDLE'}
            </text>
          </g>

          {/* BME280 Environmental Sensor Station + Live Animated Thermometer Bar & Explicit HVAC Relay Status */}
          <g>
            <rect
              x="38"
              y="206"
              width="256"
              height="66"
              rx="8"
              className="fill-stone-100 dark:fill-slate-800 stroke-stone-300 dark:stroke-slate-700"
              strokeWidth="1.5"
            />
            <text
              x="48"
              y="221"
              className="fill-stone-900 dark:fill-white text-[9px] font-bold"
            >
              BME280 · TARGET {targetTempC.toFixed(1)}°C ± {tempToleranceC.toFixed(1)}°C
            </text>
            {/* Explicit AC & Fan ON/OFF State Pill inside BME280 node */}
            <text
              x="284"
              y="221"
              textAnchor="end"
              className={`text-[8.5px] font-mono font-bold ${
                isAcOn
                  ? 'fill-cyan-700 dark:fill-cyan-300'
                  : isFanOn
                    ? 'fill-teal-700 dark:fill-teal-300'
                    : 'fill-stone-500'
              }`}
            >
              AC:{isAcOn ? 'ON' : 'OFF'} · FAN:{isFanOn ? 'ON' : 'OFF'}
            </text>
            <text
              x="48"
              y="237"
              className={`text-[11px] font-mono font-bold ${
                isAcOn
                  ? 'fill-cyan-700 dark:fill-cyan-300'
                  : tempC > targetTempC + tempToleranceC
                    ? 'fill-amber-600 dark:fill-amber-400'
                    : 'fill-teal-700 dark:fill-teal-400'
              }`}
            >
              {formatTemp(tempC, preferences.tempUnit)} · {formatNumber(humidityPct, 0, '% RH')}
            </text>

            {/* Animated Live Thermometer Mercury Bar (18°C to 34°C scale) with Target Marker */}
            <rect
              x="48"
              y="243"
              width="236"
              height="6"
              rx="3"
              fill="#D6D3D1"
            />
            <rect
              x="48"
              y="243"
              width={Math.round((236 * tempGaugePct) / 100)}
              height="6"
              rx="3"
              fill={
                isAcOn
                  ? '#0891B2'
                  : withinTargetBand
                    ? '#0D9488'
                    : tempC > targetTempC + tempToleranceC
                      ? '#D97706'
                      : '#0284C7'
              }
              className="transition-all duration-500"
            />
            {/* Target Setpoint Tick on Thermometer Bar */}
            <line
              x1={48 + Math.round((236 * targetMarkerPct) / 100)}
              y1="240"
              x2={48 + Math.round((236 * targetMarkerPct) / 100)}
              y2="252"
              stroke="#0F172A"
              strokeWidth="2"
            />

            <text
              x="48"
              y="264"
              className={`text-[8.5px] font-mono font-semibold ${
                isAcOn && thermalRate < 0
                  ? 'fill-cyan-700 dark:fill-cyan-400'
                  : thermalRate > 0
                    ? 'fill-amber-700 dark:fill-amber-400'
                    : 'fill-teal-700 dark:fill-teal-400'
              }`}
            >
              {thermalSimEnabled
                ? isAcOn
                  ? `▼ Cooling ${thermalRate.toFixed(2)}°C/tick (${
                      isFanOn ? 'CH5 AC + CH2 Fan ON' : 'CH5 AC ON'
                    })`
                  : withinTargetBand
                    ? isFanOn
                      ? `● Holding ${targetTempC.toFixed(1)}°C Band (CH2 Fan ON · CH5 AC OFF)`
                      : `● At ${targetTempC.toFixed(1)}°C Target (CH5 AC & CH2 Fan OFF)`
                    : isFanOn
                      ? `▲ Drift ${thermalRate >= 0 ? `+${thermalRate.toFixed(2)}` : thermalRate.toFixed(2)}°C/tick (CH2 Fan ON · CH5 AC OFF)`
                      : `▲ Ambient Drift +${Math.max(0, thermalRate).toFixed(2)}°C/tick (AC & Fan OFF)`
                : `Physics Paused · ${formatNumber(snapshot?.readings.pressure_hpa ?? 1012.8, 1, 'hPa')}`}
            </text>
          </g>

          {/* ============================================================== */}
          {/* 10. MC-38 MAGNETIC DOOR CONTACT & SWINGING DOOR LEAF           */}
          {/* ============================================================== */}

          <g
            onClick={() => onUpdateSimulator && onUpdateSimulator({ door_open: !doorOpen })}
            className={onUpdateSimulator ? 'cursor-pointer' : ''}
            role={onUpdateSimulator ? 'button' : undefined}
            aria-label={`MC-38 Magnetic Door Contact: ${doorOpen ? 'Door Open' : 'Door Closed'}. Click to toggle.`}
          >
            {/* Door Frame Opening in Wall x=485, y=150..215 */}
            <line
              x1="485"
              y1="150"
              x2="485"
              y2="215"
              stroke="#E7E5E4"
              strokeWidth="6"
            />

            {/* Door Swing Arc Guide */}
            <path
              d="M 485 215 A 65 65 0 0 0 540 180"
              fill="none"
              stroke="#A8A29E"
              strokeWidth="1"
              strokeDasharray="3 3"
            />

            {/* Swinging Door Leaf */}
            <g className={`door-leaf ${doorOpen ? 'door-leaf-open' : 'door-leaf-closed'}`}>
              <line
                x1="485"
                y1="150"
                x2="485"
                y2="215"
                stroke={doorOpen ? '#D97706' : '#0D9488'}
                strokeWidth="5"
                strokeLinecap="round"
              />
              {/* Magnet half on moving door leaf */}
              <rect
                x="480"
                y="206"
                width="10"
                height="8"
                rx="2"
                fill={doorOpen ? '#D97706' : '#0D9488'}
              />
            </g>

            {/* Fixed Frame Reed Switch Half */}
            <rect
              x="479"
              y="216"
              width="12"
              height="8"
              rx="2"
              fill={doorOpen ? '#DC2626' : '#0D9488'}
            />

            {/* MC-38 Status Badge */}
            <rect
              x="498"
              y="222"
              width="120"
              height="36"
              rx="6"
              className="fill-white/95 dark:fill-slate-900/95 stroke-stone-300 dark:stroke-slate-700"
              strokeWidth="1.2"
            />
            <text
              x="558"
              y="236"
              textAnchor="middle"
              className="fill-stone-900 dark:fill-white text-[9.5px] font-bold"
            >
              MC-38 Reed Contact
            </text>
            <text
              x="558"
              y="249"
              textAnchor="middle"
              className={`text-[9px] font-mono font-bold ${
                doorOpen ? 'fill-amber-600 dark:fill-amber-400' : 'fill-teal-700 dark:fill-teal-400'
              }`}
            >
              {doorOpen ? 'OPEN (SEPARATED)' : 'CLOSED (SEALED)'}
            </text>
          </g>

          {/* ============================================================== */}
          {/* 11. HARDWARE BUS BAY: ESP32-WROOM-32, 6-CH RELAY, PZEM-004T    */}
          {/* ============================================================== */}

          {/* Node A: ESP32-WROOM-32 Microcontroller */}
          <g>
            <rect
              x="38"
              y="310"
              width="206"
              height="64"
              rx="8"
              fill="#1C1917"
              stroke={isControllerOnline ? '#14B8A6' : '#EF4444'}
              strokeWidth="1.8"
            />
            <text x="52" y="330" className="fill-white text-[11px] font-mono font-bold">
              ESP32-WROOM-32 CONTROLLER
            </text>
            <text
              x="52"
              y="346"
              className={`text-[10px] font-mono ${
                isControllerOnline ? 'fill-teal-400' : 'fill-red-400'
              }`}
            >
              HTTP Poll: {isControllerOnline ? 'ONLINE (2s Heartbeat)' : 'OFFLINE (>30s Timeout)'}
            </text>
            <text x="52" y="362" className="fill-stone-400 text-[9px] font-mono">
              Mode: {(automation?.mode || 'manual').toUpperCase()} · Adapter: {automation?.adapter || 'mock'}
            </text>
          </g>

          {/* Animated Bus Trace: ESP32 -> 6-Ch Relay Module */}
          <line
            x1="244"
            y1="342"
            x2="274"
            y2="342"
            stroke={anyPending ? '#F59E0B' : '#14B8A6'}
            strokeWidth="2.5"
            strokeDasharray="4 4"
            className={isControllerOnline ? 'power-trace-active' : ''}
          />

          {/* Node B: 6-Channel Optocoupler Relay Board */}
          <g>
            <rect
              x="274"
              y="310"
              width="244"
              height="64"
              rx="8"
              fill="#1C1917"
              stroke="#57534E"
              strokeWidth="1.5"
            />
            <text x="288" y="328" className="fill-white text-[10px] font-mono font-bold">
              6-CHANNEL RELAY MODULE (IN1–IN6)
            </text>

            {/* 6 Relay LED Indicators */}
            {[
              { ch: 1, on: isLightOn, pending: isLightPending, x: 286 },
              { ch: 2, on: isFanOn, pending: isFanPending, x: 324 },
              { ch: 3, on: isPorchOn, pending: isPorchPending, x: 362 },
              { ch: 4, on: isAuxOn, pending: isAuxPending, x: 400 },
              { ch: 5, on: isAcOn, pending: isAcPending, x: 438 },
              { ch: 6, on: isWasherOn, pending: isWasherPending, x: 476 },
            ].map((r) => (
              <g key={r.ch}>
                <rect
                  x={r.x}
                  y="336"
                  width="32"
                  height="28"
                  rx="4"
                  fill={r.pending ? '#78350F' : r.on ? '#115E59' : '#292524'}
                  stroke={r.pending ? '#F59E0B' : r.on ? '#14B8A6' : '#44403C'}
                  strokeWidth="1.2"
                />
                <text
                  x={r.x + 16}
                  y="349"
                  textAnchor="middle"
                  className="fill-stone-300 text-[8px] font-mono"
                >
                  IN{r.ch}
                </text>
                <text
                  x={r.x + 16}
                  y="360"
                  textAnchor="middle"
                  className={`text-[8.5px] font-mono font-bold ${
                    r.pending ? 'fill-amber-400' : r.on ? 'fill-teal-300' : 'fill-stone-500'
                  }`}
                >
                  {r.pending ? 'WAIT' : r.on ? 'ON' : 'OFF'}
                </text>
              </g>
            ))}
          </g>

          {/* Animated AC Mains Trace: PZEM-004T -> 6-Ch Relay */}
          <line
            x1="518"
            y1="342"
            x2="544"
            y2="342"
            stroke={powerW > 0 ? '#F59E0B' : '#57534E'}
            strokeWidth="2.5"
            strokeDasharray="4 4"
            className={powerW > 0 ? 'power-trace-active' : ''}
          />

          {/* Node C: PZEM-004T AC Energy Meter */}
          <g>
            <rect
              x="544"
              y="310"
              width="178"
              height="64"
              rx="8"
              fill="#1C1917"
              stroke="#0D9488"
              strokeWidth="1.5"
            />
            <text x="556" y="328" className="fill-teal-400 text-[10px] font-mono font-bold">
              PZEM-004T AC ENERGY METER
            </text>
            <text x="556" y="346" className="fill-white text-[12px] font-mono font-bold">
              {formatNumber(powerW, 1, 'W')} · {formatNumber(voltageV, 1, 'V')}
            </text>
            <text x="556" y="362" className="fill-stone-400 text-[9px] font-mono">
              Total: {formatNumber(snapshot?.energy?.energy_kwh ?? simulator?.energy_kwh, 4, 'kWh')}
            </text>
          </g>
        </svg>
      </div>

      {/* Bottom Quick-Trigger Strip for Live Room Thermal Physics */}
      <div className="mt-3 pt-3 border-t border-stone-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <span className="font-semibold text-stone-800 dark:text-slate-200">
            {isAcOn && isFanOn
              ? `AC + Fan Cooling (${formatEta(estSecToTarget) || 'active'})`
              : isAcOn
                ? `AC Cooling (${formatEta(estSecToTarget) || 'active'})`
                : isFanOn
                  ? `Fan Holding ${targetTempC.toFixed(1)}°C Band`
                  : `HVAC Standby · Drift toward ${ambientTempC.toFixed(1)}°C`}
          </span>
          {(acCooldownRem > 0 || fanCooldownRem > 0) && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-700 dark:text-amber-400">
                Cycle Lock: {acCooldownRem > 0 ? `AC ${acCooldownRem}s` : `Fan ${fanCooldownRem}s`}
              </span>
            </>
          )}
        </div>

        {onUpdateSimulator && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-stone-500 text-[11px]">Test Temp:</span>
            <button
              type="button"
              onClick={() =>
                onUpdateSimulator({
                  temperature_c: Number(targetTempC.toFixed(1)),
                  thermal_simulation_enabled: true,
                })
              }
              className={`px-2 py-0.5 rounded font-mono text-[11px] border cursor-pointer ${
                withinTargetBand
                  ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-600 text-teal-800 dark:text-teal-300 font-semibold'
                  : 'bg-[#F7F6F2] dark:bg-slate-800 border-stone-300 dark:border-slate-700'
              }`}
            >
              {targetTempC.toFixed(1)}°C
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateSimulator({
                  temperature_c: 27.5,
                  thermal_simulation_enabled: true,
                })
              }
              className={`px-2 py-0.5 rounded font-mono text-[11px] border cursor-pointer ${
                tempC > targetTempC + tempToleranceC && tempC < 30
                  ? 'bg-cyan-50 dark:bg-cyan-950/60 border-cyan-600 text-cyan-800 dark:text-cyan-300 font-semibold'
                  : 'bg-[#F7F6F2] dark:bg-slate-800 border-stone-300 dark:border-slate-700'
              }`}
            >
              27.5°C
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateSimulator({
                  temperature_c: 32.0,
                  thermal_simulation_enabled: true,
                })
              }
              className={`px-2 py-0.5 rounded font-mono text-[11px] border cursor-pointer ${
                tempC >= 30
                  ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-600 text-amber-800 dark:text-amber-300 font-semibold'
                  : 'bg-[#F7F6F2] dark:bg-slate-800 border-stone-300 dark:border-slate-700'
              }`}
            >
              32.0°C
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateSimulator({
                  thermal_simulation_enabled: !thermalSimEnabled,
                })
              }
              className={`px-2 py-0.5 rounded font-mono text-[11px] border cursor-pointer ${
                thermalSimEnabled
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-600 text-emerald-800 dark:text-emerald-300 font-semibold'
                  : 'bg-stone-100 dark:bg-slate-800 border-stone-300 dark:border-slate-700 text-stone-500'
              }`}
            >
              Physics: {thermalSimEnabled ? 'LIVE' : 'PAUSED'}
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
