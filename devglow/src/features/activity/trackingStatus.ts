export type TrackingStatus = 'tracking' | 'idle' | 'paused' | 'outside-hours' | 'unfocused';

export const STATUS_LABELS: Record<TrackingStatus, string> = {
  tracking: 'Tracking',
  idle: 'Idle',
  paused: 'Paused',
  'outside-hours': 'Outside working hours',
  unfocused: 'Window not focused'
};
