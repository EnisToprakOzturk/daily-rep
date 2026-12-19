import type { ExportViews } from './views';

type CellValue = string | number | boolean | null;

const SHEETS: { key: keyof ExportViews; name: string }[] = [
  { key: 'daily', name: 'Daily' },
  { key: 'habits', name: 'Habits' },
  { key: 'workouts', name: 'Workouts' },
  { key: 'sets', name: 'Sets' },
  { key: 'activities', name: 'Activities' },
];

// Column order comes from the first row; an empty sheet still gets its headers from this list.
export const HEADERS: Record<keyof ExportViews, string[]> = {
  daily: ['date', 'sleep_minutes', 'note', 'workout_done', 'activity', 'activity_minutes', 'activity_distance_m', 'activity_distance_unit'],
  habits: ['date', 'habit', 'kind', 'done'],
  workouts: ['date', 'start_time', 'routine', 'duration_minutes', 'sets'],
  sets: ['date', 'routine', 'exercise', 'set_number', 'target_reps', 'reps', 'target_seconds', 'duration_seconds', 'right_duration_seconds', 'rest_taken_seconds', 'swapped', 'weight_kg', 'per_side'],
  activities: ['date', 'activity', 'duration_minutes', 'distance_m', 'distance_unit', 'distance_km'],
};

export async function buildWorkbook(views: ExportViews): Promise<Blob> {
  // Loaded only when exporting, so the library never slows down app start.
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const sheets = SHEETS.map(({ key, name }) => {
    const headers = HEADERS[key];
    const rows = (views[key] as unknown as Record<string, CellValue>[]).map((r) =>
      headers.map((h) => (r[h] === null || r[h] === undefined ? null : { value: r[h] })),
    );
    return {
      sheet: name,
      // Dates stay text (YYYY-MM-DD) so they read the same in every spreadsheet app and locale.
      data: [headers.map((h) => ({ value: h, fontWeight: 'bold' as const })), ...rows],
      columns: headers.map((h) => ({ width: Math.max(10, h.length + 2) })),
      stickyRowsCount: 1,
    };
  });
  return writeXlsxFile(sheets as never).toBlob();
}
