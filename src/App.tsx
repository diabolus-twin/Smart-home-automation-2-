/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  LayoutDashboard,
  ToggleLeft,
  Cpu,
  Zap,
  Activity,
  Settings,
  RefreshCw,
  LogOut,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  Appliance,
  AutomationConfigPayload,
  AutomationConfigResponse,
  AutomationRun,
  Command,
  Device,
  EnergySummary,
  EventRow,
  SensorSnapshot,
  SimulatorState,
  UserPreferences,
} from './types/smartHome';
import { api, ApiError } from './services/api';
import { LoginScreen } from './components/LoginScreen';
import { OverviewScreen } from './components/OverviewScreen';
import { DevicesScreen } from './components/DevicesScreen';
import { AutomationScreen } from './components/AutomationScreen';
import { EnergyScreen } from './components/EnergyScreen';
import { ActivityScreen } from './components/ActivityScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { formatRoomName } from './utils/formatters';

type ActiveTab = 'overview' | 'devices' | 'automation' | 'energy' | 'activity' | 'settings';

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(Boolean(api.token));
  const [username, setUsername] = useState<string>(
    sessionStorage.getItem('aurahome_username') || 'demo'
  );
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);
  const [backendUrl, setBackendUrl] = useState<string>(
    localStorage.getItem('aurahome_backend_url') || import.meta.env.VITE_BACKEND_URL || ''
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [preferences, setPreferences] = useState<UserPreferences>(() => {
    const saved = localStorage.getItem('aurahome_prefs');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        // ignore invalid JSON
      }
    }
    return {
      tempUnit: 'C',
      timezone: 'Asia/Kolkata',
      tariffInr: 8.0,
      currencySymbol: '₹',
      theme: 'light',
      staleThresholdSeconds: 30,
    };
  });

  // Synchronised Backend State
  const [devices, setDevices] = useState<Device[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [appliances, setAppliances] = useState<Appliance[]>([]);
  const [snapshot, setSnapshot] = useState<SensorSnapshot | null>(null);
  const [automation, setAutomation] = useState<AutomationConfigResponse | null>(null);
  const [automationRuns, setAutomationRuns] = useState<AutomationRun[]>([]);
  const [commands, setCommands] = useState<Command[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [energySummary, setEnergySummary] = useState<EnergySummary | null>(null);
  const [simulator, setSimulator] = useState<SimulatorState | null>(null);
  const [backendReachable, setBackendReachable] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  // Per-appliance local pending/error state for immediate feedback & idempotency retry
  const [pendingRequests, setPendingRequests] = useState<
    Record<number, { targetState: boolean; requestKey: string; error?: string }>
  >({});

  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Sync Dark/Light theme on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (preferences.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('aurahome_prefs', JSON.stringify(preferences));
  }, [preferences]);

  const updatePreferences = (patch: Partial<UserPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
  };

  const handleChangeBackendUrl = (url: string) => {
    setBackendUrl(url);
    localStorage.setItem('aurahome_backend_url', url);
    api.setBaseURL(url);
  };

  // Setup 401 session-expiry interceptor
  useEffect(() => {
    api.onUnauthorized = () => {
      if (!mountedRef.current) return;
      setIsAuthenticated(false);
      setSessionExpiredNotice(
        'Your 12-hour session token has expired or was revoked. Please sign in again.'
      );
    };
  }, []);

  // Auto-authenticate with demo session on first load if using integrated server and no token yet
  useEffect(() => {
    let cancelled = false;
    async function autoInitDemoSession() {
      if (!api.token && !backendUrl) {
        try {
          await api.login('demo', 'smart-home-demo-2026');
          if (!cancelled && mountedRef.current) {
            sessionStorage.setItem('aurahome_username', 'demo');
            setUsername('demo');
            setIsAuthenticated(true);
          }
        } catch {
          // Fallback to manual login screen if credentials changed
        }
      }
    }
    autoInitDemoSession();
    return () => {
      cancelled = true;
    };
  }, [backendUrl]);

  // Central Poll / Fetch Household Data
  const refreshHouseholdState = useCallback(async () => {
    if (!api.token) return;
    setRefreshing(true);
    try {
      const [devs, allApps, cmds, evs] = await Promise.all([
        api.devices(),
        api.appliances(),
        api.commands(60),
        api.events(undefined, 80),
      ]);

      if (!mountedRef.current) return;
      setBackendReachable(true);
      setDevices(devs);

      const activeDevId =
        selectedDeviceId && devs.some((d) => d.id === selectedDeviceId)
          ? selectedDeviceId
          : devs[0]?.id || null;

      if (activeDevId !== selectedDeviceId) {
        setSelectedDeviceId(activeDevId);
      }

      const devApps = activeDevId
        ? allApps.filter((a) => a.device_id === activeDevId)
        : allApps;
      setAppliances(devApps);
      setCommands(cmds);
      setEvents(evs);

      // Clear local pending marker once backend command finishes or acknowledges
      setPendingRequests((prev) => {
        const next = { ...prev };
        for (const app of devApps) {
          const entry = next[app.id];
          if (entry && !entry.error && !app.pending_command) {
            if (app.reported === entry.targetState) {
              delete next[app.id];
            }
          }
        }
        return next;
      });

      if (activeDevId) {
        const sevenDaysAgoIso = new Date(Date.now() - (6 * 24 - 5.5) * 3600 * 1000)
          .toISOString()
          .slice(0, 10);
        const tomorrowIso = new Date(Date.now() + (24 + 5.5) * 3600 * 1000)
          .toISOString()
          .slice(0, 10);

        const [snapRes, autoRes, runsRes, energyRes, simRes] = await Promise.allSettled([
          api.snapshot(activeDevId),
          api.automation(activeDevId),
          api.automationRuns(activeDevId, 30),
          api.energy(
            activeDevId,
            sevenDaysAgoIso,
            tomorrowIso,
            'daily',
            preferences.tariffInr,
            preferences.timezone
          ),
          api.simulatorState(),
        ]);

        if (!mountedRef.current) return;
        if (snapRes.status === 'fulfilled') setSnapshot(snapRes.value);
        if (autoRes.status === 'fulfilled') setAutomation(autoRes.value);
        if (runsRes.status === 'fulfilled') setAutomationRuns(runsRes.value);
        if (energyRes.status === 'fulfilled') setEnergySummary(energyRes.value);
        if (simRes.status === 'fulfilled') setSimulator(simRes.value);
      }
    } catch (err: any) {
      if (!mountedRef.current) return;
      if (err instanceof ApiError && err.status === 0) {
        setBackendReachable(false);
      }
    } finally {
      if (mountedRef.current) {
        setRefreshing(false);
      }
    }
  }, [selectedDeviceId, preferences.tariffInr, preferences.timezone]);

  // Bounded polling: poll every 1.4s when any command is pending, otherwise every 3.5s
  const hasPendingCommand =
    appliances.some((a) => a.pending_command !== null) ||
    Object.values(pendingRequests).some((p) => !p.error);

  useEffect(() => {
    if (!isAuthenticated) return;
    refreshHouseholdState();
    const intervalMs = hasPendingCommand ? 1400 : 3500;
    const timer = setInterval(() => {
      refreshHouseholdState();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [isAuthenticated, hasPendingCommand, refreshHouseholdState]);

  // Appliance Control Handler with Idempotency-Key & Manual Override awareness
  const handleToggleAppliance = async (
    appliance: Appliance,
    desiredState: boolean,
    retryKey?: string
  ) => {
    const requestKey = retryKey || crypto.randomUUID();
    setPendingRequests((prev) => ({
      ...prev,
      [appliance.id]: { targetState: desiredState, requestKey },
    }));

    try {
      await api.switchAppliance(appliance.id, desiredState, requestKey);
      await refreshHouseholdState();
    } catch (err: any) {
      const msg =
        err instanceof ApiError
          ? err.detail
          : err?.message || 'Failed to submit appliance command.';
      setPendingRequests((prev) => ({
        ...prev,
        [appliance.id]: { targetState: desiredState, requestKey, error: msg },
      }));
    }
  };

  // Batch "Turn All Channels OFF" with Per-Device Outcome Reporting
  const handleAllOff = async () => {
    const outcomes: Array<{
      applianceId: number;
      name: string;
      outcome: 'queued' | 'already_off' | 'error';
      detail: string;
    }> = [];

    for (const app of appliances) {
      if (app.reported === false && !app.pending_command) {
        outcomes.push({
          applianceId: app.id,
          name: app.name,
          outcome: 'already_off',
          detail: 'Already confirmed OFF',
        });
        continue;
      }
      try {
        const cmd = await api.switchAppliance(app.id, false);
        outcomes.push({
          applianceId: app.id,
          name: app.name,
          outcome: 'queued',
          detail: `Queued OFF (Command ${cmd.id.slice(0, 8)} · 202 Pending)`,
        });
      } catch (err: any) {
        outcomes.push({
          applianceId: app.id,
          name: app.name,
          outcome: 'error',
          detail: err?.detail || err?.message || 'Command rejected',
        });
      }
    }

    await refreshHouseholdState();
    return outcomes;
  };

  // Mode Toggle Handler preserving existing allowlist & limits
  const handleToggleAutomationMode = async (newMode: 'manual' | 'automatic') => {
    if (!selectedDeviceId) return;
    const allowlist =
      automation?.allowed_appliance_ids && automation.allowed_appliance_ids.length > 0
        ? automation.allowed_appliance_ids
        : appliances.map((a) => a.id);

    await api.setAutomation(selectedDeviceId, {
      mode: newMode,
      allowed_appliance_ids: allowlist,
      max_age_seconds: automation?.max_age_seconds ?? 30,
      min_switch_seconds: automation?.min_switch_seconds ?? 2,
      allow_unreliable_clock: automation?.allow_unreliable_clock ?? false,
      adapter: automation?.adapter || 'mock',
      rules: automation?.rules || undefined,
    });
    await refreshHouseholdState();
  };

  const handleSaveAutomation = async (payload: AutomationConfigPayload) => {
    if (!selectedDeviceId) return;
    await api.setAutomation(selectedDeviceId, payload);
    await refreshHouseholdState();
  };

  const handleUpdateSimulator = async (patch: Partial<SimulatorState>) => {
    try {
      await api.configureSimulator(patch);
      await refreshHouseholdState();
    } catch {
      // ignore if connected to external backend without simulator endpoint
    }
  };

  const handleCalibrateTemperature = async (payload?: {
    target_temperature_c?: number;
    start_temperature_c?: number;
  }) => {
    const res = await api.calibrateTemperature(payload);
    await refreshHouseholdState();
    return res;
  };

  const handleLogout = async () => {
    await api.logout();
    sessionStorage.removeItem('aurahome_username');
    setIsAuthenticated(false);
    setSessionExpiredNotice(null);
  };

  if (!isAuthenticated) {
    return (
      <LoginScreen
        onLoginSuccess={(user) => {
          sessionStorage.setItem('aurahome_username', user);
          setUsername(user);
          setSessionExpiredNotice(null);
          setIsAuthenticated(true);
        }}
        sessionExpiredNotice={sessionExpiredNotice}
        backendUrl={backendUrl}
        onChangeBackendUrl={handleChangeBackendUrl}
      />
    );
  }

  const activeDevice =
    devices.find((d) => d.id === selectedDeviceId) || devices[0] || null;

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ComponentType<any> }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'devices', label: 'Devices', icon: ToggleLeft },
    { id: 'automation', label: 'Automation', icon: Cpu },
    { id: 'energy', label: 'Energy', icon: Zap },
    { id: 'activity', label: 'Activity', icon: Activity },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#F7F6F2] dark:bg-slate-950 text-stone-900 dark:text-slate-100 flex flex-col">
      {/* Main Dashboard Layout: Desktop Sidebar + Top Bar + Viewport */}
      <div className="flex-1 flex">
        {/* Desktop Sidebar Navigation */}
        <aside className="hidden md:flex md:w-64 shrink-0 flex-col justify-between bg-white dark:bg-slate-900 border-r border-stone-200/90 dark:border-slate-800 p-5">
          <div className="space-y-6">
            {/* Brand Title */}
            <div className="pb-4 border-b border-stone-200/80 dark:border-slate-800">
              <div className="font-display text-lg font-bold tracking-tight text-stone-900 dark:text-white">
                AuraHome
              </div>
              <div className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                Smart Home Control · v2.0
              </div>
            </div>

            {/* Controller / Room Selector (if multiple devices provisioned) */}
            {devices.length > 0 && (
              <div>
                <label
                  htmlFor="sidebar-device-select"
                  className="block text-[11px] font-medium text-stone-500 dark:text-slate-400 mb-1.5"
                >
                  Active Controller / Room
                </label>
                <select
                  id="sidebar-device-select"
                  value={activeDevice?.id || ''}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-medium rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 text-stone-900 dark:text-white"
                >
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {formatRoomName(d.room_id)} · {d.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Primary Navigation Links */}
            <nav aria-label="Main Navigation" className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full px-3.5 py-2.5 rounded-lg text-xs font-semibold flex items-center gap-3 transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-teal-700 text-white'
                        : 'text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 hover:text-stone-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Sidebar Footer: Connection & User Logout */}
          <div className="pt-4 border-t border-stone-200/80 dark:border-slate-800 space-y-3 text-xs">
            <div className="flex items-center justify-between text-stone-600 dark:text-slate-400">
              <span className="flex items-center gap-1.5">
                {activeDevice?.online && backendReachable ? (
                  <Wifi className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                )}
                <span>{activeDevice?.online ? 'ESP32 Online' : 'ESP32 Offline'}</span>
              </span>
              <span className="font-mono">{activeDevice?.data_source || 'sim'}</span>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-stone-200/60 dark:border-slate-800/80">
              <span className="text-stone-600 dark:text-slate-300 font-medium truncate">
                User: {username}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="text-stone-500 hover:text-red-600 dark:hover:text-red-400 flex items-center gap-1 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </aside>

        {/* Main Content Column */}
        <div className="flex-1 flex flex-col min-w-0 pb-16 md:pb-0">
          {/* Top Bar Contract: Breadcrumb on Left, Sync Action on Right */}
          <header className="bg-white dark:bg-slate-900 border-b border-stone-200/90 dark:border-slate-800 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-8">
            <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-slate-400 truncate">
              <span className="font-semibold text-stone-900 dark:text-white">
                {formatRoomName(activeDevice?.room_id)}
              </span>
              <span aria-hidden="true">/</span>
              <span className="capitalize text-stone-700 dark:text-slate-300">{activeTab}</span>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={refreshHouseholdState}
                className="px-3 py-1.5 rounded-lg bg-[#F7F6F2] dark:bg-slate-800 hover:bg-stone-200/70 dark:hover:bg-slate-700 border border-stone-200 dark:border-slate-700 text-xs font-medium text-stone-800 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-teal-600' : ''}`} />
                <span>Sync Now</span>
              </button>
            </div>
          </header>

          {/* Active Screen Viewport */}
          <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 md:p-8">
            {activeTab === 'overview' && (
              <OverviewScreen
                device={activeDevice}
                appliances={appliances}
                snapshot={snapshot}
                automation={automation}
                latestRun={automationRuns[0] || null}
                recentEvents={events}
                recentCommands={commands}
                energySummary={energySummary}
                simulator={simulator}
                preferences={preferences}
                backendReachable={backendReachable}
                pendingRequests={pendingRequests}
                onToggleAppliance={handleToggleAppliance}
                onToggleAutomationMode={handleToggleAutomationMode}
                onUpdateSimulator={handleUpdateSimulator}
                onCalibrateTemperature={handleCalibrateTemperature}
                onNavigate={(t) => setActiveTab(t as ActiveTab)}
              />
            )}

            {activeTab === 'devices' && (
              <DevicesScreen
                device={activeDevice}
                appliances={appliances}
                snapshot={snapshot}
                simulator={simulator}
                automation={automation}
                commands={commands}
                preferences={preferences}
                pendingRequests={pendingRequests}
                onToggleAppliance={handleToggleAppliance}
                onUpdateSimulator={handleUpdateSimulator}
                onAllOff={handleAllOff}
              />
            )}

            {activeTab === 'automation' && (
              <AutomationScreen
                device={activeDevice}
                appliances={appliances}
                snapshot={snapshot}
                simulator={simulator}
                automation={automation}
                runs={automationRuns}
                commands={commands}
                preferences={preferences}
                onSaveAutomation={handleSaveAutomation}
                onUpdateSimulator={handleUpdateSimulator}
              />
            )}

            {activeTab === 'energy' && (
              <EnergyScreen
                device={activeDevice}
                snapshot={snapshot}
                automation={automation}
                preferences={preferences}
                onUpdateTariff={(t) => updatePreferences({ tariffInr: t })}
                onSaveAutomation={handleSaveAutomation}
              />
            )}

            {activeTab === 'activity' && (
              <ActivityScreen
                device={activeDevice}
                appliances={appliances}
                events={events}
                commands={commands}
                preferences={preferences}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsScreen
                username={username}
                device={activeDevice}
                appliances={appliances}
                preferences={preferences}
                backendUrl={backendUrl}
                onUpdatePreferences={updatePreferences}
                onChangeBackendUrl={handleChangeBackendUrl}
                onRefreshAll={refreshHouseholdState}
                onLogout={handleLogout}
              />
            )}
          </main>
        </div>
      </div>

      {/* Compact Mobile Bottom Navigation (<= 15% mobile sticky cap) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 bg-white dark:bg-slate-900 border-t border-stone-200 dark:border-slate-800 px-2 py-1.5 flex items-center justify-around z-30"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex flex-col items-center gap-0.5 cursor-pointer whitespace-nowrap ${
                active
                  ? 'text-teal-700 dark:text-teal-400 font-semibold'
                  : 'text-stone-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
