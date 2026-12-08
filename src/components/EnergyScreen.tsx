import React, { useState, useEffect, useCallback } from 'react';
import {
  Zap,
  Calendar,
  AlertCircle,
  Info,
  RefreshCw,
  BarChart3,
  ShieldCheck,
} from 'lucide-react';
import {
  AutomationConfigPayload,
  AutomationConfigResponse,
  BudgetOptimizationStrategy,
  BudgetPeriod,
  Device,
  EnergyBucket,
  EnergySummary,
  SensorSnapshot,
  UserPreferences,
} from '../types/smartHome';
import { api } from '../services/api';
import { formatNumber } from '../utils/formatters';

interface EnergyScreenProps {
  device: Device | null;
  snapshot: SensorSnapshot | null;
  automation: AutomationConfigResponse | null;
  preferences: UserPreferences;
  onUpdateTariff: (newTariff: number) => void;
  onSaveAutomation: (payload: AutomationConfigPayload) => Promise<void>;
}

export const EnergyScreen: React.FC<EnergyScreenProps> = ({
  device,
  snapshot,
  automation,
  preferences,
  onUpdateTariff,
  onSaveAutomation,
}) => {
  const todayIso = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const tomorrowIso = new Date(Date.now() + (24 + 5.5) * 3600 * 1000).toISOString().slice(0, 10);
  const sevenDaysAgoIso = new Date(Date.now() - (6 * 24 - 5.5) * 3600 * 1000)
    .toISOString()
    .slice(0, 10);
  const fourteenDaysAgoIso = new Date(Date.now() - (13 * 24 - 5.5) * 3600 * 1000)
    .toISOString()
    .slice(0, 10);

  const [period, setPeriod] = useState<'daily' | 'monthly'>('daily');
  const [startDate, setStartDate] = useState<string>(sevenDaysAgoIso);
  const [endDate, setEndDate] = useState<string>(tomorrowIso);
  const [tariffInput, setTariffInput] = useState<string>(String(preferences.tariffInr));
  const [summary, setSummary] = useState<EnergySummary | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [hoveredBucket, setHoveredBucket] = useState<EnergyBucket | null>(null);

  // Budget Specifier state synced with backend automation rules
  const [budgetEnabled, setBudgetEnabled] = useState<boolean>(
    automation?.rules?.budget_enabled ?? true
  );
  const [budgetPeriod, setBudgetPeriod] = useState<BudgetPeriod>(
    automation?.rules?.budget_period || 'daily'
  );
  const [budgetLimitCost, setBudgetLimitCost] = useState<number>(
    automation?.rules?.budget_limit_cost ?? 9.0
  );
  const [strategy, setStrategy] = useState<BudgetOptimizationStrategy>(
    automation?.rules?.optimization_strategy || 'balanced'
  );
  const [savingBudget, setSavingBudget] = useState<boolean>(false);
  const [budgetNotice, setBudgetNotice] = useState<string | null>(null);

  useEffect(() => {
    if (automation?.rules) {
      setBudgetEnabled(automation.rules.budget_enabled ?? true);
      setBudgetPeriod(automation.rules.budget_period || 'daily');
      setBudgetLimitCost(automation.rules.budget_limit_cost ?? 9.0);
      setStrategy(automation.rules.optimization_strategy || 'balanced');
    }
  }, [automation]);

  const handleApplyBudgetFromEnergy = async () => {
    if (!automation || budgetLimitCost <= 0) return;
    setSavingBudget(true);
    setBudgetNotice(null);
    try {
      await onSaveAutomation({
        mode: 'automatic',
        allowed_appliance_ids:
          automation.allowed_appliance_ids.length > 0
            ? automation.allowed_appliance_ids
            : [1, 2, 3, 4, 5, 6],
        max_age_seconds: automation.max_age_seconds,
        min_switch_seconds: automation.min_switch_seconds,
        allow_unreliable_clock: automation.allow_unreliable_clock,
        adapter: automation.adapter || 'mock',
        rules: {
          ...automation.rules,
          budget_enabled: budgetEnabled,
          budget_period: budgetPeriod,
          budget_limit_cost: budgetLimitCost,
          tariff_per_kwh: preferences.tariffInr,
          optimization_strategy: strategy,
        },
      });
      setBudgetNotice(
        `Budget policy applied (${preferences.currencySymbol}${budgetLimitCost.toFixed(
          2
        )}/${budgetPeriod} · ${strategy.toUpperCase()}). Algorithm is actively optimizing loads in Automatic mode.`
      );
    } catch (err: any) {
      setBudgetNotice(err?.message || 'Unable to save budget policy.');
    } finally {
      setSavingBudget(false);
    }
  };

  const fetchEnergySummary = useCallback(async () => {
    if (!device) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.energy(
        device.id,
        startDate,
        endDate,
        period,
        preferences.tariffInr,
        preferences.timezone
      );
      setSummary(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to load energy summary for selected range.');
    } finally {
      setLoading(false);
    }
  }, [device, startDate, endDate, period, preferences.tariffInr, preferences.timezone]);

  useEffect(() => {
    fetchEnergySummary();
  }, [fetchEnergySummary]);

  const applyPresetRange = (days: number, targetPeriod: 'daily' | 'monthly') => {
    const start = new Date(Date.now() - ((days - 1) * 24 - 5.5) * 3600 * 1000)
      .toISOString()
      .slice(0, 10);
    setStartDate(start);
    setEndDate(tomorrowIso);
    setPeriod(targetPeriod);
  };

  // Preset for demonstrating missing / sparse period handling
  const applySparseHistoryRange = () => {
    const twentyDaysAgo = new Date(Date.now() - (20 * 24 - 5.5) * 3600 * 1000)
      .toISOString()
      .slice(0, 10);
    setStartDate(twentyDaysAgo);
    setEndDate(tomorrowIso);
    setPeriod('daily');
  };

  const buckets = summary?.buckets || [];
  const maxKwh = Math.max(0.01, ...buckets.map((b) => b.energy_kwh));
  const totalEstimatedCost = summary
    ? Number((summary.total_energy_kwh * preferences.tariffInr).toFixed(2))
    : 0;
  const coveredBucketsCount = buckets.filter((b) => b.has_data).length;

  return (
    <div className="space-y-6">
      {/* Top Header & Explicit Scope Banner */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-slate-400 mb-1">
              <span>Meter Sensor: PZEM-004T AC Monitor</span>
              <span aria-hidden="true">·</span>
              <span>Scope: Whole monitored circuit (shared controller meter)</span>
              <span aria-hidden="true">·</span>
              <span>Timezone: {preferences.timezone}</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-stone-900 dark:text-white">
              Energy Consumption & Tariff Cost Analytics
            </h1>
          </div>

          {/* Flat Tariff Rate Editor */}
          <div className="flex items-center gap-2 text-xs bg-[#F7F6F2] dark:bg-slate-950 p-2 rounded-lg border border-stone-200 dark:border-slate-800">
            <label htmlFor="tariff-inline-input" className="text-stone-600 dark:text-slate-300 font-medium">
              Tariff ({preferences.currencySymbol}/kWh):
            </label>
            <input
              id="tariff-inline-input"
              type="number"
              min={0}
              max={1000}
              step="0.5"
              value={tariffInput}
              onChange={(e) => setTariffInput(e.target.value)}
              onBlur={() => {
                const val = Number(tariffInput);
                if (!Number.isNaN(val) && val >= 0) onUpdateTariff(val);
              }}
              className="w-20 px-2.5 py-1 rounded bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 font-mono text-stone-900 dark:text-white"
            />
            <button
              type="button"
              onClick={() => {
                const val = Number(tariffInput);
                if (!Number.isNaN(val) && val >= 0) onUpdateTariff(val);
              }}
              className="px-2.5 py-1 rounded bg-teal-700 hover:bg-teal-800 text-white font-medium cursor-pointer"
            >
              Apply
            </button>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-stone-200/70 dark:border-slate-800 text-xs text-stone-600 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Measurement Scope:</strong> Whole controller circuit (`meter_scope: "whole controller meter, not per appliance"`). Per-appliance energy is not claimed because all four relay channels share one PZEM-004T meter.
          </span>
          <span className="font-mono">
            Sources: {summary?.data_sources?.join(', ') || device?.data_source || 'simulation'}
          </span>
        </div>
      </section>

      {/* Live Electrical Telemetry KPIs (V, A, W, Cumulative kWh) */}
      <section aria-label="Live Electrical Readings" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400 mb-1.5">
            <span>Instantaneous Power (Whole Circuit)</span>
            <Zap className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="font-mono text-2xl font-bold text-stone-900 dark:text-white tabular-nums">
            {formatNumber(snapshot?.energy?.power_w, 1, 'W')}
          </div>
          <div className="text-xs text-stone-500 dark:text-slate-400 mt-1">
            Live PZEM-004T active load
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-stone-500 dark:text-slate-400 mb-1.5">
            RMS Voltage & Current
          </div>
          <div className="font-mono text-2xl font-bold text-stone-900 dark:text-white tabular-nums">
            {formatNumber(snapshot?.energy?.voltage_v, 1, 'V')}{' '}
            <span className="text-stone-400 font-normal text-base">/</span>{' '}
            {formatNumber(snapshot?.energy?.current_a, 3, 'A')}
          </div>
          <div className="text-xs text-stone-500 dark:text-slate-400 mt-1">
            Single-phase AC supply
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-stone-500 dark:text-slate-400 mb-1.5">
            Cumulative Meter Counter
          </div>
          <div className="font-mono text-2xl font-bold text-stone-900 dark:text-white tabular-nums">
            {formatNumber(snapshot?.energy?.energy_kwh, 4, 'kWh')}
          </div>
          <div className="text-xs text-stone-500 dark:text-slate-400 mt-1">
            Monotonic counter (`delta = E_t2 - E_t1`)
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-stone-500 dark:text-slate-400 mb-1.5">
            Selected Range Total & Cost
          </div>
          <div className="font-mono text-2xl font-bold text-teal-700 dark:text-teal-400 tabular-nums">
            {preferences.currencySymbol}
            {totalEstimatedCost.toFixed(2)}{' '}
            <span className="text-sm font-normal text-stone-600 dark:text-slate-300">
              ({summary ? summary.total_energy_kwh.toFixed(3) : '0.000'} kWh)
            </span>
          </div>
          <div className="text-xs text-stone-500 dark:text-slate-400 mt-1">
            At {preferences.currencySymbol}
            {preferences.tariffInr}/kWh flat tariff
          </div>
        </div>
      </section>

      {/* Budget Specifier & Active Algorithm Optimization Control Card */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-stone-200/80 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2 text-xs text-teal-700 dark:text-teal-400 font-semibold mb-1">
              <ShieldCheck className="w-4 h-4" />
              <span>BUDGET SPECIFIER & CLOSED-LOOP COST OPTIMIZER</span>
            </div>
            <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white">
              Target Spend Budget & Algorithm Load-Shedding Policy
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
              Specify a daily or monthly budget cap. When projected spend approaches your cap, the backend algorithm automatically defers heavy loads (`CH6 Washing Machine 500W`, `CH5 Air Conditioner 1100W`), sheds `CH4 Auxiliary Load` & `CH3 Porch Light`, and shifts thermal thresholds.
            </p>
          </div>

          {automation?.budget_telemetry && (
            <div className="flex items-center gap-3 text-xs font-mono bg-[#F7F6F2] dark:bg-slate-950 px-3.5 py-2 rounded-lg border border-stone-200 dark:border-slate-800">
              <div>
                <div className="text-[11px] text-stone-500">Current / Projected</div>
                <div className="font-bold text-stone-900 dark:text-white">
                  {preferences.currencySymbol}
                  {automation.budget_telemetry.spent_cost.toFixed(2)} / {preferences.currencySymbol}
                  {automation.budget_telemetry.projected_cost.toFixed(2)}
                </div>
              </div>
              <span className="text-stone-300 dark:text-slate-700">|</span>
              <div>
                <div className="text-[11px] text-stone-500">Target Cap</div>
                <div className="font-bold text-teal-700 dark:text-teal-400">
                  {preferences.currencySymbol}
                  {automation.budget_telemetry.budget_limit_cost.toFixed(2)} (
                  {automation.budget_telemetry.budget_limit_kwh.toFixed(2)} kWh)
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end text-xs">
          <div>
            <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
              Budget Window
            </label>
            <select
              value={budgetPeriod}
              onChange={(e) => {
                const p = e.target.value as BudgetPeriod;
                setBudgetPeriod(p);
                if (p === 'daily' && budgetLimitCost > 60) setBudgetLimitCost(9.0);
                if (p === 'monthly' && budgetLimitCost < 40) setBudgetLimitCost(250.0);
              }}
              className="w-full px-3 py-2 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-medium"
            >
              <option value="daily">Daily Cap ({preferences.currencySymbol}/day)</option>
              <option value="monthly">Monthly Cap ({preferences.currencySymbol}/month)</option>
            </select>
          </div>

          <div>
            <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
              Budget Limit ({preferences.currencySymbol})
            </label>
            <input
              type="number"
              min={0.5}
              max={10000}
              step={0.5}
              value={budgetLimitCost}
              onChange={(e) => setBudgetLimitCost(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-mono font-semibold"
            />
          </div>

          <div>
            <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
              Optimization Aggressiveness
            </label>
            <select
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as BudgetOptimizationStrategy)}
              className="w-full px-3 py-2 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-medium"
            >
              <option value="eco_strict">Eco Strict (Sheds at 68% / 88%)</option>
              <option value="balanced">Balanced (Sheds at 80% / 98%)</option>
              <option value="comfort_first">Comfort Priority (Sheds at 92%+)</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 cursor-pointer px-2.5 py-2 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200 dark:border-slate-800">
              <input
                type="checkbox"
                checked={budgetEnabled}
                onChange={(e) => setBudgetEnabled(e.target.checked)}
                className="w-4 h-4 accent-teal-700 rounded"
              />
              <span className="font-medium">Active</span>
            </label>
            <button
              type="button"
              disabled={savingBudget}
              onClick={handleApplyBudgetFromEnergy}
              className="flex-1 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer whitespace-nowrap"
            >
              {savingBudget ? 'Applying...' : 'Apply to Algorithm'}
            </button>
          </div>
        </div>

        {budgetNotice && (
          <div className="mt-3 p-2.5 rounded-lg bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-xs text-teal-900 dark:text-teal-200">
            {budgetNotice}
          </div>
        )}
      </section>

      {/* Date Range Controls & Consumption Chart */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-stone-200/80 dark:border-slate-800">
          <div>
            <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>
                {period === 'daily' ? 'Daily' : 'Monthly'} Whole-Circuit Consumption & Cost History
              </span>
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
              Proportional midnight/month boundary allocation (`GET /api/energy/summary`)
            </p>
          </div>

          {/* Period & Date Range Filter Bar */}
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <div className="flex items-center p-1 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => applyPresetRange(7, 'daily')}
                className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                  period === 'daily' && startDate === sevenDaysAgoIso
                    ? 'bg-white dark:bg-slate-800 text-stone-900 dark:text-white shadow-xs'
                    : 'text-stone-600 dark:text-slate-400'
                }`}
              >
                Last 7 Days
              </button>
              <button
                type="button"
                onClick={() => applyPresetRange(14, 'daily')}
                className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                  period === 'daily' && startDate === fourteenDaysAgoIso
                    ? 'bg-white dark:bg-slate-800 text-stone-900 dark:text-white shadow-xs'
                    : 'text-stone-600 dark:text-slate-400'
                }`}
              >
                Last 14 Days
              </button>
              <button
                type="button"
                onClick={applySparseHistoryRange}
                className="px-2.5 py-1 rounded font-medium text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                title="Includes unrecorded dates prior to 14-day seed to demonstrate missing coverage handling"
              >
                20 Days (With Missing Coverage)
              </button>
              <button
                type="button"
                onClick={() => applyPresetRange(60, 'monthly')}
                className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                  period === 'monthly'
                    ? 'bg-white dark:bg-slate-800 text-stone-900 dark:text-white shadow-xs'
                    : 'text-stone-600 dark:text-slate-400'
                }`}
              >
                Monthly View
              </button>
            </div>

            <div className="flex items-center gap-1.5 font-mono">
              <input
                type="date"
                aria-label="Start date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2.5 py-1.5 rounded bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700"
              />
              <span>to</span>
              <input
                type="date"
                aria-label="End date (exclusive)"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2.5 py-1.5 rounded bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700"
              />
            </div>

            <button
              type="button"
              onClick={fetchEnergySummary}
              className="p-1.5 rounded bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 cursor-pointer"
              title="Refresh energy report"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-900 dark:text-red-200 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Chart Viewport with Explicit Axes, Units, Legend & Missing-Data Indication */}
        <div className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 dark:text-slate-400 mb-3">
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-teal-600 inline-block" />
                <span>Metered Consumption (kWh · Whole Circuit)</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-stone-300 dark:bg-slate-700 border border-dashed border-stone-400 inline-block" />
                <span>No Sensor Coverage (`has_data: false` · Unknown, not proven zero)</span>
              </span>
            </div>
            <div className="font-mono tabular-nums">
              Covered periods: {coveredBucketsCount} of {buckets.length}
            </div>
          </div>

          {/* Interactive SVG Bar Chart */}
          <div className="p-4 rounded-xl bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200/80 dark:border-slate-800">
            {buckets.length === 0 ? (
              <div className="py-12 text-center text-xs text-stone-500">
                No time buckets returned for the selected date range.
              </div>
            ) : (
              <div>
                <div className="grid grid-cols-12 gap-2 items-end h-52 pt-6 pb-2 px-2 border-b border-stone-300 dark:border-slate-800">
                  {buckets.map((b) => {
                    const heightPct = b.has_data
                      ? Math.max(8, Math.round((b.energy_kwh / maxKwh) * 100))
                      : 15;
                    const isHovered = hoveredBucket?.period === b.period;
                    return (
                      <div
                        key={b.period}
                        onMouseEnter={() => setHoveredBucket(b)}
                        onFocus={() => setHoveredBucket(b)}
                        tabIndex={0}
                        className="col-span-1 flex flex-col items-center justify-end h-full group cursor-pointer focus:outline-none"
                        style={{
                          gridColumn: `span ${Math.max(1, Math.floor(12 / Math.min(12, buckets.length)))}`,
                        }}
                      >
                        <div className="text-[10px] font-mono tabular-nums text-stone-600 dark:text-slate-300 mb-1">
                          {b.has_data ? `${b.energy_kwh.toFixed(2)}` : 'N/A'}
                        </div>
                        <div
                          style={{ height: `${heightPct}%` }}
                          className={`w-full max-w-10 rounded-t transition-opacity ${
                            b.has_data
                              ? isHovered
                                ? 'bg-teal-500'
                                : 'bg-teal-700 dark:bg-teal-600'
                              : 'bg-stone-200 dark:bg-slate-800 border border-dashed border-stone-400 dark:border-slate-600'
                          }`}
                        />
                        <div className="mt-2 text-[10px] font-mono text-stone-600 dark:text-slate-400 truncate max-w-full">
                          {b.period.slice(5) || b.period}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Hovered or Latest Bucket Inspector Bar */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-stone-700 dark:text-slate-300">
                  {hoveredBucket ? (
                    <>
                      <div>
                        Period: <strong>{hoveredBucket.period}</strong> · Scope: Whole Circuit
                      </div>
                      <div>
                        Energy:{' '}
                        <strong>
                          {hoveredBucket.has_data
                            ? `${hoveredBucket.energy_kwh.toFixed(4)} kWh`
                            : 'No coverage (unknown)'}
                        </strong>{' '}
                        · Est. Cost:{' '}
                        <strong>
                          {hoveredBucket.has_data
                            ? `${preferences.currencySymbol}${(
                                hoveredBucket.energy_kwh * preferences.tariffInr
                              ).toFixed(2)}`
                            : 'N/A'}
                        </strong>{' '}
                        · Coverage:{' '}
                        <strong>{(hoveredBucket.coverage_seconds / 3600).toFixed(1)}h</strong>
                      </div>
                    </>
                  ) : (
                    <span className="text-stone-500 font-sans">
                      Hover or focus any bar above to inspect period kWh, tariff cost in {preferences.currencySymbol}, and metered coverage hours.
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Method & Exclusions Audit Footer */}
        <div className="mt-4 pt-3 border-t border-stone-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-stone-500 dark:text-slate-400">
          <div>
            Method: {summary?.method || 'Cumulative meter deltas; uniform allocation between samples.'}
          </div>
          <div className="font-mono">
            Reset intervals excluded: {summary?.meter_reset_intervals_excluded ?? 0} · Source-switch intervals excluded:{' '}
            {summary?.source_change_intervals_excluded ?? 0}
          </div>
        </div>
      </section>

      {/* Honest Savings Baseline Empty State (Required by Prompt & Backend Contract) */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex items-start gap-3">
          <Info className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white">
              Energy & Cost Savings Comparison (`savings: null`)
            </h2>
            <p className="text-xs text-stone-600 dark:text-slate-300 leading-relaxed">
              Backend status: <code className="font-mono">{summary?.savings_note || 'No comparison baseline is configured; savings are not calculated.'}</code>
            </p>
            <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
              Why no savings value is shown: Calculating verified kWh or {preferences.currencySymbol} savings requires a defined pre-automation baseline period with overlapping metered coverage (`coverage_seconds &gt; 0`) from the same data source (`hardware` vs `simulation`). Per the project integrity guidelines, this interface does not display invented or unverified percentage savings.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
