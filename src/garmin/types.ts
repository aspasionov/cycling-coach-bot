export interface GarminActivityListItem {
  id: number;
  name: string;
  type: string;
  event_type?: string;
  start_time: string;
  distance_meters?: number;
  duration_seconds?: number;
  calories?: number;
  avg_hr_bpm?: number;
  max_hr_bpm?: number;
  elevation_gain_meters?: number;
}

export interface GarminActivity {
  id: number;
  name: string;
  type: string;
  event_type?: string;
  start_time_local: string;
  duration_seconds?: number;
  moving_duration_seconds?: number;
  distance_meters?: number;
  avg_hr_bpm?: number;
  max_hr_bpm?: number;
  calories?: number;
  avg_power_watts?: number;
  max_power_watts?: number;
  normalized_power_watts?: number;
  avg_cadence_rpm?: number;
  avg_bike_cadence_rpm?: number;
  training_stress_score?: number;
  intensity_factor?: number;
  elevation_gain_meters?: number;
  device_manufacturer?: string;
}

export interface GarminZone {
  zoneNumber: number;
  secsInZone: number;
  zoneLowBoundary: number;
}

export interface GarminHrZoneProfile {
  trainingMethod: string;
  zone1Floor: number;
  zone2Floor: number;
  zone3Floor: number;
  zone4Floor: number;
  zone5Floor: number;
  maxHeartRateUsed: number;
  lactateThresholdHeartRateUsed: number | null;
  sport: string;
}

export const CYCLING_TYPES = new Set([
  'cycling', 'road_biking', 'virtual_ride', 'indoor_cycling', 'mountain_biking', 'gravel_cycling',
  'cyclocross', 'track_cycling', 'e_bike_fitness', 'bmx',
]);
export const isCycling = (type: string) => CYCLING_TYPES.has(type) || type.includes('cycl') || type.includes('ride') || type.includes('bik');
