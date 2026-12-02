package com.superfunteam.walky;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * GPS fixes collected by {@link TrackService} until the web app picks them up. The page may be
 * asleep for the whole walk, so nothing is handed over until it asks.
 */
final class TrackBuffer {
  /** About eleven hours at one fix a second; the oldest half is thinned beyond that. */
  static final int LIMIT = 40_000;

  private static final List<String> fixes = new ArrayList<>();

  private TrackBuffer() {}

  static synchronized void add(
      double lat, double lng, float accuracy, long time, boolean hasSpeed, float speed) {
    if (Double.isNaN(lat) || Double.isNaN(lng) || Float.isNaN(accuracy)) return;
    if (fixes.size() >= LIMIT) thin();
    fixes.add(
        String.format(
            Locale.US,
            "[%.7f,%.7f,%.1f,%d,%s]",
            lat,
            lng,
            accuracy,
            time,
            hasSpeed && !Float.isNaN(speed) ? String.format(Locale.US, "%.2f", speed) : "null"));
  }

  /** Keeps every other fix of the older half, so a very long walk loses detail, not its ends. */
  private static void thin() {
    int half = fixes.size() / 2;
    List<String> kept = new ArrayList<>(fixes.size());
    for (int i = 0; i < fixes.size(); i++) if (i >= half || i % 2 == 0) kept.add(fixes.get(i));
    fixes.clear();
    fixes.addAll(kept);
  }

  /** Returns `[[lat,lng,accuracy,timeMs,speed|null],…]` and forgets what it returned. */
  static synchronized String drain() {
    String json = "[" + String.join(",", fixes) + "]";
    fixes.clear();
    return json;
  }

  static synchronized int size() {
    return fixes.size();
  }

  static synchronized void clear() {
    fixes.clear();
  }
}
