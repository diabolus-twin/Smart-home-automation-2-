import React, { useState, useEffect } from 'react';
import {
  Cpu,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Sliders,
  Calendar,
  BookOpen,
  Sparkles,
  ShieldCheck,
  RefreshCw,
  Zap,
  Play,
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
  UserPreferences,
} from '../types/smartHome';
import { api } from '../services/api';
import {
  formatEpochTime,
  PAPER_APPLIANCE_SPECS,
  runPaperHeuristicSchedule,
} from '../utils/formatters';

interface AutomationScreenProps {
  device: Device | null;
  appliances: Appliance[];
  automation: AutomationConfigResponse | null;
  runs: AutomationRun[];
  commands: Command[];
  preferences: UserPreferences;
  onSaveAutomation: (payload: AutomationConfigPayload) => Promise<void>;
}

export const AutomationScreen: React.FC<AutomationScreenProps> = ({
  device,
  appliances,
  automation,
  runs,
  commands,
  preferences,
  onSaveAutomation,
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
  const [schedules, setSchedules] = useState<ScheduleItem[]>(
    automation?.rules?.schedules || []
  );

  // Budget Specifier & Cost-Constrained Optimizer parameters
  const [budgetEnabled, setBudgetEnabled] = useState<boolean>(
    automation?.rules?.budget_enabled ?? true
  );
  const [budgetPeriod, setBudgetPeriod] = useState<BudgetPeriod>(
    automation?.rules?.budget_period || 'daily'
  );
  const [budgetLimitCost, setBudgetLimitCost] = useState<number>(
    automation?.rules?.budget_limit_cost ?? 9.0
  );
  const [optimizationStrategy, setOptimizationStrategy] = useState<BudgetOptimizationStrategy>(
    automation?.rules?.optimization_strategy || 'balanced'
  );
  const [testingBudgetDemo, setTestingBudgetDemo] = useState<boolean>(false);

  // Paper Heuristic Scheduler Peak Limit & Daily Budget Cap
  const [peakLimitW, setPeakLimitW] = useState<number>(5500);
  const [schedulerBudgetCapInr, setSchedulerBudgetCapInr] = useState<number | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [fieldErrors, setFieldErrors] = useState<{
    allowlist?: string;
    tempThreshold?: string;
    maxAge?: string;
    minSwitch?: string;
    budgetLimit?: string;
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
        setBudgetEnabled(automation.rules.budget_enabled ?? true);
        setBudgetPeriod(automation.rules.budget_period || 'daily');
        setBudgetLimitCost(
          automation.rules.budget_limit_cost ??
            (automation.rules.budget_period === 'monthly' ? 250.0 : 9.0)
        );
        setOptimizationStrategy(automation.rules.optimization_strategy || 'balanced');
        setSchedules(automation.rules.schedules || []);
      }
    }
  }, [automation]);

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
    }
  ) => {
    const targetMode = overrideMode ?? mode;
    const targetBudgetEnabled = overrideBudget?.enabled ?? budgetEnabled;
    const targetBudgetPeriod = overrideBudget?.period ?? budgetPeriod;
    const targetBudgetLimit = overrideBudget?.limitCost ?? budgetLimitCost;
    const targetStrategy = overrideBudget?.strategy ?? optimizationStrategy;

    const errs: typeof fieldErrors = {};

    if (targetMode === 'automatic' && allowedIds.length === 0) {
      errs.allowlist = 'Automatic mode requires at least one allowlisted appliance channel.';
    }
    if (tempOffC >= tempOnC) {
      errs.tempThreshold =
        'Validation Error: The Fan OFF temperature threshold must be strictly lower than the ON threshold (hysteresis band).';
    }
    if (maxAgeSeconds < 5 || maxAgeSeconds > 300) {
      errs.maxAge = 'Snapshot freshness limit must be between 5 and 300 seconds.';
    }
    if (minSwitchSeconds < 2 || minSwitchSeconds > 3600) {
      errs.minSwitch = 'Relay switching guard must be between 2 and 3600 seconds.';
    }
    if (targetBudgetLimit <= 0 || Number.isNaN(targetBudgetLimit)) {
      errs.budgetLimit = 'Target budget limit must be greater than zero.';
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
      setSaveMessage({
        type: 'ok',
        text: `Automation & Budget Policy saved (Mode: ${targetMode.toUpperCase()}, Budget: ${
          targetBudgetEnabled
            ? `${preferences.currencySymbol}${targetBudgetLimit.toFixed(2)}/${targetBudgetPeriod} [${targetStrategy.toUpperCase()}]`
            : 'OFF'
        }, Revision #${(automation?.revision ?? 0) + 1}).`,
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

  const runLiveBudgetSheddingDemo = async () => {
    setTestingBudgetDemo(true);
    setSaveMessage(null);
    try {
      const res = await api.triggerScenario('budget_optimization');
      setSaveMessage({
        type: 'ok',
        text: res.message,
      });
    } catch (err: any) {
      setSaveMessage({
        type: 'err',
        text: err?.message || 'Failed to run budget optimization scenario.',
      });
    } finally {
      setTestingBudgetDemo(false);
    }
  };

  const toggleSchedule = (id: string) => {
    setSchedules((prev) =>
      prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s))
    );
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

  const heuristicSchedule = runPaperHeuristicSchedule(peakLimitW, schedulerBudgetCapInr);
  const budgetTel = automation?.budget_telemetry || null;
  const derivedKwhLimit =
    preferences.tariffInr > 0 ? budgetLimitCost / preferences.tariffInr : 0;

  return (
    <div className="space-y-6">
      {/* Top Mode & Manual Override Policy Header */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-slate-400 mb-1">
              <span>Controller: {device?.name || 'ESP32-WROOM-32'}</span>
              <span aria-hidden="true">·</span>
              <span>Adapter: {automation?.adapter || adapterName}</span>
              <span aria-hidden="true">·</span>
              <span>Config Revision: #{automation?.revision ?? 1}</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-stone-900 dark:text-white">
              Automation Rules, Adapter Queue & Schedules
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
                Manual Mode (Paused)
              </button>
            </div>
          </div>
        </div>

        {/* Explicit Backend Manual-Override Policy Notice */}
        <div className="mt-4 p-3.5 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/80 dark:border-slate-800 text-xs text-stone-700 dark:text-slate-300 flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
          <div>
            <strong className="font-semibold text-stone-900 dark:text-white">
              Backend Manual-Override Policy (`app/commands.py`):
            </strong>{' '}
            Submitting any manual ON/OFF command while in Automatic mode immediately pauses automatic control for the entire controller (`mode='manual'`), increments the configuration `revision` to discard in-flight algorithm decisions, and cancels pending automatic commands. Re-enable Automatic mode above when ready.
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

      {/* Energy Budget Specifier & Cost-Constrained Algorithm Optimizer */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-stone-200/80 dark:border-slate-800">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-teal-700 dark:text-teal-400 font-semibold mb-1">
              <Zap className="w-3.5 h-3.5" />
              <span>COST-AWARE ALGORITHM ENGINE · CLOSED-LOOP LOAD OPTIMIZER</span>
            </div>
            <h2 className="font-display text-lg font-bold text-stone-900 dark:text-white">
              Household Energy Budget Specifier & Automatic Load Optimization
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
              When a target budget is set, the backend algorithm continuously compares cumulative PZEM-004T consumption and active wattage projection against your cap—dynamically shifting thermal setpoints and shedding lowest-priority relay channels first.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={testingBudgetDemo || saving}
              onClick={runLiveBudgetSheddingDemo}
              className="px-3.5 py-2 rounded-lg bg-stone-900 dark:bg-slate-800 hover:bg-stone-800 dark:hover:bg-slate-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 text-teal-400" />
              <span>
                {testingBudgetDemo
                  ? 'Triggering Optimization...'
                  : 'Demo: Energize All 6 Loads (1706W) & Trigger Budget Shedding'}
              </span>
            </button>

            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200 dark:border-slate-800 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={budgetEnabled}
                onChange={(e) => {
                  const next = e.target.checked;
                  setBudgetEnabled(next);
                  validateAndSave(undefined, { enabled: next });
                }}
                className="w-4 h-4 accent-teal-700 rounded"
              />
              <span>{budgetEnabled ? 'Budget Optimizer Active' : 'Budget Optimizer Disabled'}</span>
            </label>
          </div>
        </div>

        {/* Budget Configuration Controls + Live Algorithm Response Matrix */}
        <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 6 Cols: Budget Specifier Inputs & Strategy */}
          <div className="lg:col-span-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                  Budget Accounting Window
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setBudgetPeriod('daily');
                      if (budgetLimitCost > 60) setBudgetLimitCost(9.0);
                    }}
                    className={`py-1.5 rounded font-semibold cursor-pointer ${
                      budgetPeriod === 'daily'
                        ? 'bg-teal-700 text-white'
                        : 'text-stone-600 dark:text-slate-400'
                    }`}
                  >
                    Daily Budget
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBudgetPeriod('monthly');
                      if (budgetLimitCost < 40) setBudgetLimitCost(250.0);
                    }}
                    className={`py-1.5 rounded font-semibold cursor-pointer ${
                      budgetPeriod === 'monthly'
                        ? 'bg-teal-700 text-white'
                        : 'text-stone-600 dark:text-slate-400'
                    }`}
                  >
                    Monthly Budget
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="budget-limit-input"
                  className="block font-medium text-stone-700 dark:text-slate-300 mb-1"
                >
                  Target {budgetPeriod === 'daily' ? 'Daily' : 'Monthly'} Cap ({preferences.currencySymbol})
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="budget-limit-input"
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="10000"
                    value={budgetLimitCost}
                    onChange={(e) => {
                      setBudgetLimitCost(Number(e.target.value));
                      setFieldErrors((prev) => ({ ...prev, budgetLimit: undefined }));
                    }}
                    className="w-full px-3 py-1.5 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-mono text-sm font-semibold"
                  />
                  <span className="font-mono text-[11px] text-stone-500 whitespace-nowrap">
                    ≈ {derivedKwhLimit.toFixed(2)} kWh
                  </span>
                </div>
                {fieldErrors.budgetLimit && (
                  <p className="mt-1 text-red-600 dark:text-red-400">{fieldErrors.budgetLimit}</p>
                )}
              </div>
            </div>

            {/* Interactive Budget Slider & Quick Presets */}
            <div className="p-3.5 rounded-xl bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/80 dark:border-slate-800 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-stone-700 dark:text-slate-300">
                  Adjust Budget Target ({preferences.currencySymbol}
                  {budgetLimitCost.toFixed(2)} / {budgetPeriod === 'daily' ? 'day' : 'month'})
                </span>
                <span className="font-mono text-stone-500">
                  Tariff: {preferences.currencySymbol}
                  {preferences.tariffInr}/kWh
                </span>
              </div>
              <input
                type="range"
                min={budgetPeriod === 'daily' ? 1.5 : 45}
                max={budgetPeriod === 'daily' ? 20 : 600}
                step={budgetPeriod === 'daily' ? 0.25 : 5}
                value={budgetLimitCost}
                onChange={(e) => setBudgetLimitCost(Number(e.target.value))}
                className="w-full accent-teal-700 cursor-pointer"
              />
              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
                <span className="text-[11px] text-stone-500">Quick Presets:</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const spent = budgetTel?.spent_cost ?? 3.5;
                      const tight = Number(Math.max(1.5, spent + 0.15).toFixed(2));
                      setBudgetPeriod('daily');
                      setBudgetLimitCost(tight);
                      setOptimizationStrategy('eco_strict');
                      validateAndSave('automatic', {
                        enabled: true,
                        period: 'daily',
                        limitCost: tight,
                        strategy: 'eco_strict',
                      });
                    }}
                    className="px-2.5 py-1 rounded bg-amber-100 dark:bg-amber-950/70 hover:bg-amber-200 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-800 font-medium text-[11px] cursor-pointer"
                  >
                    Strict Cap (Force Load Shedding)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const spent = budgetTel?.spent_cost ?? 3.5;
                      const proactive = Number(Math.max(2.0, spent + 0.45).toFixed(2));
                      setBudgetPeriod('daily');
                      setBudgetLimitCost(proactive);
                      setOptimizationStrategy('balanced');
                      validateAndSave('automatic', {
                        enabled: true,
                        period: 'daily',
                        limitCost: proactive,
                        strategy: 'balanced',
                      });
                    }}
                    className="px-2.5 py-1 rounded bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 text-teal-900 dark:text-teal-200 border border-teal-300 dark:border-teal-800 font-medium text-[11px] cursor-pointer"
                  >
                    Proactive Eco (Shed CH4 + Shift Fan)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBudgetPeriod('daily');
                      setBudgetLimitCost(14.0);
                      setOptimizationStrategy('comfort_first');
                      validateAndSave('automatic', {
                        enabled: true,
                        period: 'daily',
                        limitCost: 14.0,
                        strategy: 'comfort_first',
                      });
                    }}
                    className="px-2.5 py-1 rounded bg-white dark:bg-slate-900 hover:bg-stone-100 text-stone-700 dark:text-slate-300 border border-stone-300 dark:border-slate-700 font-medium text-[11px] cursor-pointer"
                  >
                    Generous ({preferences.currencySymbol}14/day)
                  </button>
                </div>
              </div>
            </div>

            {/* Optimization Strategy Selector */}
            <div className="text-xs">
              <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1.5">
                Algorithm Optimization Policy (`optimization_strategy`)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    {
                      id: 'eco_strict',
                      title: 'Eco Strict',
                      desc: 'Starts at 68% cap; +2.0°C fan shift; sheds CH4, CH3 & CH2 at 88%+.',
                    },
                    {
                      id: 'balanced',
                      title: 'Balanced (Default)',
                      desc: 'Starts at 80% cap; sheds CH4 (25W) & shifts fan +1.5°C; hard cap at 98%.',
                    },
                    {
                      id: 'comfort_first',
                      title: 'Comfort Priority',
                      desc: 'Preserves fan cooling; only sheds non-essential CH4/CH3 at 92%+.',
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setOptimizationStrategy(item.id)}
                    className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                      optimizationStrategy === item.id
                        ? 'bg-teal-50/70 dark:bg-teal-950/40 border-teal-600 text-stone-900 dark:text-white'
                        : 'bg-[#F7F6F2] dark:bg-slate-950 border-stone-200 dark:border-slate-800 text-stone-600 dark:text-slate-400'
                    }`}
                  >
                    <div className="font-semibold">{item.title}</div>
                    <div className="text-[11px] mt-0.5 leading-snug opacity-85">{item.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => validateAndSave('automatic')}
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
              >
                {saving ? 'Applying Budget Policy...' : 'Apply Budget & Run Optimizer'}
              </button>
            </div>
          </div>

          {/* Right 6 Cols: Live Budget Utilization & Algorithm Action Telemetry */}
          <div className="lg:col-span-6 p-4 rounded-xl bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/90 dark:border-slate-800 flex flex-col justify-between space-y-4 text-xs">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="font-display text-sm font-semibold text-stone-900 dark:text-white">
                  Live Budget Telemetry & Algorithm Actions
                </div>
                {budgetTel && (
                  <span
                    className={`px-2.5 py-0.5 rounded font-mono text-[11px] font-semibold uppercase ${
                      budgetTel.state === 'budget_exceeded'
                        ? 'bg-red-100 dark:bg-red-950/80 text-red-800 dark:text-red-300 border border-red-300 dark:border-red-800'
                        : budgetTel.state === 'optimizing_proactive'
                          ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800'
                          : budgetTel.state === 'within_budget'
                            ? 'bg-teal-100 dark:bg-teal-950/80 text-teal-800 dark:text-teal-300 border border-teal-300 dark:border-teal-800'
                            : 'bg-stone-200 dark:bg-slate-800 text-stone-600 dark:text-slate-400'
                    }`}
                  >
                    {budgetTel.state === 'budget_exceeded'
                      ? 'CAP EXCEEDED · HARD SHEDDING'
                      : budgetTel.state === 'optimizing_proactive'
                        ? 'PROACTIVE ECO OPTIMIZING'
                        : budgetTel.state === 'within_budget'
                          ? 'WITHIN BUDGET CAP'
                          : 'OPTIMIZER INACTIVE'}
                  </span>
                )}
              </div>

              {/* Spent vs Projected vs Cap KPIs */}
              <div className="grid grid-cols-3 gap-2.5 mb-3">
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800">
                  <div className="text-[11px] text-stone-500">Spent So Far</div>
                  <div className="font-mono text-sm font-bold text-stone-900 dark:text-white mt-0.5">
                    {preferences.currencySymbol}
                    {(budgetTel?.spent_cost ?? 0).toFixed(2)}
                  </div>
                  <div className="font-mono text-[10px] text-stone-500">
                    {(budgetTel?.spent_kwh ?? 0).toFixed(3)} kWh ({budgetTel?.utilization_pct ?? 0}%)
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800">
                  <div className="text-[11px] text-stone-500">
                    Projected ({budgetTel?.active_power_w ?? 0}W load)
                  </div>
                  <div
                    className={`font-mono text-sm font-bold mt-0.5 ${
                      (budgetTel?.projected_utilization_pct ?? 0) >= 100
                        ? 'text-red-600 dark:text-red-400'
                        : (budgetTel?.projected_utilization_pct ?? 0) >= 80
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-teal-700 dark:text-teal-400'
                    }`}
                  >
                    {preferences.currencySymbol}
                    {(budgetTel?.projected_cost ?? 0).toFixed(2)}
                  </div>
                  <div className="font-mono text-[10px] text-stone-500">
                    {budgetTel?.projected_utilization_pct ?? 0}% of cap ({budgetTel?.remaining_hours ?? 6}h left)
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800">
                  <div className="text-[11px] text-stone-500">Effective Setpoints</div>
                  <div className="font-mono text-sm font-bold text-stone-900 dark:text-white mt-0.5">
                    Fan: {(budgetTel?.effective_temp_on_c ?? tempOnC).toFixed(1)} °C
                  </div>
                  <div className="font-mono text-[10px] text-stone-500">
                    PIR Timeout: {budgetTel?.effective_motion_timeout_s ?? motionTimeoutSec}s
                  </div>
                </div>
              </div>

              {/* Utilization Progress Bar */}
              <div className="space-y-1 mb-3">
                <div className="flex justify-between text-[11px] font-mono text-stone-600 dark:text-slate-400">
                  <span>Actual: {budgetTel?.utilization_pct ?? 0}%</span>
                  <span>
                    Projected: {budgetTel?.projected_utilization_pct ?? 0}% of {preferences.currencySymbol}
                    {(budgetTel?.budget_limit_cost ?? budgetLimitCost).toFixed(2)}
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-stone-200 dark:bg-slate-800 overflow-hidden relative">
                  <div
                    style={{
                      width: `${Math.min(100, budgetTel?.projected_utilization_pct ?? 0)}%`,
                    }}
                    className={`h-full transition-all ${
                      (budgetTel?.projected_utilization_pct ?? 0) >= 100
                        ? 'bg-red-500/40'
                        : (budgetTel?.projected_utilization_pct ?? 0) >= 80
                          ? 'bg-amber-500/40'
                          : 'bg-teal-500/30'
                    }`}
                  />
                  <div
                    style={{
                      width: `${Math.min(100, budgetTel?.utilization_pct ?? 0)}%`,
                    }}
                    className={`h-full absolute inset-y-0 left-0 transition-all ${
                      (budgetTel?.utilization_pct ?? 0) >= 100
                        ? 'bg-red-600'
                        : (budgetTel?.utilization_pct ?? 0) >= 80
                          ? 'bg-amber-600'
                          : 'bg-teal-700'
                    }`}
                  />
                </div>
              </div>

              {/* 6-Channel Priority Load Shedding Matrix */}
              <div>
                <div className="text-[11px] font-semibold text-stone-700 dark:text-slate-300 mb-1.5">
                  6-Channel Relay Priority Hierarchy & Current Optimizer Decision:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    {
                      channel: 1,
                      name: appliances[0]?.name || 'Room Light',
                      watts: 12,
                      tier: 'P1 · Essential Safety',
                      policy: `Timeout ${budgetTel?.effective_motion_timeout_s ?? motionTimeoutSec}s`,
                    },
                    {
                      channel: 2,
                      name: appliances[1]?.name || 'Ceiling Fan',
                      watts: 60,
                      tier: 'P2 · Low-Power Comfort',
                      policy: budgetTel?.shed_channels.includes(2)
                        ? 'SHED (OFF · Cap Breached)'
                        : `ON >= ${(budgetTel?.effective_temp_on_c ?? tempOnC).toFixed(1)} °C`,
                    },
                    {
                      channel: 3,
                      name: appliances[2]?.name || 'Porch Light',
                      watts: 9,
                      tier: 'P3 · Perimeter Load',
                      policy: budgetTel?.shed_channels.includes(3)
                        ? 'SHED (Auto OFF by Budget)'
                        : 'Permitted by Schedule',
                    },
                    {
                      channel: 4,
                      name: appliances[3]?.name || 'Auxiliary Load',
                      watts: 25,
                      tier: 'P4 · Deferrable Socket',
                      policy: budgetTel?.shed_channels.includes(4)
                        ? 'SHED FIRST (Auto OFF)'
                        : 'Permitted Within Cap',
                    },
                    {
                      channel: 5,
                      name: appliances[4]?.name || 'Air Conditioner',
                      watts: 1100,
                      tier: 'P5 · High-Watt HVAC',
                      policy: budgetTel?.shed_channels.includes(5)
                        ? 'SHED (Substituted by 60W Fan)'
                        : 'ON >= 30.0 °C Within Cap',
                    },
                    {
                      channel: 6,
                      name: appliances[5]?.name || 'Washing Machine',
                      watts: 500,
                      tier: 'P6 · Shiftable Laundry',
                      policy: budgetTel?.shed_channels.includes(6)
                        ? 'DEFERRED (Auto OFF by Cap)'
                        : 'Permitted / Off-Peak Cycle',
                    },
                  ].map((chItem) => {
                    const isShed = budgetTel?.shed_channels.includes(chItem.channel);
                    return (
                      <div
                        key={chItem.channel}
                        className={`p-2 rounded-lg border flex items-center justify-between gap-2 ${
                          isShed
                            ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800'
                            : 'bg-white dark:bg-slate-900 border-stone-200/80 dark:border-slate-800'
                        }`}
                      >
                        <div>
                          <div className="font-semibold text-stone-900 dark:text-white">
                            CH{chItem.channel} · {chItem.name} ({chItem.watts}W)
                          </div>
                          <div className="text-[10px] font-mono text-stone-500">{chItem.tier}</div>
                        </div>
                        <span
                          className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                            isShed
                              ? 'bg-amber-200/80 dark:bg-amber-900 text-amber-950 dark:text-amber-200'
                              : 'bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300'
                          }`}
                        >
                          {chItem.policy}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Active Optimization Reasons */}
            {budgetTel?.active_optimizations && budgetTel.active_optimizations.length > 0 && (
              <div className="pt-2.5 border-t border-stone-200/80 dark:border-slate-800 text-[11px] text-stone-600 dark:text-slate-300 space-y-1">
                {budgetTel.active_optimizations.map((note, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                    <span>{note}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Main Two-Column Section: Natural-Language Rules + Adapter Guardrails */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 7 Cols: Understandable Rule-Based Automation */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white">
                  Environmental & Motion Automation Rules
                </h2>
                <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                  Evaluated on each canonical sensor snapshot when controller is in Automatic mode
                </p>
              </div>
              <Sliders className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>

            <div className="space-y-4">
              {/* Rule 1: PIR Motion Lighting */}
              <div className="p-4 rounded-xl bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/90 dark:border-slate-800">
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-stone-900 dark:text-white">
                      Rule 1: PIR Motion-Triggered Lighting
                    </h3>
                    <p className="text-xs text-stone-600 dark:text-slate-300 mt-0.5">
                      Turn <strong>{appliances[0]?.name || 'Room Light'} (Channel 1)</strong> ON when PIR motion is detected, and turn it OFF after{' '}
                      <strong className="font-mono">{motionTimeoutSec}s</strong> without motion.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={motionLightEnabled}
                      onChange={(e) => setMotionLightEnabled(e.target.checked)}
                      className="w-4 h-4 accent-teal-700 rounded"
                    />
                    <span>{motionLightEnabled ? 'Enabled' : 'Disabled'}</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-stone-200/70 dark:border-slate-800 text-xs">
                  <div>
                    <label className="block text-stone-500 dark:text-slate-400 mb-1">
                      Target Relay Channel
                    </label>
                    <div className="px-3 py-1.5 rounded bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 font-medium">
                      CH 1 · {appliances[0]?.name || 'Room Light'} (ID #{appliances[0]?.id || 1})
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="motion-timeout-input"
                      className="block text-stone-500 dark:text-slate-400 mb-1"
                    >
                      Inactivity Timeout (seconds)
                    </label>
                    <input
                      id="motion-timeout-input"
                      type="number"
                      min={10}
                      max={3600}
                      value={motionTimeoutSec}
                      onChange={(e) => setMotionTimeoutSec(Number(e.target.value))}
                      className="w-full px-3 py-1.5 rounded bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Rule 2: BME280 Temperature Fan Control with Hysteresis Validation */}
              <div className="p-4 rounded-xl bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/90 dark:border-slate-800">
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-stone-900 dark:text-white">
                      Rule 2: BME280 Temperature Fan Control (`mock_decide`)
                    </h3>
                    <p className="text-xs text-stone-600 dark:text-slate-300 mt-0.5">
                      Turn <strong>{appliances[1]?.name || 'Ceiling Fan'} (Channel 2)</strong> ON at or above{' '}
                      <strong className="font-mono">{tempOnC.toFixed(1)} °C</strong>, and turn it OFF below{' '}
                      <strong className="font-mono">{tempOffC.toFixed(1)} °C</strong>.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={tempFanEnabled}
                      onChange={(e) => setTempFanEnabled(e.target.checked)}
                      className="w-4 h-4 accent-teal-700 rounded"
                    />
                    <span>{tempFanEnabled ? 'Enabled' : 'Disabled'}</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-stone-200/70 dark:border-slate-800 text-xs">
                  <div>
                    <label
                      htmlFor="temp-on-input"
                      className="block text-stone-500 dark:text-slate-400 mb-1"
                    >
                      Turn Fan ON Threshold (°C)
                    </label>
                    <input
                      id="temp-on-input"
                      type="number"
                      step="0.5"
                      min={15}
                      max={50}
                      value={tempOnC}
                      onChange={(e) => {
                        setTempOnC(Number(e.target.value));
                        setFieldErrors((prev) => ({ ...prev, tempThreshold: undefined }));
                      }}
                      className="w-full px-3 py-1.5 rounded bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 font-mono"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="temp-off-input"
                      className="block text-stone-500 dark:text-slate-400 mb-1"
                    >
                      Turn Fan OFF Threshold (°C)
                    </label>
                    <input
                      id="temp-off-input"
                      type="number"
                      step="0.5"
                      min={10}
                      max={49}
                      value={tempOffC}
                      onChange={(e) => {
                        setTempOffC(Number(e.target.value));
                        setFieldErrors((prev) => ({ ...prev, tempThreshold: undefined }));
                      }}
                      className="w-full px-3 py-1.5 rounded bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 font-mono"
                    />
                  </div>
                </div>

                {fieldErrors.tempThreshold && (
                  <p role="alert" className="mt-2.5 text-xs text-red-600 dark:text-red-400 font-medium">
                    {fieldErrors.tempThreshold}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-stone-200/80 dark:border-slate-800 flex items-center justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() => validateAndSave()}
              className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {saving ? 'Saving Configuration...' : 'Save Rules & Guardrails'}
            </button>
          </div>
        </section>

        {/* Right 5 Cols: Backend AutomationConfig Allowlist & Timing Guards */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6 flex flex-col justify-between">
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white">
                Adapter Guardrails & Appliance Allowlist
              </h2>
              <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                Enforced by `POST /api/devices/{'{id}'}/automation` before any command is queued
              </p>
            </div>

            {/* Appliance Allowlist Checkboxes */}
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-slate-300 mb-2">
                Allowlisted Appliances (`allowed_appliance_ids`)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {appliances.map((app) => {
                  const checked = allowedIds.includes(app.id);
                  return (
                    <label
                      key={app.id}
                      className={`p-2.5 rounded-lg border text-xs flex items-center gap-2.5 cursor-pointer transition-colors ${
                        checked
                          ? 'bg-teal-50/60 dark:bg-teal-950/30 border-teal-600/50 text-stone-900 dark:text-white'
                          : 'bg-[#F7F6F2] dark:bg-slate-950 border-stone-200 dark:border-slate-800 text-stone-600 dark:text-slate-400'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAllowedId(app.id)}
                        className="w-4 h-4 accent-teal-700 rounded"
                      />
                      <div>
                        <div className="font-semibold">{app.name}</div>
                        <div className="text-[11px] font-mono text-stone-500">
                          CH {app.channel} · ID #{app.id}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
              {fieldErrors.allowlist && (
                <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">
                  {fieldErrors.allowlist}
                </p>
              )}
            </div>

            {/* Freshness & Debounce Limits */}
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label
                  htmlFor="max-age-input"
                  className="block font-medium text-stone-700 dark:text-slate-300 mb-1"
                >
                  Snapshot Max Age (5–300s)
                </label>
                <input
                  id="max-age-input"
                  type="number"
                  min={5}
                  max={300}
                  value={maxAgeSeconds}
                  onChange={(e) => setMaxAgeSeconds(Number(e.target.value))}
                  className="w-full px-3 py-1.5 rounded bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-mono"
                />
                {fieldErrors.maxAge && (
                  <p className="mt-1 text-red-600 dark:text-red-400">{fieldErrors.maxAge}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="min-switch-input"
                  className="block font-medium text-stone-700 dark:text-slate-300 mb-1"
                >
                  Relay Switch Guard (2–3600s)
                </label>
                <input
                  id="min-switch-input"
                  type="number"
                  min={2}
                  max={3600}
                  value={minSwitchSeconds}
                  onChange={(e) => setMinSwitchSeconds(Number(e.target.value))}
                  className="w-full px-3 py-1.5 rounded bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-mono"
                />
                {fieldErrors.minSwitch && (
                  <p className="mt-1 text-red-600 dark:text-red-400">{fieldErrors.minSwitch}</p>
                )}
              </div>
            </div>

            {/* Adapter Selection */}
            <div className="text-xs">
              <label
                htmlFor="adapter-select"
                className="block font-medium text-stone-700 dark:text-slate-300 mb-1"
              >
                Configured Backend Subprocess Adapter (`AUTOMATION_ADAPTER`)
              </label>
              <select
                id="adapter-select"
                value={adapterName}
                onChange={(e) => setAdapterName(e.target.value)}
                className="w-full px-3 py-2 rounded bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-mono text-xs"
              >
                <option value="mock">mock (28 °C threshold & motion demonstration)</option>
                <option value="examples.algorithm_template:decide">
                  examples.algorithm_template:decide (No-op integration template)
                </option>
                <option value="disabled">disabled (Reject automatic mode)</option>
              </select>
            </div>

            {/* Unreliable Clock Opt-In */}
            <label className="flex items-start gap-2.5 text-xs text-stone-600 dark:text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={allowUnreliableClock}
                onChange={(e) => setAllowUnreliableClock(e.target.checked)}
                className="w-4 h-4 accent-teal-700 rounded mt-0.5"
              />
              <span>
                Allow automatic decisions when ESP32 clock is <code className="font-mono">unreliable</code> (uses backend receipt timestamp; do not enable for delayed offline buffer uploads).
              </span>
            </label>
          </div>
        </section>
      </div>

      {/* Time-Based Schedules Section */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>Time-of-Day Appliance Schedules</span>
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
              Applicable Household Timezone: <strong className="font-mono">{preferences.timezone}</strong>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {schedules.map((sched) => {
            const targetApp = appliances.find((a) => a.id === sched.appliance_id);
            return (
              <div
                key={sched.id}
                className="p-4 rounded-xl bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/90 dark:border-slate-800 flex flex-col justify-between text-xs"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-stone-900 dark:text-white">
                        {sched.name}
                      </h3>
                      <div className="text-stone-500 dark:text-slate-400 mt-0.5">
                        Target: <strong>{targetApp?.name || `Appliance #${sched.appliance_id}`}</strong> · Action:{' '}
                        <strong className="font-mono">{sched.action}</strong> at{' '}
                        <strong className="font-mono">{sched.time_hhmm}</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleSchedule(sched.id)}
                      className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                        sched.enabled
                          ? 'bg-teal-700 text-white'
                          : 'bg-stone-200 dark:bg-slate-800 text-stone-700 dark:text-slate-300'
                      }`}
                    >
                      {sched.enabled ? 'Enabled' : 'Paused'}
                    </button>
                  </div>

                  <div className="text-stone-500 dark:text-slate-400 mt-2">
                    Repeat Days: <span className="font-mono">{sched.days.join(', ')}</span>
                  </div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-stone-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-stone-500 dark:text-slate-400">
                  <span>Next run: {computeNextExecution(sched.time_hhmm, sched.timezone)}</span>
                  <span>
                    Last: {sched.last_outcome || 'None'} (
                    {formatEpochTime(sched.last_executed, preferences.timezone)})
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Durable Algorithm Evaluation Queue & Run History (GET /api/devices/{id}/automation/runs) */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white flex items-center gap-2">
              <Cpu className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>Algorithm Decision Queue & Evaluation History</span>
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
              Note: <code className="font-mono">completed</code> means decision evaluation finished. Follow correlated command IDs for physical relay acknowledgement.
            </p>
          </div>
          <span className="text-xs font-mono text-stone-500">
            Showing latest {Math.min(10, runs.length)} of {runs.length} runs
          </span>
        </div>

        {runs.length === 0 ? (
          <div className="p-6 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 text-center text-xs text-stone-500 dark:text-slate-400">
            No algorithm evaluations have been queued yet. Enable Automatic mode and send a telemetry sample to trigger an evaluation.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-stone-200 dark:border-slate-800 text-stone-500 dark:text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Time</th>
                  <th className="py-2.5 px-3 font-medium">Run Status</th>
                  <th className="py-2.5 px-3 font-medium">Adapter & Rev</th>
                  <th className="py-2.5 px-3 font-medium">Proposed Actions & Reason</th>
                  <th className="py-2.5 pl-3 font-medium text-right">Correlated Command Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200/70 dark:divide-slate-800 font-mono">
                {runs.slice(0, 10).map((run) => {
                  const correlatedCmds = commands.filter((c) => run.command_ids.includes(c.id));
                  return (
                    <tr
                      key={run.id}
                      className="hover:bg-stone-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 pr-4 tabular-nums whitespace-nowrap text-stone-600 dark:text-slate-300">
                        {formatEpochTime(run.created, preferences.timezone)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`font-semibold uppercase ${
                            run.status === 'completed'
                              ? 'text-teal-700 dark:text-teal-400'
                              : run.status === 'skipped'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {run.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-stone-600 dark:text-slate-400">
                        {run.adapter} · r{run.revision}
                      </td>
                      <td className="py-2.5 px-3 font-sans text-stone-800 dark:text-slate-200">
                        <div>{run.detail}</div>
                        {run.output?.actions && run.output.actions.length > 0 && (
                          <div className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                            {run.output.actions
                              .map(
                                (a) =>
                                  `Appliance #${a.appliance_id} -> ${a.action} (${
                                    a.reason || 'no reason'
                                  })`
                              )
                              .join('; ')}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                        {correlatedCmds.length === 0 ? (
                          <span className="text-stone-400">No command queued (no-op)</span>
                        ) : (
                          correlatedCmds.map((c) => (
                            <div key={c.id} className="inline-block ml-2">
                              <span className="text-stone-500">#{c.id.slice(0, 6)}:</span>{' '}
                              <span
                                className={
                                  c.status === 'acknowledged'
                                    ? 'text-teal-700 dark:text-teal-400 font-semibold'
                                    : c.status === 'pending'
                                      ? 'text-amber-600 font-semibold'
                                      : 'text-red-600 font-semibold'
                                }
                              >
                                {c.status.toUpperCase()}
                              </span>
                            </div>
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

      {/* IEEE ICIT Research Paper Heuristic Greedy Load Scheduling Simulator */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-teal-700 dark:text-teal-400 font-medium mb-1">
              <BookOpen className="w-3.5 h-3.5" />
              <span>Attached Research Reference · Ogwumike, Short & Denai (IEEE ICIT)</span>
            </div>
            <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white">
              Heuristic Greedy Residential Load Scheduler (`O(NH)` vs Exact `O(H^N)`)
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
              Schedules 4 multi-phase deferrable appliances (Tables III–VI) under Time-of-Use spot pricing and peak demand constraints (&lt;5% optimality gap in 0.704 ms).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-2">
              <label htmlFor="scheduler-budget-select" className="text-stone-600 dark:text-slate-300 font-medium">
                Scheduler Budget (`Budget^K`):
              </label>
              <select
                id="scheduler-budget-select"
                value={schedulerBudgetCapInr === null ? 'none' : String(schedulerBudgetCapInr)}
                onChange={(e) =>
                  setSchedulerBudgetCapInr(
                    e.target.value === 'none' ? null : Number(e.target.value)
                  )
                }
                className="px-2.5 py-1.5 rounded bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-mono"
              >
                <option value="none">No Budget Cap (ToU Optimal)</option>
                <option value="32">{preferences.currencySymbol}32.00 (Eco-Cycle Curtailment)</option>
                <option value="22">{preferences.currencySymbol}22.00 (Strict · Defers Low Priority)</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="peak-limit-select" className="text-stone-600 dark:text-slate-300 font-medium">
                Peak Demand (`Peak^K`):
              </label>
              <select
                id="peak-limit-select"
                value={peakLimitW}
                onChange={(e) => setPeakLimitW(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-mono"
              >
                <option value={5500}>5500 W (Paper Default)</option>
                <option value={3500}>3500 W (Strict DR Limit)</option>
                <option value={2200}>2200 W (Tight Microgrid)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Summary Banner for Heuristic Scheduler Total Cost vs Budget */}
        <div className="mb-3.5 p-3 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <div>
            Total Scheduled Batch Cost:{' '}
            <strong className="text-teal-700 dark:text-teal-400">
              {preferences.currencySymbol}
              {heuristicSchedule.totalScheduledCostInr.toFixed(2)}
            </strong>{' '}
            <span className="text-stone-500">
              (vs {preferences.currencySymbol}
              {heuristicSchedule.totalUnoptimizedCostInr.toFixed(2)} unoptimized peak start)
            </span>
          </div>
          <div>
            {schedulerBudgetCapInr !== null ? (
              <span className="text-teal-700 dark:text-teal-400 font-semibold">
                Budget Cap {preferences.currencySymbol}
                {schedulerBudgetCapInr.toFixed(2)} Satisfied (
                {heuristicSchedule.results.filter((r) => r.optimizationAction !== 'normal').length}{' '}
                appliance(s) budget-optimized)
              </span>
            ) : (
              <span className="text-stone-500 font-sans">
                Select a Scheduler Budget Cap above to see multi-phase Eco-curtailment & priority deferral.
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
          {heuristicSchedule.results.map((res, idx) => {
            const spec = PAPER_APPLIANCE_SPECS[idx];
            return (
              <div
                key={res.id}
                className={`p-3.5 rounded-lg border flex flex-col justify-between ${
                  res.optimizationAction === 'deferred_by_budget'
                    ? 'bg-amber-50/60 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800'
                    : res.optimizationAction === 'eco_curtailed'
                      ? 'bg-teal-50/50 dark:bg-teal-950/30 border-teal-500/50'
                      : 'bg-[#F7F6F2] dark:bg-slate-950 border-stone-200/80 dark:border-slate-800'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-stone-500 dark:text-slate-400">
                    <span>
                      Priority #{spec.priority} · {spec.peakPowerW}W peak
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        res.optimizationAction === 'deferred_by_budget'
                          ? 'bg-amber-200 dark:bg-amber-900 text-amber-950 dark:text-amber-200'
                          : res.optimizationAction === 'eco_curtailed'
                            ? 'bg-teal-200 dark:bg-teal-900 text-teal-950 dark:text-teal-200'
                            : 'bg-stone-200 dark:bg-slate-800 text-stone-700 dark:text-slate-300'
                      }`}
                    >
                      {res.optimizationAction === 'deferred_by_budget'
                        ? 'DEFERRED'
                        : res.optimizationAction === 'eco_curtailed'
                          ? 'ECO-CYCLE'
                          : 'OPTIMAL'}
                    </span>
                  </div>
                  <h3 className="font-display text-sm font-semibold text-stone-900 dark:text-white mt-1">
                    {res.name}
                  </h3>
                  <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-1">
                    {res.optimizationNote}
                  </p>
                </div>

                <div className="mt-3 pt-2.5 border-t border-stone-200/70 dark:border-slate-800 font-mono">
                  <div className="flex items-center justify-between text-teal-700 dark:text-teal-400 font-semibold">
                    <span>Slot:</span>
                    <span>
                      {res.optimizationAction === 'deferred_by_budget'
                        ? 'Deferred to Next Cycle'
                        : `${String(res.optimalStartHour).padStart(2, '0')}:00 – ${String(
                            res.endHour
                          ).padStart(2, '0')}:00`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-stone-600 dark:text-slate-400 text-[11px] mt-1">
                    <span>Cost ({res.energyKwh} kWh):</span>
                    <span>
                      {preferences.currencySymbol}
                      {res.estimatedCostInr.toFixed(2)} (vs {preferences.currencySymbol}
                      {res.unoptimizedCostInr.toFixed(2)})
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Planned Future Extensions (Honest Implementation Status for Review II) */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-slate-400 mb-2">
          <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          <span className="font-semibold text-stone-800 dark:text-slate-200">
            Review II Roadmap — Planned Extensions (Not Active in Current Backend v2.0)
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="p-3.5 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/70 dark:border-slate-800">
            <div className="font-semibold text-stone-900 dark:text-white">
              1. PPO Reinforcement Learning Agent (Planned)
            </div>
            <p className="text-stone-600 dark:text-slate-400 mt-1">
              Will replace the threshold mock adapter via `AUTOMATION_ADAPTER=ppo_agent:decide` using identical `SensorSnapshot` v1.0 input and `AlgorithmOutput` action schemas.
            </p>
          </div>
          <div className="p-3.5 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/70 dark:border-slate-800">
            <div className="font-semibold text-stone-900 dark:text-white">
              2. LLM Preference-to-Rule Translator (Planned)
            </div>
            <p className="text-stone-600 dark:text-slate-400 mt-1">
              Proposed natural-language translator that outputs structured threshold/schedule JSON for user confirmation prior to calling `POST /api/devices/{'{id}'}/automation`.
            </p>
          </div>
          <div className="p-3.5 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/70 dark:border-slate-800">
            <div className="font-semibold text-stone-900 dark:text-white">
              3. Home Assistant Bridge (Planned)
            </div>
            <p className="text-stone-600 dark:text-slate-400 mt-1">
              Optional external ecosystem bridge. Current prototype deliberately uses direct HTTP polling and SQLite persistence without MQTT or Home Assistant dependencies.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
