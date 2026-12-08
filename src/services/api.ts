import {
  Appliance,
  AutomationConfigPayload,
  AutomationConfigResponse,
  AutomationRun,
  Command,
  Device,
  EnergySummary,
  EventRow,
  LoginResponse,
  SensorSnapshot,
  SimulatorState,
  TelemetryRow,
} from '../types/smartHome';
import { localBackend } from './localBackendFallback';

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

/**
 * Central SmartHomeAPI client adapted from examples/frontend.js & openapi.json.
 * - Keeps user session bearer token in application memory (and optional sessionStorage for reload persistence).
 * - Never embeds private device tokens or Gemini secrets in browser code.
 * - Supports configurable baseURL:
 *   "" (same-origin integrated backend + simulator) or "http://127.0.0.1:8000" (standalone Python FastAPI).
 * - Automatically falls back to the embedded in-browser Student 2 v2.0.0 backend & ESP32 simulator
 *   when deployed to static hosts (e.g. Vercel static build) where `/api/*` returns 404 NOT_FOUND.
 */
export class SmartHomeAPI {
  baseURL: string;
  token: string | null;
  useLocalFallback: boolean;
  onUnauthorized?: () => void;

  constructor(baseURL = '') {
    this.baseURL = baseURL.replace(/\/+$/, '');
    this.token = sessionStorage.getItem('aurahome_token');
    this.useLocalFallback = false;
  }

  setBaseURL(url: string) {
    this.baseURL = url.trim().replace(/\/+$/, '');
    this.useLocalFallback = false;
  }

  setToken(token: string | null) {
    this.token = token;
    if (token) {
      sessionStorage.setItem('aurahome_token', token);
    } else {
      sessionStorage.removeItem('aurahome_token');
    }
  }

  async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    if (this.useLocalFallback && !this.baseURL) {
      return localBackend.handleRequest<T>(path, options, this.token);
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      ...((options.headers as Record<string, string>) || {}),
    };

    let response: Response;
    try {
      response = await fetch(`${this.baseURL}${path}`, {
        ...options,
        headers,
      });
    } catch (networkErr: any) {
      if (!this.baseURL) {
        this.useLocalFallback = true;
        return localBackend.handleRequest<T>(path, options, this.token);
      }
      throw new ApiError(0, `Backend unreachable (${networkErr?.message || 'Network failure'})`);
    }

    let data: any = null;
    const contentType = response.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    if (isJson) {
      try {
        data = await response.json();
      } catch {
        data = null;
      }
    } else {
      const text = await response.text();
      data = { detail: text || response.statusText };
    }

    // Detect static-host 404 / NOT_FOUND (e.g. Vercel static deployment without running server.ts)
    if (
      !this.baseURL &&
      !response.ok &&
      (response.status === 404 ||
        response.status === 405 ||
        response.status === 502 ||
        response.status === 503 ||
        (!isJson && typeof data?.detail === 'string' && data.detail.includes('NOT_FOUND')))
    ) {
      this.useLocalFallback = true;
      return localBackend.handleRequest<T>(path, options, this.token);
    }

    if (!response.ok) {
      if (response.status === 401 && path !== '/api/auth/login') {
        this.setToken(null);
        if (this.onUnauthorized) {
          this.onUnauthorized();
        }
      }
      let message = 'Request failed';
      if (data?.detail) {
        if (typeof data.detail === 'string') {
          message = data.detail;
        } else if (Array.isArray(data.detail)) {
          message = data.detail.map((d: any) => d.msg || JSON.stringify(d)).join('; ');
        } else {
          message = JSON.stringify(data.detail);
        }
      }
      throw new ApiError(response.status, message);
    }

    return data as T;
  }

  health() {
    return this.request<{ status: string; transport: string; hardware: string }>('/health');
  }

  async login(username: string, password: string): Promise<LoginResponse> {
    const session = await this.request<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    this.setToken(session.access_token);
    return session;
  }

  async logout(): Promise<void> {
    try {
      if (this.token) {
        await this.request('/api/auth/logout', { method: 'POST' });
      }
    } finally {
      this.setToken(null);
    }
  }

  devices(): Promise<Device[]> {
    return this.request<Device[]>('/api/devices');
  }

  createDevice(payload: {
    name: string;
    appliance_names: string[];
    room_id: string;
    data_source: 'hardware' | 'simulation' | 'mock';
  }): Promise<{ id: string; device_token: string; note: string }> {
    return this.request('/api/devices', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  rotateToken(deviceId: string): Promise<{ id: string; device_token: string }> {
    return this.request(`/api/devices/${encodeURIComponent(deviceId)}/rotate-token`, {
      method: 'POST',
    });
  }

  configureIntegration(
    deviceId: string,
    roomId: string,
    dataSource: 'hardware' | 'simulation' | 'mock'
  ): Promise<{ device_id: string; room_id: string; data_source: string; mode: string }> {
    return this.request(`/api/devices/${encodeURIComponent(deviceId)}/integration`, {
      method: 'POST',
      body: JSON.stringify({ room_id: roomId, data_source: dataSource }),
    });
  }

  appliances(): Promise<Appliance[]> {
    return this.request<Appliance[]>('/api/appliances');
  }

  renameAppliance(applianceId: number, name: string): Promise<Appliance> {
    return this.request<Appliance>(`/api/appliances/${applianceId}/metadata`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  }

  snapshot(deviceId: string): Promise<SensorSnapshot> {
    return this.request<SensorSnapshot>(`/api/devices/${encodeURIComponent(deviceId)}/snapshot`);
  }

  getSnapshotById(snapshotId: string): Promise<SensorSnapshot> {
    return this.request<SensorSnapshot>(`/api/snapshots/${encodeURIComponent(snapshotId)}`);
  }

  automation(deviceId: string): Promise<AutomationConfigResponse> {
    return this.request<AutomationConfigResponse>(`/api/devices/${encodeURIComponent(deviceId)}/automation`);
  }

  setAutomation(deviceId: string, payload: AutomationConfigPayload): Promise<AutomationConfigResponse> {
    return this.request<AutomationConfigResponse>(`/api/devices/${encodeURIComponent(deviceId)}/automation`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  automationRuns(deviceId: string, limit = 50): Promise<AutomationRun[]> {
    return this.request<AutomationRun[]>(
      `/api/devices/${encodeURIComponent(deviceId)}/automation/runs?limit=${limit}`
    );
  }

  switchAppliance(
    applianceId: number,
    state: boolean,
    requestKey: string = crypto.randomUUID()
  ): Promise<Command> {
    return this.request<Command>(`/api/appliances/${applianceId}/commands`, {
      method: 'POST',
      headers: { 'Idempotency-Key': requestKey },
      body: JSON.stringify({ state }),
    });
  }

  commandStatus(commandId: string): Promise<Command> {
    return this.request<Command>(`/api/commands/${encodeURIComponent(commandId)}`);
  }

  commands(limit = 100): Promise<Command[]> {
    return this.request<Command[]>(`/api/commands?limit=${limit}`);
  }

  telemetry(deviceId: string, limit = 100): Promise<TelemetryRow[]> {
    return this.request<TelemetryRow[]>(
      `/api/telemetry?device_id=${encodeURIComponent(deviceId)}&limit=${limit}`
    );
  }

  events(deviceId?: string, limit = 100): Promise<EventRow[]> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (deviceId) params.set('device_id', deviceId);
    return this.request<EventRow[]>(`/api/events?${params.toString()}`);
  }

  energy(
    deviceId: string,
    start: string,
    end: string,
    period: 'daily' | 'monthly' = 'daily',
    tariff = 8,
    tz = 'Asia/Kolkata'
  ): Promise<EnergySummary> {
    const params = new URLSearchParams({
      device_id: deviceId,
      start,
      end,
      period,
      tariff: String(tariff),
      tz,
    });
    return this.request<EnergySummary>(`/api/energy/summary?${params.toString()}`);
  }

  // Simulator & Review II Demonstration Controls (supported by integrated backend)
  simulatorState(): Promise<SimulatorState> {
    return this.request<SimulatorState>('/api/simulator/state');
  }

  configureSimulator(payload: Partial<SimulatorState>): Promise<SimulatorState> {
    return this.request<SimulatorState>('/api/simulator/configure', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  calibrateTemperature(payload?: {
    target_temperature_c?: number;
    start_temperature_c?: number;
  }): Promise<SimulatorState & { message?: string }> {
    return this.request<SimulatorState & { message?: string }>(
      '/api/simulator/calibrate-temperature',
      {
        method: 'POST',
        body: JSON.stringify(payload || {}),
      }
    );
  }

  triggerScenario(
    scenario:
      | 'motion_lighting'
      | 'temperature_fan'
      | 'manual_command_ack'
      | 'offline_or_failed_command'
      | 'budget_optimization',
    submode?: 'interlock_failure' | 'offline'
  ): Promise<{ scenario: string; message: string; command?: Command }> {
    return this.request('/api/simulator/scenario', {
      method: 'POST',
      body: JSON.stringify({ scenario, submode }),
    });
  }
}

export const api = new SmartHomeAPI(import.meta.env.VITE_BACKEND_URL || '');
