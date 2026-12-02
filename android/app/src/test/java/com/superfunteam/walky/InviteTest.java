package com.superfunteam.walky;

import static org.junit.Assert.*;

import android.app.Application;
import android.content.Context;
import java.util.Set;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, application = Application.class)
public class InviteTest {
  private static final String CODE =
      "AAAAAAAAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
  private static final String NEW_LINK =
      "AAAAAAAAAAAAAAAAAAAAAA.CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC";
  private static final String OTHER =
      "ZZZZZZZZZZZZZZZZZZZZZZ.DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD";
  private Context context;

  @Before
  public void setUp() {
    context = RuntimeEnvironment.getApplication();
    WalkState.prefs(context).edit().clear().commit();
  }

  @Test
  public void acceptsLinksAndRawCodesAndRejectsJunk() {
    assertEquals(CODE, Invite.code("https://walky.wims.vc/join#" + CODE));
    assertEquals(CODE, Invite.code("  " + CODE + "\n"));
    assertEquals(CODE, Invite.code(" https://walky.wims.vc/join#" + CODE + " "));
    String legacy = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    assertEquals(legacy, Invite.code(legacy));
    assertEquals("", Invite.code("https://walky.wims.vc/join"));
    assertEquals("", Invite.code("https://walky.wims.vc/join#"));
    assertEquals("", Invite.code("hello"));
    assertEquals("", Invite.code("javascript:alert(1)#" + CODE));
    assertEquals("", Invite.code("https://walky.wims.vc/join#<script>"));
    assertEquals("", Invite.code(null));
  }

  @Test
  public void readsTheWalkyCookieOnly() {
    assertEquals(CODE, Invite.fromCookies("a=1; walky=" + CODE + "; b=2"));
    assertEquals(CODE, Invite.fromCookies("walky=" + CODE));
    assertEquals("a.b c", Invite.fromCookies("walky=a.b%20c"));
    assertEquals("", Invite.fromCookies("walkyx=1; xwalky=2"));
    assertEquals("", Invite.fromCookies("walky="));
    assertEquals("", Invite.fromCookies(""));
    assertEquals("", Invite.fromCookies(null));
  }

  private void connect(String token) {
    WalkState.prefs(context)
        .edit()
        .putString("url", "https://walky.wims.vc")
        .putString("token", token)
        .putInt("streak", 4)
        .putString("statusDate", "2026-12-01")
        .putStringSet("pending", Set.of("2026-12-01"))
        .commit();
  }

  @Test
  public void sameCodeChangesNothing() {
    connect(CODE);
    assertFalse(WalkState.adoptSession(context, CODE));
    assertEquals(4, WalkState.prefs(context).getInt("streak", 0));
    assertEquals(Set.of("2026-12-01"), WalkState.pending(context));
  }

  @Test
  public void aNewLinkForTheSameWalkyKeepsQueuedWalks() {
    connect(CODE);
    assertTrue(WalkState.adoptSession(context, NEW_LINK));
    assertEquals(NEW_LINK, WalkState.prefs(context).getString("token", ""));
    assertEquals(Set.of("2026-12-01"), WalkState.pending(context));
    assertFalse(WalkState.prefs(context).contains("streak"));
  }

  @Test
  public void switchingToAnotherWalkyDropsQueuedWalksAndCachedStats() {
    connect(CODE);
    assertTrue(WalkState.adoptSession(context, OTHER));
    assertEquals(OTHER, WalkState.prefs(context).getString("token", ""));
    assertTrue(WalkState.pending(context).isEmpty());
    assertFalse(WalkState.prefs(context).contains("statusDate"));
    assertTrue(WalkState.configured(context));
  }

  @Test
  public void signingOutOnTheWebDisconnectsTheWidgets() {
    connect(CODE);
    assertTrue(WalkState.adoptSession(context, ""));
    assertFalse(WalkState.configured(context));
    assertTrue(WalkState.pending(context).isEmpty());
    assertEquals("https://walky.wims.vc", WalkState.prefs(context).getString("url", ""));
    // Signed out and still signed out: nothing to do.
    assertFalse(WalkState.adoptSession(context, ""));
  }

  @Test
  public void aFreshInstallAdoptsTheWebSignUp() {
    WalkState.prefs(context).edit().putString("url", "https://walky.wims.vc").commit();
    assertTrue(WalkState.adoptSession(context, CODE));
    assertTrue(WalkState.configured(context));
  }
}
