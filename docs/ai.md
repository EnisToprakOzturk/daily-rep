# Plan your training with AI

Daily Rep can send your training to any AI chat assistant and bring new routines back. You don't need an account in the app or any setup: it all works by copy and paste.

```
 Daily Rep                         AI chat                          Daily Rep
 Settings → Copy for AI      ──►   paste + ask for a plan   ──►    Settings → Import routines
 (your data + instructions)        reply ends with a routine        check → review → Import
```

## Step by step

1. **Copy your data.** In the app: Settings → Your data → **Copy for AI**. It copies:
   - your exercises, with their starting weights and muscles
   - your routines, with the weight you use in each
   - your workouts from the **last 8 weeks**
   - instructions telling the AI how to answer in a format the app can read

   You don't need to explain the app to the AI.
2. **Ask the AI.** Open a new chat, paste, and add what you want (ideas below).
3. **Copy the whole reply.** You don't need to pick out the code part: the app finds it.
4. **Import it.** In the app: Settings → **Import routines** → paste → **Check**. You see a review screen:
   - **Routines:** each one is added as a **new** routine named like `Pull Day (Dec 20)`. Your existing routines are never changed.
   - **New exercises:** names the AI used that aren't in your library. If one is just a different name for an exercise you have ("Pullup" vs "Pull-up"), pick yours from the list, so its history stays together. Otherwise it's created as a new exercise.
   - **Muscles:** new exercises show which muscles they work. If one of your exercises in the routine has none set, they're filled in under **Muscles added**. Muscles you've already set are never changed.
   - **Weights left out:** if the AI gives a weight to one of your bodyweight exercises, that weight is dropped and you see which one. Ask for a separate exercise instead, like "Weighted pull-up".
5. Tap **Import**. The new routines appear under Routines, ready to start.

## Things to ask

- *"Review my last 8 weeks. What's going well, what's stalling, and what would you change?"*
- *"Make me a 3-day full-body plan with the exercises I already have. 45 minutes max."*
- *"I've stalled on pull-ups for 3 weeks. Give me a progression plan for the next month."*
- *"Turn my Push Day into a superset version so it takes less time."*
- *"Add 2.5 kg where I hit all my reps last time, and keep the rest the same."*
- *"I only have a pull-up bar and a resistance band this week. Adapt my routines."*

You can also just talk about your training without importing anything. The data alone is useful for questions like *"How many sets of legs did I do per week?"*

## Good to know

- **Privacy:** what you paste goes to that AI service: your exercises (with their notes), routines, 8 weeks of workouts and your time zone. Habits, sleep, daily notes and photos are **not** included. Use an AI service you trust.
- **Weights:** each routine keeps its own weight for each exercise. The weights the AI gives apply only to the routines it adds; your existing routines keep theirs.
- **Per-side exercises:** reps or seconds count for *each* side. The AI is told this.
- **Which AI chat:** any one works. The instructions are inside the copied text, so the AI knows the format without you explaining it. If it answers without the routine code at the end, ask: *"Please end with the JSON in the format from my data."*

## When import says no

| Message | What to do |
|---|---|
| "That doesn't look like JSON from an AI chat" | You copied only part of the reply. Copy the whole message and try again. |
| "needs reps or seconds" / "give either reps or seconds, not both" | Ask the AI to fix that exercise. Every exercise needs exactly one of the two. |
| "superset … must be next to each other" or "same number of sets" | Ask the AI to fix the superset. Paired exercises must be listed together, with equal sets. |

The quickest fix is usually to paste the error message back into the chat and ask for a corrected version.

## For developers: the format

The reply must contain one JSON object like this (written by `frontend/src/services/export/aiExport.ts`, read by `frontend/src/services/import/parse.ts`):

```json
{
  "format": "daily-rep/1",
  "routines": [
    {
      "name": "Pull Day",
      "exercises": [
        { "exercise": "Weighted pull-up", "sets": 4, "reps": 8, "rest_seconds": 90, "superset": null, "weight_kg": 22.5 },
        { "exercise": "Dead hang", "sets": 3, "seconds": 30, "rest_seconds": 60, "superset": null }
      ]
    }
  ]
}
```

| Field | Rule |
|---|---|
| `reps` *or* `seconds` | Exactly one. Reps are whole numbers 1–999; seconds 1–3600 (for holds). |
| `sets` | 1–20 |
| `rest_seconds` | 0–900. Optional, defaults to 90. |
| `superset` | The same letter on back-to-back exercises (at least 2, next to each other, same sets), or `null`. |
| `weight_kg` | 0–1000. Optional, and only for this routine: leave it out to use the exercise's starting weight. Left out for bodyweight exercises. |
| `per_side` | Optional `true`, only used when the import creates a new exercise. |
| `main_muscles`, `helper_muscles` | Optional lists, used only for exercises with no muscles set. A starter move's own muscles win over these. Names: `traps`, `shoulders`, `chest`, `biceps`, `triceps`, `forearms`, `abs`, `obliques`, `lats`, `lower_back`, `glutes`, `quads`, `hamstrings`, `calves`. Others are skipped with a warning. |
