package com.superfunteam.walky;

import java.net.URI;
import java.net.URLDecoder;
import java.util.regex.Pattern;

/** Reads a Walky code out of a pasted invite link, a raw code, or the WebView's cookies. */
final class Invite {
  private static final Pattern CODE = Pattern.compile("^[A-Za-z0-9._~-]{24,200}$");

  private Invite() {}

  /** Returns the code from a raw code or an https invite link's fragment; "" if neither. */
  static String code(String input) {
    String text = input == null ? "" : input.trim();
    if (!text.contains("#")) return CODE.matcher(text).matches() ? text : "";
    try {
      URI uri = new URI(text);
      String scheme = uri.getScheme();
      if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) return "";
      String fragment = uri.getFragment();
      String code = fragment == null ? "" : fragment.trim();
      return CODE.matcher(code).matches() ? code : "";
    } catch (Exception e) {
      return "";
    }
  }

  /** Value of the walky cookie in a Cookie header string, URL-decoded; "" if absent. */
  static String fromCookies(String header) {
    if (header == null) return "";
    for (String part : header.split(";")) {
      String cookie = part.trim();
      if (!cookie.startsWith("walky=")) continue;
      try {
        return URLDecoder.decode(cookie.substring(6), "UTF-8");
      } catch (Exception e) {
        return "";
      }
    }
    return "";
  }

  /** The part of a code that names the couple's space; a new link keeps it. */
  static String space(String code) {
    int dot = code.indexOf('.');
    return dot < 0 ? code : code.substring(0, dot);
  }
}
