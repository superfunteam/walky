package com.superfunteam.walky;

import static org.junit.Assert.*;

import org.junit.Before;
import org.junit.Test;

public class TrackBufferTest {
  @Before
  public void setUp() {
    TrackBuffer.clear();
  }

  @Test
  public void drainReturnsFixesOnceInOrder() {
    TrackBuffer.add(30.2672, -97.7431, 4.5f, 1000L, true, 1.4f);
    TrackBuffer.add(30.2673, -97.7432, 6f, 2000L, false, 0f);
    assertEquals(
        "[[30.2672000,-97.7431000,4.5,1000,1.40],[30.2673000,-97.7432000,6.0,2000,null]]",
        TrackBuffer.drain());
    assertEquals("[]", TrackBuffer.drain());
  }

  @Test
  public void unusableFixesAreDropped() {
    TrackBuffer.add(Double.NaN, 1, 5f, 1L, false, 0f);
    TrackBuffer.add(1, 1, Float.NaN, 1L, false, 0f);
    TrackBuffer.add(1, 1, 5f, 1L, true, Float.NaN);
    assertEquals("[[1.0000000,1.0000000,5.0,1,null]]", TrackBuffer.drain());
  }

  @Test
  public void aVeryLongWalkKeepsItsStartAndItsLatestFixes() {
    for (int i = 0; i < TrackBuffer.LIMIT + 10; i++)
      TrackBuffer.add(1, 1, 5f, i, false, 0f);
    assertTrue(TrackBuffer.size() < TrackBuffer.LIMIT);
    String json = TrackBuffer.drain();
    assertTrue(json.startsWith("[[1.0000000,1.0000000,5.0,0,null]"));
    assertTrue(json.endsWith(",5.0," + (TrackBuffer.LIMIT + 9) + ",null]]"));
  }

  @Test
  public void notificationClockReadsLikeTheApp() {
    assertEquals("4:05", TrackService.clock(245_000));
    assertEquals("1:02:33", TrackService.clock(3_753_000));
  }
}
