package com.superfunteam.walky;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

/**
 * Keeps GPS running for a mapped walk while Walky is in a pocket or behind another app. It runs
 * only between Start and Finish in the Track view, always with a visible notification.
 */
public class TrackService extends Service {
  static final String CHANNEL = "track";
  private static final int NOTIFICATION = 7;
  /** Nobody walks this long; a forgotten recording must not drain the battery for days. */
  private static final long MAX_MS = 12 * 3600_000L;

  private static volatile boolean running;
  /** Called on the main thread after each fix, and when tracking stops by itself. */
  static Runnable onFix;

  private final Handler handler = new Handler(Looper.getMainLooper());
  private LocationManager locations;
  private final LocationListener listener =
      new LocationListener() {
        @Override
        public void onLocationChanged(Location l) {
          TrackBuffer.add(
              l.getLatitude(),
              l.getLongitude(),
              l.hasAccuracy() ? l.getAccuracy() : 999f,
              l.getTime(),
              l.hasSpeed(),
              l.getSpeed());
          Runnable r = onFix;
          if (r != null) r.run();
        }

        @Override
        public void onProviderEnabled(String provider) {}

        @Override
        public void onProviderDisabled(String provider) {}

        @Override
        public void onStatusChanged(String provider, int status, Bundle extras) {}
      };

  static boolean running() {
    return running;
  }

  static boolean permitted(Context c) {
    return c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
        == PackageManager.PERMISSION_GRANTED;
  }

  /** True when the phone's location switch is on and it has a GPS receiver. */
  static boolean gpsOn(Context c) {
    LocationManager m = c.getSystemService(LocationManager.class);
    try {
      return m != null && m.isProviderEnabled(LocationManager.GPS_PROVIDER);
    } catch (Exception e) {
      return false;
    }
  }

  static void start(Context c) {
    c.startForegroundService(new Intent(c, TrackService.class));
  }

  static void stop(Context c) {
    c.stopService(new Intent(c, TrackService.class));
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    if (running) return START_NOT_STICKY;
    if (System.currentTimeMillis() - statusAt > 5000) {
      // A new walk, not a resumed one the page has just described.
      distance = "";
      elapsedMs = 0;
      paused = false;
      statusAt = 0;
    }
    try {
      if (Build.VERSION.SDK_INT >= 29)
        startForeground(NOTIFICATION, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
      else startForeground(NOTIFICATION, notification());
      locations = getSystemService(LocationManager.class);
      locations.requestLocationUpdates(
          LocationManager.GPS_PROVIDER, 1000, 0, listener, Looper.getMainLooper());
    } catch (SecurityException | IllegalArgumentException e) {
      // Permission was withdrawn, or this device has no GPS: nothing to record.
      stopSelf();
      return START_NOT_STICKY;
    }
    running = true;
    handler.postDelayed(this::stopSelf, MAX_MS);
    return START_NOT_STICKY;
  }

  /** Latest figures from the page: shown in the notification, like any walk tracker. */
  private static String distance = "";
  private static long elapsedMs;
  private static boolean paused;
  private static long statusAt;

  static void status(Context c, String newDistance, long newElapsedMs, boolean nowPaused) {
    distance = newDistance == null ? "" : newDistance;
    elapsedMs = Math.max(0, newElapsedMs);
    paused = nowPaused;
    statusAt = System.currentTimeMillis();
    if (!running) return;
    c.getSystemService(NotificationManager.class)
        .notify(NOTIFICATION, notification(c.getApplicationContext()));
  }

  private Notification notification() {
    return notification(this);
  }

  private static Notification notification(Context c) {
    NotificationManager manager = c.getSystemService(NotificationManager.class);
    NotificationChannel channel =
        new NotificationChannel(
            CHANNEL, c.getString(R.string.track_channel), NotificationManager.IMPORTANCE_LOW);
    channel.setShowBadge(false);
    manager.createNotificationChannel(channel);
    PendingIntent open =
        PendingIntent.getActivity(
            c,
            0,
            new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    Notification.Builder builder =
        new Notification.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_widget_walk)
            .setContentTitle(
                c.getString(paused ? R.string.track_paused : R.string.track_title)
                    + (distance.isEmpty() ? "" : " · " + distance))
            .setContentText(c.getString(R.string.track_text))
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_WORKOUT)
            .setShowWhen(true);
    // The clock counts walking time on its own between updates from the page.
    if (paused) builder.setShowWhen(false).setSubText(clock(elapsedMs));
    else
      builder
          .setWhen(statusAt == 0 ? System.currentTimeMillis() : statusAt - elapsedMs)
          .setUsesChronometer(true);
    if (Build.VERSION.SDK_INT >= 31)
      builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
    return builder.build();
  }

  static String clock(long ms) {
    long total = ms / 1000, h = total / 3600, m = total % 3600 / 60, s = total % 60;
    return h > 0
        ? String.format(java.util.Locale.US, "%d:%02d:%02d", h, m, s)
        : String.format(java.util.Locale.US, "%d:%02d", m, s);
  }

  @Override
  public void onDestroy() {
    running = false;
    handler.removeCallbacksAndMessages(null);
    if (locations != null) locations.removeUpdates(listener);
    Runnable r = onFix;
    if (r != null) r.run();
    super.onDestroy();
  }

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }
}
