// Student 1: adapt this small client to React, a website, or a mobile application.
// Keep the session in memory; never put the device token in frontend code.
export class SmartHomeAPI {
  constructor(baseURL = "http://127.0.0.1:8000") {
    this.baseURL = baseURL;
    this.token = null;
  }
  async request(path, options = {}) {
    const response = await fetch(this.baseURL + path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        ...options.headers,
      },
    });
    const data = await response.json();
    if (!response.ok) throw new Error(JSON.stringify(data.detail ?? data));
    return data;
  }
  async login(username, password) {
    const session = await this.request("/api/auth/login", {
      method: "POST", body: JSON.stringify({ username, password }),
    });
    this.token = session.access_token;
  }
  appliances() { return this.request("/api/appliances"); }
  devices() { return this.request("/api/devices"); }
  snapshot(deviceId) { return this.request(`/api/devices/${encodeURIComponent(deviceId)}/snapshot`); }
  automation(deviceId) { return this.request(`/api/devices/${encodeURIComponent(deviceId)}/automation`); }
  automationRuns(deviceId) { return this.request(`/api/devices/${encodeURIComponent(deviceId)}/automation/runs`); }
  setAutomation(deviceId, mode, allowedApplianceIds = []) {
    return this.request(`/api/devices/${encodeURIComponent(deviceId)}/automation`, {
      method: "POST", body: JSON.stringify({ mode, allowed_appliance_ids: allowedApplianceIds }),
    });
  }
  // Preserve requestKey if retrying a request after a network error.
  switchAppliance(id, state, requestKey = crypto.randomUUID()) {
    return this.request(`/api/appliances/${id}/commands`, {
      method: "POST", headers: { "Idempotency-Key": requestKey },
      body: JSON.stringify({ state }),
    });
  }
  commandStatus(id) { return this.request(`/api/commands/${id}`); }
  telemetry(deviceId) {
    return this.request(`/api/telemetry?device_id=${encodeURIComponent(deviceId)}`);
  }
  energy(deviceId, start, end, period = "daily", tariff = 0) {
    const params = new URLSearchParams({ device_id: deviceId, start, end, period, tariff, tz: "Asia/Kolkata" });
    return this.request(`/api/energy/summary?${params}`);
  }
  async logout() {
    try { await this.request("/api/auth/logout", { method: "POST" }); }
    finally { this.token = null; }
  }
}
