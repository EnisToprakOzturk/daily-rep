# Share a routine: build plan

**Spec:** `docs/superpowers/specs/2026-12-28-share-routine-design.md`

**Constraints:** no new dependency, no database or backend change, little on-screen text, tests first, one commit per task, never on `main`, never pushed.

**Data flow:** routine rows → `ImportRoutine` → link → `ImportDoc` → the existing importer.

1. **Importer learns shared routines** (`services/import/parse.ts`, `plan.ts`)
   - `parseDoc(data)` split out of `parseImport`, so a link gets the same checks.
   - `ImportItem.weighted?: boolean`: uses a weight, amount not given. A new move becomes weighted at 0 kg.
   - `ImportDoc.shared?: boolean`: keeps the routine's name unless taken, never fills muscles on the friend's own moves, and a same-named move of the other kind (reps/time) counts as a new move instead of an error.
   - `ImportPlan.weights`: the weight each move will get, for the review.
2. **Link and message** (`services/share/routineLink.ts`, `routineShare.ts`)
   - `encodeRoutine(routine): Promise<string>`, `decodeRoutine(text): Promise<ParseResult>`; `#r=<version>.<code>`, compressed with a checksum, size limits on reading.
   - `toShared(name, items, exercises): ImportRoutine`, `shareMessage(routine, link): string`.
3. **Share button** (`RoutineEditor.tsx`, `services/export/share.ts` `shareText`, `lib/clipboard.ts`).
4. **Paste, check, add** (`screens/routines/ReviewRoutine.tsx`, `PasteRoutine.tsx`, `RoutinesScreen.tsx`).
5. **Link page** (`screens/share/LinkPage.tsx`, `App.tsx`): before the install page. In the installed app (Android may open links there) the review opens directly.
6. **README**, full checks, review.

**Review focus**
1. A weight, note or photo inside the link or the message.
2. A link cut off by a chat app.
3. A lone move with a leftover superset tag.
4. The same move twice, or a deleted move, in the shared routine.
5. A friend whose move has the same name but another kind, or is bodyweight.
