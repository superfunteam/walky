package com.superfunteam.walky;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.RippleDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.*;
import java.net.URI;

public class MainActivity extends Activity {
  private static final int LOCATION_REQUEST = 41;
  private static final int TRACK_REQUEST = 42;
  private static final int NOTIFY_REQUEST = 43;
  private WebView web;
  private AlertDialog connectionDialog;
  private static final String DEFAULT_SERVICE = "https://walky.wims.vc";
  // True once the stored code has been written to the WebView, so an empty cookie
  // really means "signed out on the web" and not "not restored yet".
  private boolean sessionReady;
  private GeolocationPermissions.Callback pendingLocation;
  private String pendingLocationOrigin;

  /** Small, harmless hooks for the web app's GPS walk tracker. */
  private final class WalkyBridge {
    @JavascriptInterface
    public void keepAwake(boolean on) {
      runOnUiThread(
          () -> {
            if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
          });
    }

    /** Starts GPS that keeps going with the screen off or another app in front. */
    @JavascriptInterface
    public void startTracking() {
      runOnUiThread(MainActivity.this::startTracking);
    }

    @JavascriptInterface
    public void stopTracking() {
      TrackService.stop(MainActivity.this);
      TrackBuffer.clear();
    }

    /** Live figures for the walk-in-progress notification. */
    @JavascriptInterface
    public void trackStatus(String distance, double elapsedMs, boolean paused) {
      String text = distance == null ? "" : distance.replaceAll("[^0-9A-Za-z., ]", "");
      TrackService.status(
          MainActivity.this,
          text.length() > 16 ? text.substring(0, 16) : text,
          (long) elapsedMs,
          paused);
    }

    @JavascriptInterface
    public boolean isTracking() {
      return TrackService.running();
    }

    /** Hands over the fixes collected since the last call: `[[lat,lng,acc,ms,speed],…]`. */
    @JavascriptInterface
    public String drainFixes() {
      return TrackBuffer.drain();
    }
  }

  /** Tells the page something happened; it asks for the details itself. */
  private void tellWeb(String event, String detail) {
    if (web == null) return;
    web.evaluateJavascript(
        "window.dispatchEvent(new CustomEvent('"
            + event
            + "',{detail:'"
            + detail
            + "'}))",
        null);
  }

  private void startTracking() {
    if (isDestroyed()) return;
    if (!TrackService.permitted(this)) {
      requestPermissions(
          new String[] {
            Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION
          },
          TRACK_REQUEST);
      return;
    }
    try {
      TrackService.start(this);
    } catch (RuntimeException e) {
      // Android only lets a walk start while Walky is on screen.
      tellWeb("walky-location", "failed");
      return;
    }
    if (!TrackService.gpsOn(this)) tellWeb("walky-location", "off");
    // The notification is how you get back to a walk in progress; ask once.
    if (android.os.Build.VERSION.SDK_INT >= 33
        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        && !WalkState.prefs(this).getBoolean("askedNotify", false)) {
      WalkState.prefs(this).edit().putBoolean("askedNotify", true).apply();
      requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, NOTIFY_REQUEST);
    }
  }

  private final Runnable fixListener = () -> tellWeb("walky-fixes", "");

  private boolean hasLocationPermission() {
    return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED
        || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
  }

  private static boolean sameOrigin(String a, String b) {
    try {
      URI x = new URI(a), y = new URI(b);
      return x.getScheme() != null
          && x.getScheme().equalsIgnoreCase(y.getScheme())
          && x.getHost() != null
          && x.getHost().equalsIgnoreCase(y.getHost())
          && x.getPort() == y.getPort();
    } catch (Exception e) {
      return false;
    }
  }

  private void answerLocation(boolean allowed) {
    if (pendingLocation != null) pendingLocation.invoke(pendingLocationOrigin, allowed, false);
    pendingLocation = null;
    pendingLocationOrigin = null;
  }

  @Override
  public void onCreate(Bundle b) {
    super.onCreate(b);
    if (WalkWidget.LOG.equals(getIntent().getAction()) && WalkState.configured(this)) {
      WalkState.log(this);
      Toast.makeText(this, "Walk queued. Nice work, you two.", Toast.LENGTH_SHORT).show();
      finish();
      return;
    }
    // A fresh install opens the web app directly: starting or joining a Walky
    // happens there, and the native side follows the resulting session.
    if (WalkState.prefs(this).getString("url", "").isEmpty())
      WalkState.prefs(this).edit().putString("url", DEFAULT_SERVICE).apply();
    showApp(false);
  }

  /** Follows whatever the web app did: sign-up, join, new link, sign-out or delete. */
  private void followWebSession() {
    if (!sessionReady || web == null) return;
    String origin = WalkState.prefs(this).getString("url", "");
    String cookie = Invite.fromCookies(CookieManager.getInstance().getCookie(origin));
    boolean hadQueued = !WalkState.pending(this).isEmpty();
    if (!WalkState.adoptSession(this, cookie)) return;
    if (hadQueued && WalkState.pending(this).isEmpty())
      Toast.makeText(
              this,
              "A walk waiting to sync was not saved. Add it on the calendar if you need it.",
              Toast.LENGTH_LONG)
          .show();
    WalkWidget.updateAll(this);
    if (WalkState.configured(this)) {
      WalkSync.periodic(this);
      WalkSync.enqueue(this);
    }
  }

  private int dp(int n) {
    return (int) (n * getResources().getDisplayMetrics().density);
  }

  private void setup() {
    if (connectionDialog != null) return;
    boolean editing = web != null;
    var p = WalkState.prefs(this);
    LinearLayout layout = new LinearLayout(this);
    layout.setOrientation(LinearLayout.VERTICAL);
    layout.setGravity(editing ? Gravity.TOP : Gravity.CENTER_VERTICAL);
    layout.setPadding(dp(24), dp(28), dp(24), dp(28));
    layout.setBackgroundColor(Color.rgb(251, 252, 248));
    TextView title = new TextView(this);
    title.setText("Your connection");
    title.setTextSize(24);
    title.setTextColor(Color.rgb(23, 62, 50));
    layout.addView(title);
    TextView description = new TextView(this);
    description.setText(
        "Paste the Walky link your partner sent to use their calendar on this phone.");
    description.setTextSize(16);
    description.setPadding(0, dp(18), 0, dp(24));
    layout.addView(description);
    EditText url = new EditText(this);
    url.setHint(DEFAULT_SERVICE);
    url.setVisibility(android.view.View.GONE);
    url.setContentDescription("Service address");
    url.setInputType(17);
    url.setText(p.getString("url", DEFAULT_SERVICE));
    url.setSingleLine(true);
    EditText code = new EditText(this);
    code.setHint("Paste your Walky link");
    code.setContentDescription("Your Walky link");
    code.setInputType(129);
    code.setSingleLine(true);
    code.setText(p.getString("token", ""));
    layout.addView(code);
    layout.addView(url);
    Button save = new Button(this);
    save.setText("Save connection");
    save.setAllCaps(false);
    layout.addView(save);
    TextView advanced = new TextView(this);
    advanced.setText("Advanced: service address");
    advanced.setTextSize(13);
    advanced.setTextColor(Color.rgb(94, 114, 100));
    advanced.setPadding(0, dp(14), 0, dp(6));
    advanced.setOnClickListener(
        v -> {
          url.setVisibility(android.view.View.VISIBLE);
          advanced.setVisibility(android.view.View.GONE);
        });
    layout.addView(advanced);
    TextView error = new TextView(this);
    error.setTextColor(Color.rgb(170, 70, 30));
    layout.addView(error);
    save.setOnClickListener(
        v -> {
          String address = url.getText().toString().trim().replaceAll("/+$", ""),
              token = Invite.code(code.getText().toString());
          try {
            URI uri = new URI(address);
            if (!"https".equals(uri.getScheme())
                || uri.getHost() == null
                || uri.getUserInfo() != null
                || uri.getQuery() != null
                || uri.getFragment() != null
                || !(uri.getPath() == null || uri.getPath().isEmpty())) throw new Exception();
            if (token.isEmpty()) throw new Exception();
            boolean changed =
                !address.equals(p.getString("url", "")) || !token.equals(p.getString("token", ""));
            boolean otherWalky =
                !address.equals(p.getString("url", ""))
                    || !Invite.space(token).equals(Invite.space(p.getString("token", "")));
            if (!WalkState.pending(this).isEmpty() && changed && otherWalky) {
              error.setText("Sync pending walks before switching your connection.");
              return;
            }
            var settings =
                p.edit().putString("url", address).putString("token", token).remove("error");
            if (changed)
              settings
                  .remove("statusDate")
                  .remove("walkDates")
                  .remove("streak")
                  .remove("walked")
                  .remove("syncedAt")
                  .remove("timezone");
            settings.apply();
            WalkWidget.updateAll(this);
            WalkSync.periodic(this);
            WalkSync.enqueue(this);
            if (connectionDialog != null) connectionDialog.dismiss();
            if (!editing || changed) showApp(true);
          } catch (Exception e) {
            error.setText("Paste the full link your partner sent.");
          }
        });
    ScrollView scroll = new ScrollView(this);
    scroll.setFillViewport(true);
    scroll.setFitsSystemWindows(true);
    scroll.setBackgroundColor(Color.rgb(251, 252, 248));
    scroll.addView(layout);
    if (editing) {
      connectionDialog =
          new AlertDialog.Builder(this)
              .setView(scroll)
              .setNegativeButton("Cancel", (dialog, which) -> dialog.dismiss())
              .create();
      connectionDialog.setOnDismissListener(dialog -> connectionDialog = null);
      connectionDialog.show();
    } else setContentView(scroll);
  }

  private void showApp(boolean useStoredCode) {
    sessionReady = false;
    if (web != null) {
      ((ViewGroup) web.getParent()).removeView(web);
      web.destroy();
    }
    LinearLayout root = new LinearLayout(this);
    root.setOrientation(LinearLayout.VERTICAL);
    root.setFitsSystemWindows(true);
    root.setBackgroundColor(Color.rgb(251, 252, 248));
    web = new WebView(this);
    web.setBackgroundColor(Color.rgb(251, 252, 248));
    web.getSettings().setJavaScriptEnabled(true);
    web.getSettings().setDomStorageEnabled(true);
    web.getSettings().setAllowFileAccess(false);
    web.getSettings().setAllowContentAccess(false);
    web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    web.getSettings().setGeolocationEnabled(true);
    String origin = WalkState.prefs(this).getString("url", "");
    web.addJavascriptInterface(new WalkyBridge(), "WalkyAndroid");
    TrackService.onFix = fixListener;
    web.setWebChromeClient(
        new WebChromeClient() {
          @Override
          public void onGeolocationPermissionsShowPrompt(
              String requestOrigin, GeolocationPermissions.Callback callback) {
            // Only the connected Walky service may ask where you are.
            if (!sameOrigin(requestOrigin, origin)) {
              callback.invoke(requestOrigin, false, false);
              return;
            }
            if (hasLocationPermission()) {
              callback.invoke(requestOrigin, true, false);
              return;
            }
            answerLocation(false);
            pendingLocation = callback;
            pendingLocationOrigin = requestOrigin;
            requestPermissions(
                new String[] {
                  Manifest.permission.ACCESS_FINE_LOCATION,
                  Manifest.permission.ACCESS_COARSE_LOCATION
                },
                LOCATION_REQUEST);
          }

          @Override
          public void onGeolocationPermissionsHidePrompt() {
            pendingLocation = null;
            pendingLocationOrigin = null;
          }
        });
    web.setWebViewClient(
        new WebViewClient() {
          @Override
          public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
            if (!r.isForMainFrame()) return false;
            String target = r.getUrl().toString();
            if (target.startsWith(origin + "/") || target.equals(origin)) return false;
            try {
              startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl()));
            } catch (Exception ignored) {
            }
            return true;
          }

          @Override
          public void onPageFinished(WebView w, String url) {
            followWebSession();
          }

          @Override
          public void onReceivedError(WebView w, WebResourceRequest request, WebResourceError e) {
            if (request.isForMainFrame())
              Toast.makeText(
                      MainActivity.this,
                      "Can't reach Walky. The widget can queue your walk while offline.",
                      Toast.LENGTH_LONG)
                  .show();
          }
        });
    root.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
    LinearLayout toolbar = new LinearLayout(this);
    toolbar.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
    toolbar.setPadding(dp(12), 0, dp(12), 0);
    Button options = new Button(this);
    options.setText("App options  ⋯");
    options.setContentDescription("App options");
    options.setAllCaps(false);
    options.setTextSize(13);
    options.setTextColor(Color.rgb(94, 114, 100));
    options.setElevation(0);
    options.setStateListAnimator(null);
    options.setMinHeight(0);
    options.setMinimumHeight(0);
    options.setPadding(dp(12), 0, dp(12), 0);
    options.setBackground(new RippleDrawable(ColorStateList.valueOf(0x18215741), null, null));
    toolbar.addView(
        options, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(48)));
    root.addView(
        toolbar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(48)));
    options.setOnClickListener(
        v -> {
          PopupMenu menu = new PopupMenu(this, options);
          menu.getMenu().add(0, 1, 0, "Add small WALK button");
          menu.getMenu().add(0, 2, 1, "Add large stats widget");
          menu.getMenu().add(0, 3, 2, "Connection");
          menu.setOnMenuItemClickListener(
              item -> {
                if (item.getItemId() == 1) addWidget(WalkButtonWidget.class);
                else if (item.getItemId() == 2) addWidget(WalkWidget.class);
                else setup();
                return true;
              });
          menu.show();
        });
    setContentView(root);
    CookieManager cookies = CookieManager.getInstance();
    cookies.setAcceptCookie(true);
    String stored = WalkState.prefs(this).getString("token", "");
    String current = Invite.fromCookies(cookies.getCookie(origin));
    WebView target = web;
    Runnable load =
        () -> {
          if (web != target || isDestroyed()) return;
          sessionReady = true;
          followWebSession();
          target.loadUrl(origin + "/");
        };
    // The web session wins when it exists. The stored code is written only when the
    // connection screen just changed it, when the cookie is missing (upgrade from an
    // older version), or to renew the same code's expiry.
    if (stored.isEmpty() || !(useStoredCode || current.isEmpty() || current.equals(stored))) {
      load.run();
      return;
    }
    cookies.setCookie(
        origin,
        "walky="
            + android.net.Uri.encode(stored)
            + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=31536000",
        ok -> {
          cookies.flush();
          load.run();
        });
  }

  private void addWidget(Class<?> provider) {
    var manager = getSystemService(AppWidgetManager.class);
    if (manager.isRequestPinAppWidgetSupported())
      manager.requestPinAppWidget(new ComponentName(this, provider), null, null);
    else
      Toast.makeText(
              this, "Long press your home screen, choose Widgets, then Walky.", Toast.LENGTH_LONG)
          .show();
  }

  @Override
  public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
    super.onRequestPermissionsResult(requestCode, permissions, results);
    if (requestCode == TRACK_REQUEST) {
      // Precise location is what makes a route; "approximate" alone cannot map one.
      if (TrackService.permitted(this)) startTracking();
      else tellWeb("walky-location", "denied");
      return;
    }
    if (requestCode != LOCATION_REQUEST) return;
    boolean granted = false;
    for (int result : results) granted |= result == PackageManager.PERMISSION_GRANTED;
    answerLocation(granted);
    if (!granted)
      Toast.makeText(
              this,
              "Walky needs location to map a walk. You can allow it in Settings › Apps › Walky.",
              Toast.LENGTH_LONG)
          .show();
  }

  @Override
  public void onConfigurationChanged(Configuration configuration) {
    super.onConfigurationChanged(configuration);
    if (web != null) web.invalidate();
  }

  @Override
  protected void onPause() {
    // Sign-up and sign-out do not navigate, so catch them before leaving the app.
    followWebSession();
    CookieManager.getInstance().flush();
    if (web != null) web.onPause();
    super.onPause();
  }

  @Override
  protected void onResume() {
    super.onResume();
    if (web != null) web.onResume();
    followWebSession();
    if (WalkState.configured(this)) {
      WalkWidget.updateAll(this);
      WalkSync.enqueue(this);
    }
  }

  @Override
  protected void onDestroy() {
    answerLocation(false);
    if (TrackService.onFix == fixListener) TrackService.onFix = null;
    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    if (connectionDialog != null) connectionDialog.dismiss();
    if (web != null) web.destroy();
    super.onDestroy();
  }
}
