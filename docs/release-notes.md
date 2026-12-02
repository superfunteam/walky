Walky 0.6.0 — walks keep mapping in your pocket.

- **Background tracking.** Start a walk, lock your phone or switch apps, and Walky keeps recording the whole route. The screen no longer has to stay on.
- A **Mapping your walk** notification shows while a walk is recording, with live distance and time. Tap it to come back. It goes away when you finish or discard the walk.
- Location is still only used between **Start** and **Finish**. "While using the app" permission is enough; Walky never asks for "all the time".
- If the map looks sparse on a long walk, check that battery saver is not restricting Walky (Settings › Apps › Walky › Battery).

Install `walky.apk` over your current version to keep your connection, widgets and queued walks.

---

Walky 0.5.0 — a Walky for every couple.

- **Start in ten seconds.** Open the app or site, type both your names, and tap **Start our Walky**. No email, no password.
- **Join by link.** Send your partner their link or show them the QR code. They tap **Join our Walky** and you share one calendar.
- The Android app now opens straight to that same start screen and follows whatever you do there: starting, joining, getting a new link, signing out. Widgets update to match.
- **App options → Connection** accepts a pasted Walky link. The service address moved under **Advanced**.
- Settings gained names and time zone, **Download our data**, **Get a new link**, and **Delete our Walky**.
- Each couple's calendar, chain, mapped walks, and Streaker deals are private to their link. Downloading your data includes your routes; deleting your Walky erases them.

Install `walky.apk` over your current version to keep your connection, widgets, and queued walks. Existing connections keep working unchanged.

---

Walky 0.4.0 — take the long way.

- New **Track** view: tap **Start a walk** for a full-screen live map of your route, with time, distance, pace and a live position dot.
- **Automatic laps.** Loop the block, the park or a track and Walky drops a lap line where the loop began, then buzzes and shows each lap's time as you pass it. Walking out and back down one street is never mistaken for a lap.
- **Pocket lock**: a dark, tap-proof screen that keeps the clock going. Hold to unlock.
- Pause, finish, or keep walking. The summary shows distance, time, moving time, average pace, best lap and lap-by-lap splits; tap a lap to see it on the map.
- **Saving shares the map with both phones and checks off that day**, so the chain, streaks and challenges move too. Walks save on the phone first and sync later if you're offline.
- Recent walks show a little route drawing, plus this week, this month and all-time mapped distance. Tap distance anywhere to switch miles and kilometres.
- The map uses a quiet custom style from free OpenFreeMap tiles, so your route is the brightest thing on it.

The app asks for location access the first time you map a walk, and only uses it while a walk is recording. Keep Walky open while you walk: the screen stays on, and the pocket lock is safer than the power button, because Android pauses GPS for apps in the background. Install `walky.apk` over your current version to keep your connection, widgets and queued walks.

Verified with 36 web tests (including simulated laps, out-and-backs, lollipop routes, pauses, GPS spikes and standing still), a production web build, and a simulated GPS walk through the live view, review and history in a mobile browser. Android build, lint and Robolectric tests run in CI. A real walk with a phone outside remains the final check.
