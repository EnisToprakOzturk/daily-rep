import type { MuscleKey } from '../../lib/muscles';

export interface StarterMove {
  /** Permanent: the stored id is derived from it (see starterMoveId), so it can never change after release. */
  key: string;
  name: string;
  kind: 'reps' | 'time';
  perSide: boolean;
  weighted: boolean;
  main: MuscleKey[];
  helper: MuscleKey[];
  howTo: string;
}

type Flags = Partial<Pick<StarterMove, 'kind' | 'perSide' | 'weighted'>>;

const move = (key: string, name: string, main: MuscleKey[], helper: MuscleKey[], howTo: string, flags: Flags = {}): StarterMove =>
  ({ key, name, kind: 'reps', perSide: false, weighted: false, main, helper, howTo, ...flags });

const TIME: Flags = { kind: 'time' };
const WEIGHTED: Flags = { weighted: true };

export const STARTER_MOVES: readonly StarterMove[] = [
  // No equipment
  move('push_up', 'Push-up', ['chest'], ['triceps', 'shoulders', 'abs'],
    'Hands under your shoulders, body straight. Lower your chest to the floor, push back up.'),
  move('knee_push_up', 'Knee push-up', ['chest'], ['triceps', 'shoulders'],
    'A push-up with your knees on the floor. Keep a straight line from knees to head.'),
  move('pike_push_up', 'Pike push-up', ['shoulders'], ['triceps', 'traps'],
    'Hips high, like an upside-down V. Lower your head towards the floor, push back up.'),
  move('squat', 'Squat', ['quads', 'glutes'], ['hamstrings', 'lower_back'],
    'Feet shoulder-width apart. Sit back and down as if onto a chair, then stand up.'),
  move('lunge', 'Lunge', ['quads', 'glutes'], ['hamstrings', 'calves'],
    'Take a big step forward, lower your back knee towards the floor, push back up.', { perSide: true }),
  move('glute_bridge', 'Glute bridge', ['glutes'], ['hamstrings', 'lower_back'],
    'Lie on your back, knees bent, feet flat. Lift your hips, squeeze, lower slowly.'),
  move('calf_raise', 'Calf raise', ['calves'], [],
    'Stand tall, rise onto your toes, pause, lower slowly. Hold a wall for balance.'),
  move('superman_hold', 'Superman hold', ['lower_back'], ['glutes'],
    'Lie on your belly. Lift your arms, chest and legs a little off the floor and hold.', TIME),
  move('plank', 'Plank', ['abs'], ['obliques', 'shoulders'],
    'On your forearms and toes, body in a straight line. Tighten your belly and hold.', TIME),
  move('side_plank', 'Side plank', ['obliques'], ['abs', 'shoulders'],
    'Lie on your side, elbow under your shoulder. Lift your hips and hold a straight line.', { ...TIME, perSide: true }),
  move('lying_leg_raise', 'Lying leg raise', ['abs'], ['obliques'],
    'Lie on your back. Raise your straight legs, then lower them without arching your back.'),

  // Bar or dip bars
  move('pull_up', 'Pull-up', ['lats'], ['biceps', 'forearms', 'traps'],
    'Hang from the bar, pull until your chin is over it, lower slowly.'),
  move('chin_up', 'Chin-up', ['lats', 'biceps'], ['forearms', 'traps'],
    'Like a pull-up, but with your palms facing you. Chin over the bar, lower slowly.'),
  move('inverted_row', 'Inverted row', ['lats', 'traps'], ['biceps', 'forearms'],
    'Hang under a low bar, body straight, heels on the floor. Pull your chest to the bar.'),
  move('dip', 'Dip', ['chest', 'triceps'], ['shoulders'],
    'Hold yourself up on two bars. Lower until your upper arms are level, then push back up.'),
  move('dead_hang', 'Dead hang', ['forearms'], ['lats'],
    'Hang from the bar with straight arms and hold on.', TIME),
  move('hanging_knee_raise', 'Hanging knee raise', ['abs'], ['obliques', 'forearms'],
    'Hang from the bar, lift your knees towards your chest, lower without swinging.'),

  // Dumbbells
  move('dumbbell_curl', 'Dumbbell curl', ['biceps'], ['forearms'],
    'Palms up, elbows at your sides. Curl up, lower slowly. Weight is one dumbbell.', WEIGHTED),
  move('dumbbell_row', 'Dumbbell row', ['lats', 'traps'], ['biceps', 'forearms'],
    'One hand on a bench, back flat. Pull the weight to your hip. Weight is one dumbbell.', { ...WEIGHTED, perSide: true }),
  move('dumbbell_shoulder_press', 'Dumbbell shoulder press', ['shoulders'], ['triceps', 'traps'],
    'Start at your shoulders, press overhead, lower slowly. Weight is one dumbbell.', WEIGHTED),
  move('romanian_deadlift', 'Romanian deadlift', ['hamstrings', 'glutes'], ['lower_back', 'forearms'],
    'Soft knees, flat back. Push your hips back, then stand tall. Weight is one dumbbell.', WEIGHTED),

  // Gym
  move('bench_press', 'Bench press', ['chest'], ['triceps', 'shoulders'],
    'Lie on the bench, lower the bar to your chest, press it up. Use safety bars or a spotter.', WEIGHTED),
  move('incline_dumbbell_press', 'Incline dumbbell press', ['chest'], ['shoulders', 'triceps'],
    'On a bench tilted up, press from your chest to straight arms. Weight is one dumbbell.', WEIGHTED),
  move('cable_fly', 'Cable fly', ['chest'], ['shoulders'],
    'Elbows slightly bent, bring the handles together in front of your chest, open slowly.', WEIGHTED),
  move('lat_pulldown', 'Lat pulldown', ['lats'], ['biceps', 'forearms'],
    'Sit tall, pull the bar down to your upper chest, let it up slowly.', WEIGHTED),
  move('seated_cable_row', 'Seated cable row', ['lats', 'traps'], ['biceps', 'forearms'],
    'Sit tall, pull the handle to your belly, squeeze your shoulder blades, return slowly.', WEIGHTED),
  move('barbell_row', 'Barbell row', ['lats', 'traps'], ['biceps', 'forearms', 'lower_back'],
    'Lean forward with a flat back, pull the bar to your belly, lower slowly.', WEIGHTED),
  move('face_pull', 'Face pull', ['shoulders', 'traps'], ['biceps'],
    'Cable at face height. Pull the rope towards your face, elbows high and wide.', WEIGHTED),
  move('overhead_press', 'Overhead press', ['shoulders'], ['triceps', 'traps', 'abs'],
    'Stand, bar at your shoulders. Tighten your belly, press overhead without leaning back, lower slowly.', WEIGHTED),
  move('lateral_raise', 'Lateral raise', ['shoulders'], ['traps'],
    'Lift the weights out to your sides up to shoulder height. Weight is one dumbbell.', WEIGHTED),
  move('triceps_pushdown', 'Triceps pushdown', ['triceps'], ['forearms'],
    'Elbows at your sides, push the cable down until your arms are straight, return slowly.', WEIGHTED),
  move('hammer_curl', 'Hammer curl', ['biceps', 'forearms'], [],
    'A curl with your palms facing each other, elbows still. Weight is one dumbbell.', WEIGHTED),
  move('barbell_squat', 'Barbell squat', ['quads', 'glutes'], ['hamstrings', 'lower_back', 'abs'],
    'Bar on your upper back, feet shoulder-width. Sit down with a flat back, stand up. Use the safety bars.', WEIGHTED),
  move('deadlift', 'Deadlift', ['glutes', 'hamstrings', 'lower_back'], ['quads', 'traps', 'lats', 'forearms'],
    'Bar over your feet, back flat. Push the floor away and stand tall, bar close to you.', WEIGHTED),
  move('leg_press', 'Leg press', ['quads', 'glutes'], ['hamstrings'],
    'Feet shoulder-width on the plate. Bend your knees, push back without locking them.', WEIGHTED),
  move('leg_extension', 'Leg extension', ['quads'], [],
    'Sit in the machine, straighten your knees, pause, lower slowly.', WEIGHTED),
  move('leg_curl', 'Leg curl', ['hamstrings'], ['calves'],
    'In the machine, bend your knees to pull the pad towards you, return slowly.', WEIGHTED),
  move('hip_thrust', 'Hip thrust', ['glutes'], ['hamstrings'],
    'Upper back on a bench, bar on your hips. Lift your hips until flat, lower slowly.', WEIGHTED),
];
