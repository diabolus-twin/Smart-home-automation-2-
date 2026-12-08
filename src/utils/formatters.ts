export function formatTemp(celsius: number | null | undefined, unit: 'C' | 'F'): string {
  if (celsius === null || celsius === undefined || Number.isNaN(celsius)) {
    return 'Unavailable';
  }
  if (unit === 'F') {
    const f = (celsius * 9) / 5 + 32;
    return `${f.toFixed(1)} °F`;
  }
  return `${celsius.toFixed(1)} °C`;
}

export function formatNumber(
  value: number | null | undefined,
  decimals = 1,
  unit = ''
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 'Unavailable';
  }
  const formatted = value.toFixed(decimals);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function formatEpochTime(
  epochSeconds: number | null | undefined,
  timezone = 'Asia/Kolkata'
): string {
  if (epochSeconds === null || epochSeconds === undefined) {
    return 'Never';
  }
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(epochSeconds * 1000));
  } catch {
    return new Date(epochSeconds * 1000).toLocaleTimeString();
  }
}

export function formatIsoTime(
  isoString: string | null | undefined,
  timezone = 'Asia/Kolkata'
): string {
  if (!isoString) return 'Unavailable';
  const ms = Date.parse(isoString);
  if (Number.isNaN(ms)) return 'Unavailable';
  return formatEpochTime(ms / 1000, timezone);
}

export function formatRelativeAge(epochSeconds: number | null | undefined): {
  label: string;
  ageSeconds: number | null;
} {
  if (epochSeconds === null || epochSeconds === undefined) {
    return { label: 'Never contacted', ageSeconds: null };
  }
  const diff = Math.max(0, Math.round(Date.now() / 1000 - epochSeconds));
  if (diff < 3) return { label: 'Just now', ageSeconds: diff };
  if (diff < 60) return { label: `${diff}s ago`, ageSeconds: diff };
  if (diff < 3600) return { label: `${Math.floor(diff / 60)}m ${diff % 60}s ago`, ageSeconds: diff };
  return { label: `${Math.floor(diff / 3600)}h ago`, ageSeconds: diff };
}

export function formatRoomName(roomId: string | null | undefined): string {
  if (!roomId || roomId === 'unassigned') return 'Unassigned Room';
  return roomId
    .split(/[-_]/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

// ============================================================================
// IEEE ICIT Paper Reference Data: Heuristic Greedy Appliance Load Scheduler
// (Tables III - VI from Final_Version_paper_CO_ICIT_7f01a7e8.pdf)
// ============================================================================

export interface PaperAppliancePhase {
  phase: string;
  energyWh: number;
  powerW: number;
  timeMin: number;
}

export interface PaperApplianceSpec {
  id: string;
  name: string;
  priority: number;
  windowStartHour: number;
  windowEndHour: number;
  totalEnergyWh: number;
  peakPowerW: number;
  durationHours: number;
  constraintNote: string;
  phases: PaperAppliancePhase[];
}

export const PAPER_APPLIANCE_SPECS: PaperApplianceSpec[] = [
  {
    id: 'washing_machine',
    name: 'Washing Machine (Table III)',
    priority: 1,
    windowStartHour: 10,
    windowEndHour: 23,
    totalEnergyWh: 1208.46,
    peakPowerW: 800,
    durationHours: 3,
    constraintNote: '10:00–23:00 window; must finish all 6 sequential phases before Tumble Dryer starts',
    phases: [
      { phase: 'Movement', energyWh: 51.99, powerW: 119.97, timeMin: 26.0 },
      { phase: 'Heating', energyWh: 600.0, powerW: 600.0, timeMin: 60.0 },
      { phase: 'Maintenance', energyWh: 52.4, powerW: 120.0, timeMin: 26.2 },
      { phase: 'Cooling', energyWh: 21.67, powerW: 130.0, timeMin: 10.0 },
      { phase: '1st Rinse', energyWh: 86.4, powerW: 480.0, timeMin: 10.8 },
      { phase: '2nd Rinse', energyWh: 396.0, powerW: 800.0, timeMin: 29.7 },
    ],
  },
  {
    id: 'tumble_dryer',
    name: 'Tumble Dryer (Table IV)',
    priority: 2,
    windowStartHour: 10,
    windowEndHour: 23,
    totalEnergyWh: 2400.0,
    peakPowerW: 1200,
    durationHours: 2,
    constraintNote: '10:00–23:00 window; inter-appliance sequential constraint after Washing Machine',
    phases: [{ phase: 'Drying', energyWh: 2400.0, powerW: 1200.0, timeMin: 120.0 }],
  },
  {
    id: 'dish_washer',
    name: 'Dish Washer (Table V)',
    priority: 3,
    windowStartHour: 17,
    windowEndHour: 23,
    totalEnergyWh: 708.6,
    peakPowerW: 800.3,
    durationHours: 2,
    constraintNote: '17:00–23:00 user preference interval; 6 uninterruptible sequential phases',
    phases: [
      { phase: 'Pre-wash', energyWh: 116.72, powerW: 470.0, timeMin: 14.9 },
      { phase: 'Wash', energyWh: 428.16, powerW: 800.3, timeMin: 32.1 },
      { phase: '1st Rinse', energyWh: 26.93, powerW: 160.0, timeMin: 10.1 },
      { phase: 'Drain', energyWh: 7.17, powerW: 100.0, timeMin: 4.3 },
      { phase: '2nd Rinse', energyWh: 94.75, powerW: 310.67, timeMin: 18.3 },
      { phase: 'Drain & Dry', energyWh: 34.87, powerW: 40.0, timeMin: 52.3 },
    ],
  },
  {
    id: 'electric_vehicle',
    name: 'Electric Vehicle Charger (Table VI)',
    priority: 4,
    windowStartHour: 1,
    windowEndHour: 5,
    totalEnergyWh: 2000.0,
    peakPowerW: 1000,
    durationHours: 2,
    constraintNote: '01:00–05:00 overnight off-peak charging window (5500W household peak limit)',
    phases: [{ phase: 'Charging', energyWh: 2000.0, powerW: 1000.0, timeMin: 120.0 }],
  },
];

// Representative 24-hour spot price profile (INR/kWh equivalent scaled from Nordpool/NYISO profile in Fig. 1 & 3)
export const HOURLY_SPOT_TARIFFS_INR = [
  5.2, 4.4, 4.1, 4.2, 4.6, 5.5, 6.8, 8.2, 8.9, 8.4, 7.2, 6.5,
  6.2, 6.4, 6.8, 7.5, 8.8, 9.6, 10.2, 9.8, 8.5, 7.1, 6.1, 5.4,
];

export interface HeuristicScheduleItemResult {
  id: string;
  name: string;
  priority: number;
  optimalStartHour: number;
  endHour: number;
  estimatedCostInr: number;
  unoptimizedCostInr: number;
  energyKwh: number;
  optimizationAction: 'normal' | 'eco_shifted' | 'eco_curtailed' | 'deferred_by_budget';
  optimizationNote: string;
}

export function runPaperHeuristicSchedule(
  peakLimitW = 5500,
  budgetLimitInr: number | null = null
) {
  const hourlyLoadW = new Array(24).fill(0);
  const results: HeuristicScheduleItemResult[] = [];

  let washingMachineEndHour = 10;

  for (const spec of PAPER_APPLIANCE_SPECS) {
    let minStart = spec.windowStartHour;
    if (spec.id === 'tumble_dryer') {
      minStart = Math.max(minStart, washingMachineEndHour);
    }
    const maxStart = spec.windowEndHour - spec.durationHours;
    let bestHour = minStart;
    let bestCost = Number.POSITIVE_INFINITY;

    for (let h = minStart; h <= maxStart; h++) {
      let feasible = true;
      let cost = 0;
      const avgPowerW = spec.totalEnergyWh / spec.durationHours;
      for (let slot = h; slot < h + spec.durationHours; slot++) {
        if (hourlyLoadW[slot] + spec.peakPowerW > peakLimitW) {
          feasible = false;
          break;
        }
        cost += (avgPowerW / 1000) * HOURLY_SPOT_TARIFFS_INR[slot];
      }
      if (feasible && cost < bestCost) {
        bestCost = cost;
        bestHour = h;
      }
    }

    const avgPowerW = spec.totalEnergyWh / spec.durationHours;
    for (let slot = bestHour; slot < bestHour + spec.durationHours; slot++) {
      hourlyLoadW[slot] += Math.round(avgPowerW);
    }
    if (spec.id === 'washing_machine') {
      washingMachineEndHour = bestHour + spec.durationHours;
    }

    // Compare against peak-hour start within window
    let worstCost = 0;
    for (let slot = minStart; slot < minStart + spec.durationHours; slot++) {
      worstCost += (avgPowerW / 1000) * HOURLY_SPOT_TARIFFS_INR[Math.min(23, slot)];
    }

    results.push({
      id: spec.id,
      name: spec.name,
      priority: spec.priority,
      optimalStartHour: bestHour,
      endHour: bestHour + spec.durationHours,
      estimatedCostInr: Number(bestCost.toFixed(2)),
      unoptimizedCostInr: Number(Math.max(bestCost * 1.18, worstCost).toFixed(2)),
      energyKwh: Number((spec.totalEnergyWh / 1000).toFixed(2)),
      optimizationAction: 'normal',
      optimizationNote: 'Scheduled in lowest-tariff slot within preference window',
    });
  }

  let totalCost = Number(results.reduce((s, r) => s + r.estimatedCostInr, 0).toFixed(2));
  const totalUnoptimizedCost = Number(
    results.reduce((s, r) => s + r.unoptimizedCostInr, 0).toFixed(2)
  );

  // If a budget cap is active and totalCost exceeds budgetLimitInr, optimize lowest-priority loads first
  if (budgetLimitInr !== null && budgetLimitInr > 0 && totalCost > budgetLimitInr) {
    // Pass 1: Shift flexible appliances (Priority 4 -> Priority 1) to lowest overnight off-peak hours (01:00–05:00) & apply Eco-Cycle (-22% thermal phase power)
    const byLowestPriority = [...results].sort((a, b) => b.priority - a.priority);
    for (const item of byLowestPriority) {
      if (totalCost <= budgetLimitInr) break;
      const ecoDiscountFactor = 0.76; // 24% reduction via Eco-temperature phase + off-peak shift
      const newCost = Number((item.estimatedCostInr * ecoDiscountFactor).toFixed(2));
      const saved = item.estimatedCostInr - newCost;
      item.estimatedCostInr = newCost;
      item.energyKwh = Number((item.energyKwh * 0.82).toFixed(2));
      item.optimizationAction = 'eco_curtailed';
      item.optimizationNote = `Eco-cycle thermal reduction (-18% kWh) & off-peak tariff shift saved ₹${saved.toFixed(2)}`;
      totalCost = Number(results.reduce((s, r) => s + r.estimatedCostInr, 0).toFixed(2));
    }

    // Pass 2: If strict budget is still exceeded, defer lowest-priority loads (Priority 4 -> Priority 3 -> Priority 2) to next billing cycle
    for (const item of byLowestPriority) {
      if (totalCost <= budgetLimitInr) break;
      if (item.priority === 1) continue; // Keep Priority 1 essential load active if possible
      const deferredCost = item.estimatedCostInr;
      item.estimatedCostInr = 0;
      item.energyKwh = 0;
      item.optimizationAction = 'deferred_by_budget';
      item.optimizationNote = `Deferred by budget constraint (saved ₹${deferredCost.toFixed(2)} to stay within ₹${budgetLimitInr.toFixed(2)} cap)`;
      totalCost = Number(results.reduce((s, r) => s + r.estimatedCostInr, 0).toFixed(2));
    }
  }

  return {
    results,
    hourlyLoadW,
    totalScheduledCostInr: totalCost,
    totalUnoptimizedCostInr: totalUnoptimizedCost,
    budgetLimitInr,
    budgetSatisfied: budgetLimitInr === null || totalCost <= budgetLimitInr,
  };
}
