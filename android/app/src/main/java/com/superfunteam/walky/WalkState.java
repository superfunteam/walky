package com.superfunteam.walky;

import android.content.Context;
import android.content.SharedPreferences;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashSet;
import java.util.Set;

final class WalkState {
  static SharedPreferences prefs(Context c) {
    return c.getSharedPreferences("walky", Context.MODE_PRIVATE);
  }

  static String today(Context c) {
    // Until the first sync reports the couple's zone, the phone's own zone is the best guess.
    try {
      String zone = prefs(c).getString("timezone", "");
      return LocalDate.now(zone.isEmpty() ? ZoneId.systemDefault() : ZoneId.of(zone)).toString();
    } catch (Exception e) {
      return LocalDate.now(ZoneId.systemDefault()).toString();
    }
  }

  static boolean configured(Context c) {
    return !prefs(c).getString("url", "").isEmpty() && !prefs(c).getString("token", "").isEmpty();
  }

  static synchronized void queue(Context c, String date) {
    Set<String> dates = new HashSet<>(prefs(c).getStringSet("pending", new HashSet<>()));
    dates.add(date);
    prefs(c).edit().putStringSet("pending", dates).apply();
  }

  static synchronized void dequeue(Context c, String date) {
    Set<String> dates = new HashSet<>(prefs(c).getStringSet("pending", new HashSet<>()));
    dates.remove(date);
    prefs(c).edit().putStringSet("pending", dates).apply();
  }

  static synchronized Set<String> pending(Context c) {
    return new HashSet<>(prefs(c).getStringSet("pending", new HashSet<>()));
  }

  /**
   * Makes the native side follow the web session. The WebView's cookie is the source of truth:
   * signing up, joining, getting a new link, signing out and deleting all happen on the web.
   * Returns true when the stored connection changed.
   */
  static synchronized boolean adoptSession(Context c, String cookieCode) {
    String stored = prefs(c).getString("token", "");
    String next = cookieCode == null ? "" : cookieCode;
    if (stored.equals(next)) return false;
    var edit =
        prefs(c)
            .edit()
            .remove("statusDate")
            .remove("walkDates")
            .remove("streak")
            .remove("walked")
            .remove("syncedAt")
            .remove("timezone")
            .remove("error");
    // Queued walks belong to the Walky they were tapped in. A new link keeps the same space.
    if (next.isEmpty() || stored.isEmpty() || !Invite.space(stored).equals(Invite.space(next)))
      edit.remove("pending");
    if (next.isEmpty()) edit.remove("token");
    else edit.putString("token", next);
    edit.commit();
    return true;
  }

  static void log(Context c) {
    queue(c, today(c));
    WalkWidget.updateAll(c);
    WalkSync.enqueue(c);
  }
}
