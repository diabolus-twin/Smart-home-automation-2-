import React, { useState } from 'react';
import {
  User,
  LogOut,
  Server,
  Sliders,
  KeyRound,
  PlusCircle,
  CheckCircle2,
  AlertCircle,
  Sun,
  Moon,
  FileText,
} from 'lucide-react';
import {
  Appliance,
  DataSource,
  Device,
  UserPreferences,
} from '../types/smartHome';
import { api } from '../services/api';

interface SettingsScreenProps {
  username: string;
  device: Device | null;
  appliances: Appliance[];
  preferences: UserPreferences;
  backendUrl: string;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onChangeBackendUrl: (url: string) => void;
  onRefreshAll: () => Promise<void>;
  onLogout: () => Promise<void>;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  username,
  device,
  appliances,
  preferences,
  backendUrl,
  onUpdatePreferences,
  onChangeBackendUrl,
  onRefreshAll,
  onLogout,
}) => {
  const [roomInput, setRoomInput] = useState(device?.room_id || 'living-room');
  const [sourceInput, setSourceInput] = useState<'hardware' | 'simulation' | 'mock'>(
    (device?.data_source === 'unknown' ? 'simulation' : device?.data_source) || 'simulation'
  );
  const [applianceNames, setApplianceNames] = useState<Record<number, string>>(
    Object.fromEntries(appliances.map((a) => [a.id, a.name]))
  );
  const [urlInput, setUrlInput] = useState(backendUrl);
  const [rotatedTokenResult, setRotatedTokenResult] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Provision new controller state
  const [newDeviceName, setNewDeviceName] = useState('');
  const [newDeviceRoom, setNewDeviceRoom] = useState('bedroom-01');
  const [provisionedTokenResult, setProvisionedTokenResult] = useState<{
    id: string;
    token: string;
  } | null>(null);

  const handleSaveIntegration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!device) return;
    setStatusMessage(null);
    try {
      await api.configureIntegration(device.id, roomInput.trim(), sourceInput);
      await onRefreshAll();
      setStatusMessage({
        type: 'ok',
        text: `Controller integration updated (room: ${roomInput.trim()}, source: ${sourceInput}). Mode reset to manual per backend security policy.`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'err',
        text: err?.message || 'Failed to update controller integration.',
      });
    }
  };

  const handleRenameAppliance = async (id: number) => {
    const newName = applianceNames[id]?.trim();
    if (!newName) return;
    setStatusMessage(null);
    try {
      await api.renameAppliance(id, newName);
      await onRefreshAll();
      setStatusMessage({
        type: 'ok',
        text: `Appliance #${id} renamed to "${newName}".`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'err',
        text: err?.message || 'Failed to rename appliance.',
      });
    }
  };

  const handleRotateToken = async () => {
    if (!device) return;
    setStatusMessage(null);
    try {
      const res = await api.rotateToken(device.id);
      setRotatedTokenResult(res.device_token);
      setStatusMessage({
        type: 'ok',
        text: 'Controller X-Device-Token rotated. Copy the new token below for Student 3 ESP32 firmware; only its SHA-256 hash is stored in SQLite.',
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'err',
        text: err?.message || 'Token rotation failed.',
      });
    }
  };

  const handleProvisionController = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDeviceName.trim()) return;
    setStatusMessage(null);
    try {
      const res = await api.createDevice({
        name: newDeviceName.trim(),
        appliance_names: ['Room Light', 'Ceiling Fan', 'Wall Outlet', 'Aux Relay'],
        room_id: newDeviceRoom.trim() || 'unassigned',
        data_source: 'hardware',
      });
      setProvisionedTokenResult({ id: res.id, token: res.device_token });
      setNewDeviceName('');
      await onRefreshAll();
      setStatusMessage({
        type: 'ok',
        text: `Provisioned new controller "${res.id}". Save the one-time token shown below.`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'err',
        text: err?.message || 'Failed to provision controller.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {statusMessage && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            statusMessage.type === 'ok'
              ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800 text-teal-900 dark:text-teal-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMessage.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="underline font-medium cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 6 Cols: Profile, Display Preferences & Connection Info */}
        <div className="lg:col-span-6 space-y-6">
          {/* Account & Session Profile */}
          <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-teal-700 text-white flex items-center justify-center font-display font-bold">
                  {username.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white">
                    Signed in as {username}
                  </h2>
                  <p className="text-xs text-stone-500 dark:text-slate-400">
                    12-hour Bearer session (`POST /api/auth/login`)
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onLogout}
                className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>

            <div className="pt-3 border-t border-stone-200/70 dark:border-slate-800 text-xs text-stone-500 dark:text-slate-400">
              Signing out calls `POST /api/auth/logout`, immediately deleting the SHA-256 session token hash from the SQLite `sessions` table.
            </div>
          </section>

          {/* Units, Tariff, Timezone & Display Theme Preferences */}
          <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6 space-y-4">
            <div>
              <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white flex items-center gap-2">
                <Sliders className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>Display Units, Timezone, Tariff & Theme</span>
              </h2>
              <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                Synchronised across Overview, Automation, Energy, and Activity views
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1.5">
                  Displayed Temperature Unit
                </label>
                <div className="flex items-center p-1 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => onUpdatePreferences({ tempUnit: 'C' })}
                    className={`flex-1 py-1.5 rounded font-medium cursor-pointer ${
                      preferences.tempUnit === 'C'
                        ? 'bg-white dark:bg-slate-800 text-stone-900 dark:text-white shadow-xs'
                        : 'text-stone-600 dark:text-slate-400'
                    }`}
                  >
                    Celsius (°C)
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdatePreferences({ tempUnit: 'F' })}
                    className={`flex-1 py-1.5 rounded font-medium cursor-pointer ${
                      preferences.tempUnit === 'F'
                        ? 'bg-white dark:bg-slate-800 text-stone-900 dark:text-white shadow-xs'
                        : 'text-stone-600 dark:text-slate-400'
                    }`}
                  >
                    Fahrenheit (°F)
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1.5">
                  Interface Theme
                </label>
                <div className="flex items-center p-1 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => onUpdatePreferences({ theme: 'light' })}
                    className={`flex-1 py-1.5 rounded font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
                      preferences.theme === 'light'
                        ? 'bg-white text-stone-900 shadow-xs'
                        : 'text-stone-600 dark:text-slate-400'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    <span>Warm Light</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdatePreferences({ theme: 'dark' })}
                    className={`flex-1 py-1.5 rounded font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
                      preferences.theme === 'dark'
                        ? 'bg-slate-800 text-white shadow-xs'
                        : 'text-stone-600 dark:text-slate-400'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    <span>Dark Slate</span>
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="settings-timezone"
                  className="block font-medium text-stone-700 dark:text-slate-300 mb-1.5"
                >
                  IANA Timezone (`tz`)
                </label>
                <select
                  id="settings-timezone"
                  value={preferences.timezone}
                  onChange={(e) => onUpdatePreferences({ timezone: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-mono"
                >
                  <option value="Asia/Kolkata">Asia/Kolkata (IST · UTC+05:30)</option>
                  <option value="UTC">UTC (Coordinated Universal Time)</option>
                  <option value="Europe/London">Europe/London</option>
                  <option value="America/New_York">America/New_York</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="settings-tariff"
                  className="block font-medium text-stone-700 dark:text-slate-300 mb-1.5"
                >
                  Electricity Tariff ({preferences.currencySymbol}/kWh)
                </label>
                <input
                  id="settings-tariff"
                  type="number"
                  min={0}
                  max={1000}
                  step="0.5"
                  value={preferences.tariffInr}
                  onChange={(e) =>
                    onUpdatePreferences({ tariffInr: Math.max(0, Number(e.target.value)) })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-mono"
                />
              </div>
            </div>
          </section>

          {/* Backend API Connection Endpoint */}
          <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6 space-y-3">
            <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white flex items-center gap-2">
              <Server className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>Backend API Connection</span>
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400">
              Configured via <code className="font-mono">VITE_BACKEND_URL</code> or runtime override. Leave empty to use the integrated full-stack server on port 3000.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Integrated Server (/api) or http://127.0.0.1:8000"
                className="flex-1 px-3 py-2 text-xs font-mono rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700"
              />
              <button
                type="button"
                onClick={() => {
                  api.setBaseURL(urlInput);
                  onChangeBackendUrl(urlInput);
                  setStatusMessage({
                    type: 'ok',
                    text: `Backend API URL set to "${urlInput || 'Integrated Server (/api)'}".`,
                  });
                }}
                className="px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Save URL
              </button>
            </div>
          </section>
        </div>

        {/* Right 6 Cols: Controller Integration, Channel Names & Credential Rotation */}
        <div className="lg:col-span-6 space-y-6">
          {/* Controller Room & Data Source Registration (`POST /api/devices/{id}/integration`) */}
          <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
            <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white mb-1">
              Controller Room & Source Metadata
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400 mb-4">
              Calls `POST /api/devices/{'{id}'}/integration`. Changing room or source resets controller mode to `manual` and increments configuration revision.
            </p>

            <form onSubmit={handleSaveIntegration} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                  Room Identifier (`room_id`)
                </label>
                <input
                  type="text"
                  pattern="^[A-Za-z0-9_-]+$"
                  value={roomInput}
                  onChange={(e) => setRoomInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-mono"
                />
              </div>

              <div>
                <label className="block font-medium text-stone-700 dark:text-slate-300 mb-1">
                  Provenance (`data_source`)
                </label>
                <select
                  value={sourceInput}
                  onChange={(e) => setSourceInput(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-mono"
                >
                  <option value="simulation">simulation (Simulator / Demo)</option>
                  <option value="mock">mock (Test harness)</option>
                  <option value="hardware">hardware (Physical ESP32)</option>
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full py-2 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer"
                >
                  Update Metadata
                </button>
              </div>
            </form>
          </section>

          {/* Appliance Channel Labels */}
          <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
            <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white mb-1">
              4-Channel Relay Appliance Names
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400 mb-4">
              Customize user-friendly labels for the four logical relay channels (`1..4`)
            </p>

            <div className="space-y-2.5 text-xs">
              {appliances.map((app) => (
                <div key={app.id} className="flex items-center gap-2">
                  <span className="w-20 font-mono text-stone-500 shrink-0">
                    CH {app.channel} (#{app.id})
                  </span>
                  <input
                    type="text"
                    value={applianceNames[app.id] ?? app.name}
                    onChange={(e) =>
                      setApplianceNames({ ...applianceNames, [app.id]: e.target.value })
                    }
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => handleRenameAppliance(app.id)}
                    className="px-3 py-1.5 rounded-lg bg-stone-900 dark:bg-slate-800 hover:bg-stone-800 text-white font-medium cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* ESP32 Device Token Rotation & New Controller Provisioning */}
          <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  <span>ESP32 Hardware Token Management</span>
                </h2>
                <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                  Device credentials are isolated from user sessions (`X-Device-Token`). Only SHA-256 hashes are persisted.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRotateToken}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                Rotate Device Token
              </button>
            </div>

            {rotatedTokenResult && (
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-xs">
                <div className="font-semibold text-amber-900 dark:text-amber-200">
                  New One-Time ESP32 `X-Device-Token` (Copy for Student 3 Firmware):
                </div>
                <code className="block mt-1 p-2 rounded bg-white dark:bg-slate-900 font-mono text-stone-900 dark:text-white select-all break-all">
                  {rotatedTokenResult}
                </code>
              </div>
            )}

            <form
              onSubmit={handleProvisionController}
              className="pt-3 border-t border-stone-200/70 dark:border-slate-800 space-y-2.5 text-xs"
            >
              <div className="font-semibold text-stone-900 dark:text-white flex items-center gap-1.5">
                <PlusCircle className="w-3.5 h-3.5 text-teal-600" />
                <span>Provision Additional Room Controller (`POST /api/devices`)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newDeviceName}
                  onChange={(e) => setNewDeviceName(e.target.value)}
                  placeholder="Controller name (e.g. ESP32 Bedroom)"
                  className="px-3 py-1.5 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700"
                />
                <input
                  type="text"
                  value={newDeviceRoom}
                  onChange={(e) => setNewDeviceRoom(e.target.value)}
                  placeholder="room_id (e.g. bedroom-01)"
                  className="px-3 py-1.5 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 font-mono"
                />
                <button
                  type="submit"
                  className="py-1.5 px-3 rounded-lg bg-stone-900 dark:bg-slate-800 hover:bg-stone-800 text-white font-semibold cursor-pointer"
                >
                  Provision 4-Ch Controller
                </button>
              </div>
            </form>

            {provisionedTokenResult && (
              <div className="p-3 rounded-lg bg-teal-50 dark:bg-teal-950/50 border border-teal-300 dark:border-teal-800 text-xs font-mono">
                <div>Controller ID: {provisionedTokenResult.id}</div>
                <div className="mt-1 break-all">X-Device-Token: {provisionedTokenResult.token}</div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
