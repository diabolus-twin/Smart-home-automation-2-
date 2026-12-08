// Exact TypeScript contracts derived from openapi.json, schemas/sensor-snapshot.schema.json,
// and schemas/algorithm-output.schema.json (Student 2 Backend v2.0.0)

export type DataSource = 'hardware' | 'simulation' | 'mock' | 'unknown';
export type ClockStatus = 'reliable' | 'unreliable';
export type CommandStatus = 'pending' | 'acknowledged' | 'failed' | 'expired';
export type CommandOrigin = 'manual' | 'automatic';
export type AutomationMode = 'manual' | 'automatic';
export type AutomationRunStatus = 'queued' | 'running' | 'completed' | 'skipped' | 'failed' | 'timed_out';

export interface LoginResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

export interface Device {
  id: string;
  name: string;
  last_seen: number | null;
  room_id: string;
  data_source: DataSource;
  online: boolean;
}

export interface Command {
  id: string;
  appliance_id: number;
  user_id: number;
  state: boolean;
  status: CommandStatus;
  created: number;
  expires: number;
  finished: number | null;
  reason: string | null;
  request_key: string | null;
  origin: CommandOrigin;
  snapshot_id: string | null;
  decision_reason: string | null;
  channel?: number;
}

export interface Appliance {
  id: number;
  device_id: string;
  channel: number;
  name: string;
  reported: boolean | null;
  reported_at: number | null;
  last_requested: number | null;
  pending_command: Command | null;
}

export interface EnvironmentReadings {
  temperature_c: number | null;
  humidity_pct: number | null;
  pressure_hpa: number | null;
  motion: boolean | null;
  door_open: boolean | null;
}

export interface EnergyReadings {
  voltage_v: number | null;
  current_a: number | null;
  power_w: number | null;
  energy_kwh: number | null;
}

export interface ApplianceSnapshot {
  appliance_id: number;
  channel: number;
  name: string;
  reported_state: boolean | null;
  reported_at: string | null;
  requested_state: boolean | null;
  pending_command_id: string | null;
}

export interface SensorSnapshot {
  schema_version: '1.0';
  snapshot_id: string;
  reading_id: string;
  device_id: string;
  room_id: string;
  measured_at: string | null;
  received_at: string;
  effective_at: string;
  clock_status: ClockStatus;
  timestamp_basis: 'device' | 'backend_receipt';
  source: DataSource;
  readings: EnvironmentReadings;
  energy: EnergyReadings | null;
  appliances: ApplianceSnapshot[];
}

export interface ProposedAction {
  appliance_id: number;
  action: 'ON' | 'OFF';
  reason: string | null;
}

export interface AlgorithmOutput {
  schema_version: '1.0';
  snapshot_id: string;
  actions: ProposedAction[];
}

export interface ScheduleItem {
  id: string;
  name: string;
  appliance_id: number;
  action: 'ON' | 'OFF';
  time_hhmm: string;
  days: string[];
  enabled: boolean;
  timezone: string;
  last_executed: number | null;
  last_outcome: string | null;
}

export type BudgetPeriod = 'daily' | 'monthly';
export type BudgetOptimizationStrategy = 'eco_strict' | 'balanced' | 'comfort_first';

export interface BudgetTelemetry {
  budget_enabled: boolean;
  budget_period: BudgetPeriod;
  budget_limit_cost: number;
  budget_limit_kwh: number;
  tariff_per_kwh: number;
  optimization_strategy: BudgetOptimizationStrategy;
  spent_kwh: number;
  spent_cost: number;
  projected_kwh: number;
  projected_cost: number;
  utilization_pct: number;
  projected_utilization_pct: number;
  remaining_hours: number;
  active_power_w: number;
  state: 'inactive' | 'within_budget' | 'optimizing_proactive' | 'budget_exceeded';
  effective_temp_on_c: number;
  effective_motion_timeout_s: number;
  shed_channels: number[];
  active_optimizations: string[];
}

export interface RuleConfiguration {
  motion_light_enabled: boolean;
  motion_target_appliance_id: number;
  motion_timeout_seconds: number;
  temp_fan_enabled: boolean;
  temp_target_appliance_id: number;
  temp_on_threshold_c: number;
  temp_off_threshold_c: number;
  temp_maintenance_enabled?: boolean;
  target_temperature_c?: number;
  temp_tolerance_c?: number;
  compressor_min_cycle_s?: number;
  fan_min_cycle_s?: number;
  budget_enabled?: boolean;
  budget_period?: BudgetPeriod;
  budget_limit_cost?: number;
  tariff_per_kwh?: number;
  optimization_strategy?: BudgetOptimizationStrategy;
  schedules: ScheduleItem[];
}

export interface AutomationConfigResponse {
  device_id: string;
  mode: AutomationMode;
  enabled_by: number | null;
  revision: number;
  max_age_seconds: number;
  min_switch_seconds: number;
  allow_unreliable_clock: boolean;
  allowed_appliance_ids: number[];
  adapter: string;
  rules?: RuleConfiguration | null;
  budget_telemetry?: BudgetTelemetry | null;
}

export interface AutomationConfigPayload {
  mode: AutomationMode;
  allowed_appliance_ids?: number[];
  max_age_seconds?: number;
  min_switch_seconds?: number;
  allow_unreliable_clock?: boolean;
  adapter?: string;
  rules?: Partial<RuleConfiguration>;
}

export interface AutomationRun {
  id: string;
  snapshot_id: string;
  device_id: string;
  revision: number;
  adapter: string;
  status: AutomationRunStatus;
  created: number;
  started: number | null;
  finished: number | null;
  detail: string | null;
  output: AlgorithmOutput | null;
  command_ids: string[];
}

export interface TelemetryRow {
  id: number;
  device_id: string;
  sample_id: string;
  measured: number;
  received: number;
  temperature_c: number | null;
  humidity_pct: number | null;
  pressure_hpa: number | null;
  voltage_v: number | null;
  current_a: number | null;
  power_w: number | null;
  energy_kwh: number | null;
  motion: boolean | null;
  door_open: boolean | null;
  clock_status: ClockStatus;
  device_measured: number | null;
  data_source: DataSource;
  room_id: string;
}

export interface EventRow {
  id: number;
  device_id: string | null;
  kind: string;
  message: string;
  created: number;
}

export interface EnergyBucket {
  period: string;
  energy_kwh: number;
  coverage_seconds: number;
  estimated_cost: number;
  has_data: boolean;
}

export interface EnergySummary {
  device_id: string;
  timezone: string;
  start: string;
  end_exclusive: string;
  tariff_per_kwh: number;
  cost_unit: string;
  meter_scope: string;
  data_sources: string[];
  savings: number | null;
  savings_note: string;
  method: string;
  buckets: EnergyBucket[];
  meter_reset_intervals_excluded: number;
  source_change_intervals_excluded: number;
  total_energy_kwh: number;
}

export interface SimulatorState {
  running: boolean;
  online: boolean;
  simulateFailureNextCommand: boolean;
  failureReason: string;
  clock_status: ClockStatus;
  temperature_c: number;
  humidity_pct: number;
  pressure_hpa: number;
  motion: boolean;
  last_motion_at: number;
  door_open: boolean;
  voltage_v: number;
  energy_kwh: number;
  relay_states: boolean[];
  channel_watts: number[];
  ack_delay_ms: number;
  device_id: string;
  adapter: string;
  thermal_simulation_enabled?: boolean;
  ambient_temperature_c?: number;
  thermal_rate_c_per_tick?: number;
  channel_cooldown_remaining_s?: number[];
  estimated_time_to_target_s?: number | null;
  calibration_active?: boolean;
  calibration_start_temp_c?: number | null;
  calibration_target_temp_c?: number | null;
  calibration_total_seconds?: number | null;
  calibration_progress_pct?: number | null;
}

export interface UserPreferences {
  tempUnit: 'C' | 'F';
  timezone: string;
  tariffInr: number;
  currencySymbol: string;
  theme: 'light' | 'dark';
  staleThresholdSeconds: number;
}
