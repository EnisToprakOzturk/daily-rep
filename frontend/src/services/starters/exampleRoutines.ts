export interface ExampleRoutine {
  key: string;
  group: 'Home' | 'Gym';
  name: string;
  /** One short line under the name: the equipment at home, the muscles in the gym. */
  info: string;
  /** Seconds between sets. */
  rest: number;
  /** move: a StarterMove key. target: reps or seconds, by the move's kind. */
  items: { move: string; sets: number; target: number }[];
}

const item = (move: string, target: number, sets = 3) => ({ move, sets, target });

export const EXAMPLE_ROUTINES: readonly ExampleRoutine[] = [
  {
    key: 'full_body', group: 'Home', name: 'Full body', info: 'No equipment', rest: 60,
    items: [item('squat', 10), item('push_up', 8), item('glute_bridge', 12), item('superman_hold', 20), item('plank', 20)],
  },
  {
    key: 'upper_body', group: 'Home', name: 'Upper body', info: 'Needs a bar', rest: 90,
    items: [item('pull_up', 5), item('push_up', 10), item('inverted_row', 8), item('pike_push_up', 8), item('dead_hang', 20)],
  },
  {
    key: 'legs_core', group: 'Home', name: 'Legs and core', info: 'No equipment', rest: 60,
    items: [item('squat', 12), item('lunge', 8), item('calf_raise', 15), item('side_plank', 20), item('lying_leg_raise', 10)],
  },
  {
    key: 'gym_push', group: 'Gym', name: 'Gym push', info: 'Chest, shoulders and triceps', rest: 90,
    items: [item('bench_press', 8), item('overhead_press', 8), item('incline_dumbbell_press', 10), item('lateral_raise', 12), item('triceps_pushdown', 12)],
  },
  {
    key: 'gym_pull', group: 'Gym', name: 'Gym pull', info: 'Back and biceps', rest: 90,
    items: [item('deadlift', 5), item('lat_pulldown', 10), item('seated_cable_row', 10), item('face_pull', 12), item('dumbbell_curl', 12)],
  },
  {
    key: 'gym_legs', group: 'Gym', name: 'Gym legs', info: 'Legs and glutes', rest: 90,
    items: [item('barbell_squat', 8), item('leg_press', 10), item('leg_curl', 12), item('hip_thrust', 10), item('calf_raise', 15)],
  },
];
