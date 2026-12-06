import React, { useState } from 'react';
import {
  Activity,
  Filter,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Terminal,
  DoorOpen,
  Cpu,
  ShieldAlert,
} from 'lucide-react';
import {
  Appliance,
  Command,
  Device,
  EventRow,
  UserPreferences,
} from '../types/smartHome';
import { formatEpochTime, formatRoomName } from '../utils/formatters';

interface ActivityScreenProps {
  device: Device | null;
  appliances: Appliance[];
  events: EventRow[];
  commands: Command[];
  preferences: UserPreferences;
}

type ActivityFilter = 'all' | 'commands' | 'automation' | 'sensors' | 'alerts';

export const ActivityScreen: React.FC<ActivityScreenProps> = ({
  device,
  appliances,
  events,
  commands,
  preferences,
}) => {
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [acknowledgedAlertIds, setAcknowledgedAlertIds] = useState<number[]>([]);

  // Combine backend events and command history into a rich, structured timeline
  const unifiedItems = [
    ...commands.map((cmd) => {
      const app = appliances.find((a) => a.id === cmd.appliance_id);
      const isAlert = cmd.status === 'failed' || cmd.status === 'expired';
      return {
        uid: `cmd-${cmd.id}`,
        numericId: Math.round(cmd.created * 1000),
        timestamp: cmd.created,
        category: (isAlert ? 'alerts' : 'commands') as ActivityFilter,
        isCommand: true,
        isAuto: cmd.origin === 'automatic',
        isAlert,
        target: app ? `${app.name} (CH ${app.channel})` : `Appliance #${cmd.appliance_id}`,
        room: formatRoomName(device?.room_id),
        triggerSource: cmd.origin === 'automatic' ? 'Algorithm Adapter' : 'Manual User Request',
        action: `Request ${cmd.state ? 'ON' : 'OFF'} (ID ${cmd.id.slice(0, 8)})`,
        result: cmd.status.toUpperCase(),
        reason:
          cmd.reason ||
          cmd.decision_reason ||
          (cmd.status === 'expired'
            ? 'Controller did not poll/acknowledge within 30s deadline'
            : null),
      };
    }),
    ...events
      .filter((e) => !e.kind.startsWith('command_')) // Avoid duplicating command rows already shown with full metadata
      .map((ev) => {
        const isAuto = ev.kind.startsWith('automation_') || ev.kind === 'manual_override';
        const isAlert =
          ev.kind === 'safety_trip' ||
          ev.kind === 'device_error' ||
          ev.kind === 'meter_reset' ||
          ev.kind === 'automation_failed' ||
          ev.kind === 'automation_timed_out';
        const isSensor = ev.kind === 'motion' || ev.kind === 'door_open';

        return {
          uid: `ev-${ev.id}`,
          numericId: ev.id,
          timestamp: ev.created,
          category: (isAlert
            ? 'alerts'
            : isAuto
              ? 'automation'
              : isSensor
                ? 'sensors'
                : 'all') as ActivityFilter,
          isCommand: false,
          isAuto,
          isAlert,
          target: device?.name || 'ESP32 Controller',
          room: formatRoomName(device?.room_id),
          triggerSource: isAuto
            ? 'Automation Worker'
            : isSensor
              ? 'Hardware Telemetry Edge'
              : 'Controller System',
          action: ev.kind.replace(/_/g, ' ').toUpperCase(),
          result: isAlert ? 'ATTENTION' : 'RECORDED',
          reason: ev.message,
        };
      }),
  ].sort((a, b) => b.timestamp - a.timestamp);

  const filteredItems = unifiedItems.filter((item) => {
    if (filter === 'commands' && !item.isCommand) return false;
    if (filter === 'automation' && !item.isAuto) return false;
    if (filter === 'sensors' && item.category !== 'sensors') return false;
    if (filter === 'alerts' && !item.isAlert) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay = `${item.target} ${item.triggerSource} ${item.action} ${item.result} ${
        item.reason || ''
      }`.toLowerCase();
      return hay.includes(q);
    }
    return true;
  });

  const activeAlerts = unifiedItems.filter(
    (item) => item.isAlert && !acknowledgedAlertIds.includes(item.numericId)
  );

  return (
    <div className="space-y-6">
      {/* Header & Filter Controls */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-slate-400 mb-1">
              <span>Endpoints: `GET /api/events` & `GET /api/commands`</span>
              <span aria-hidden="true">·</span>
              <span>Append-Only Audit Log</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-stone-900 dark:text-white">
              Activity History, Command Audit & Alerts
            </h1>
          </div>

          {/* Interactive Filter Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center p-1 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200 dark:border-slate-800 text-xs">
              {(
                [
                  { id: 'all', label: 'All Activity' },
                  { id: 'commands', label: 'Commands' },
                  { id: 'automation', label: 'Automation' },
                  { id: 'sensors', label: 'Door & Motion' },
                  { id: 'alerts', label: `Alerts & Faults (${activeAlerts.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    filter === tab.id
                      ? 'bg-white dark:bg-slate-800 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search device, source, reason..."
              className="px-3 py-1.5 text-xs rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 text-stone-900 dark:text-white"
            />
          </div>
        </div>

        {/* Backend Alert Model Note */}
        <div className="mt-4 pt-3 border-t border-stone-200/70 dark:border-slate-800 text-xs text-stone-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>
            Hardware events (`motion`, `door_open`, `safety_trip`, `device_error`, `meter_reset`) are append-only SQLite audit rows (`app/storage.py`).
          </span>
          {activeAlerts.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setAcknowledgedAlertIds(unifiedItems.filter((i) => i.isAlert).map((i) => i.numericId))
              }
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              Mark {activeAlerts.length} alert(s) reviewed in session
            </button>
          )}
        </div>
      </section>

      {/* Activity Table */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-5 md:p-6">
        {filteredItems.length === 0 ? (
          <div className="py-12 text-center text-xs text-stone-500 dark:text-slate-400">
            No events match the current filter criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-stone-200 dark:border-slate-800 text-stone-500 dark:text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Time ({preferences.timezone})</th>
                  <th className="py-2.5 px-3 font-medium">Device / Room</th>
                  <th className="py-2.5 px-3 font-medium">Trigger Source</th>
                  <th className="py-2.5 px-3 font-medium">Action or Event</th>
                  <th className="py-2.5 px-3 font-medium">Current Result</th>
                  <th className="py-2.5 pl-3 font-medium">Reason / Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200/70 dark:divide-slate-800">
                {filteredItems.map((item) => (
                  <tr
                    key={item.uid}
                    className={`hover:bg-stone-50/80 dark:hover:bg-slate-800/40 transition-colors ${
                      item.isAlert ? 'bg-red-50/30 dark:bg-red-950/15' : ''
                    }`}
                  >
                    <td className="py-3 pr-4 font-mono tabular-nums whitespace-nowrap text-stone-600 dark:text-slate-400">
                      {formatEpochTime(item.timestamp, preferences.timezone)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-semibold text-stone-900 dark:text-white">
                        {item.target}
                      </div>
                      <div className="text-[11px] text-stone-500 dark:text-slate-400">
                        {item.room}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-stone-700 dark:text-slate-300">
                      {item.triggerSource}
                    </td>
                    <td className="py-3 px-3 font-mono whitespace-nowrap text-stone-800 dark:text-slate-200">
                      {item.action}
                    </td>
                    <td className="py-3 px-3 font-mono whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          item.result === 'ACKNOWLEDGED' || item.result === 'RECORDED'
                            ? 'text-teal-700 dark:text-teal-400'
                            : item.result === 'PENDING'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {item.result}
                      </span>
                    </td>
                    <td className="py-3 pl-3 text-stone-600 dark:text-slate-300 max-w-md">
                      {item.reason || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
