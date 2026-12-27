# Share a routine

**Status:** approved 2026-12-28, built on `feat/share-routine`.
**Mockups:** https://claude.ai/artifact/6gya7w5Th4gVnegWbWbAjd (private to the owner; the look was approved 2026-12-28)

## Why
The owner wants friends to try their routines. It must work for a friend without the app, and cost nothing: no accounts, no server.

## Order of the sharing work
1. **Routines** (this design).
2. **Later, with its own design:** a finished workout, and progress and personal bests on a move, each sent as a picture.

## What happens
1. **Share** at the top right of an open routine opens the phone's share sheet with a message. Where there is no share sheet, the message is copied and the app says so.
2. **The message** is written for WhatsApp: the name in bold, the main muscles, the numbered moves with sets and reps or seconds, supersets, rest, and a link.
3. **The link** opens a page with the routine, **Copy routine**, where to paste it, and **Get Daily Rep** (the install steps). It shows before the "Add to your Home Screen" page, and adds nothing by itself.
4. **Paste a routine**, a new row under "Your routines", takes the link alone or the whole message. If the phone doesn't let the app read the clipboard, a text box opens instead.
5. **Check, then add.** The friend sees the moves first. A move they don't have can be matched to one of theirs, as in the AI import.
6. **Added.** The Routines screen says so, and reminds them to set weights if a move needs one.

The link has a preview card for chat apps (`frontend/public/share-card.png`). It is the same for every routine, because the website never receives the part of the link that holds the routine.

## Rules
- **Sent:** routine name; per move the name, sets, reps or seconds, rest, superset, per side, muscles, and whether it uses a weight.
- **Never sent:** the owner's weights, exercise notes, photos, history. The message says nothing about weights either.
- **Weights on arrival:**
  - new move that uses a weight: a weighted move at 0 kg, shown as "set your weight"
  - new bodyweight move: bodyweight
  - a move the friend already has: keeps its own kind and starting weight
  - a move of the same name but the other kind (reps or time): added as a new move, theirs stays
- **Their own moves** are never changed, not even to fill in missing muscles.
- **Name:** kept as it is. If the friend already has that name, the new one gets the date, as in the AI import. Nothing of theirs is overwritten.
- **An empty routine** can't be shared.
- **A cut-off or damaged link** gives a clear message and adds nothing. Everything read from a link is checked with the same limits as the AI import, because anyone can write one.
- **A link from a newer version** says to update the app.

## How it is built
- The routine is inside the link, after `#`. Browsers don't send that part to the website, so GitHub never receives it. Anyone who has the link can read the routine.
- It is compressed with what the browser already has, so there is no new dependency. About 230 characters for 5 moves without muscles; muscles make it somewhat longer.
- The link always points to the github.io app, also when shared from the PC setup, because a friend can't reach the owner's PC.
- Reading a link gives the same document as the AI import, so checking, matching and adding reuse `services/import`. The importer learns two things: "uses a weight, amount not given", and keeping the name.
- No database change, no backend change.

## Approaches
| | Good | Bad |
|---|---|---|
| **A. Link with the routine inside (chosen)** | a friend without the app sees the routine and can get the app | long link |
| B. Code to paste | simplest | looks like junk, useless without the app |
| C. File | clean message | must be saved and found again, awkward on iPhone |

## Limits
- On iPhone a tapped link opens in Safari, whose data is apart from the Home Screen app, so the friend has to paste.
- Android may open the link in the installed app. There the routine can be added directly.
- A shared routine is a copy. Later changes don't reach the friend.

## It fails if
- a weight, note or photo of the owner reaches a friend
- a weighted move arrives as bodyweight
- a routine is added without the friend tapping Add
