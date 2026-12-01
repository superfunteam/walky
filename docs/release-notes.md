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
