#!/usr/bin/env bash
# Gera amostras locais (HLS/TS/MP4/MKV/HEVC) e confirma que os parsers do
# Media3 as reconhecem, rodando na JVM. Não prova decodificação de codec
# (isso depende do aparelho); prova formato/container e playlist HLS.
set -euo pipefail
ANDROID_DIR="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

if [ -z "${JAVA_HOME:-}" ]; then
  for c in "$HOME/workspace/android-toolchain/jdk" /usr/lib/jvm/java-17-openjdk-amd64; do
    [ -x "$c/bin/javac" ] && JAVA_HOME="$c" && break
  done
fi
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/workspace/android-toolchain/sdk}}"
ANDROID_JAR="$(ls "$SDK"/platforms/android-*/android.jar | sort -V | tail -1)"

bash "$ANDROID_DIR/tools/fetch-deps.sh" >/dev/null
bash "$ANDROID_DIR/tools/make-samples.sh" "$WORK/samples" >/dev/null

# Extrai classes.jar dos AARs p/ classpath da JVM.
mkdir -p "$WORK/libs"
for aar in "$ANDROID_DIR"/.deps/*.aar; do
  name="$(basename "$aar" .aar)"
  mkdir -p "$WORK/libs/$name"
  (cd "$WORK/libs/$name" && unzip -qo "$aar" classes.jar)
done
CP="$(ls "$WORK"/libs/*/classes.jar "$ANDROID_DIR"/.deps/*.jar "$ANDROID_JAR" | tr '\n' ':')"

# Uri mínima p/ JVM (o android.jar é stub); só o parser HLS a usa aqui.
mkdir -p "$WORK/fake/android/net"
cat > "$WORK/fake/android/net/Uri.java" <<'JAVA'
package android.net;
import java.io.UnsupportedEncodingException;
import java.net.URLDecoder;
import java.util.ArrayList;
import java.util.List;
public class Uri {
  public static final Uri EMPTY = new Uri("");
  private final String s; private Uri(String s) { this.s = s; }
  public static Uri parse(String s) { return new Uri(s); }
  public String toString() { return s; }
  public String getScheme() { int i = s.indexOf(':'); return i < 0 ? null : s.substring(0, i); }
  public String getPath() {
    String p = s; int q = p.indexOf('?'); if (q >= 0) p = p.substring(0, q);
    int h = p.indexOf('#'); if (h >= 0) p = p.substring(0, h); return p;
  }
  public String getLastPathSegment() {
    String p = getPath(); int i = p.lastIndexOf('/');
    return i < 0 ? p : p.substring(i + 1);
  }
  public String getQuery() { int q = s.indexOf('?'); return q < 0 ? null : s.substring(q + 1); }
  public boolean isAbsolute() { return getScheme() != null; }
  public Builder buildUpon() { return new Builder(s); }
  public static class Builder {
    private String s; Builder(String s) { this.s = s; }
    public Builder path(String p) { s = p; return this; }
    public Builder appendPath(String p) { s = s + "/" + p; return this; }
    public Builder scheme(String sc) { return this; }
    public Builder authority(String a) { return this; }
    public Builder query(String q) { return this; }
    public Builder fragment(String f) { return this; }
    public Uri build() { return new Uri(s); }
  }
  public List<String> getPathSegments() {
    List<String> o = new ArrayList<>();
    for (String p : getPath().split("/")) if (!p.isEmpty()) o.add(p);
    return o;
  }
  public static String decode(String s) {
    try { return URLDecoder.decode(s, "UTF-8"); }
    catch (UnsupportedEncodingException e) { return s; }
  }
  public static String encode(String s) { return s; }
  public boolean equals(Object o) { return o instanceof Uri && s.equals(((Uri) o).s); }
  public int hashCode() { return s.hashCode(); }
}
JAVA


# Fakes mínimos p/ JVM das classes Android usadas pelos extratores.
mkdir -p "$WORK/fake/android/util" "$WORK/fake/android/text"
cat > "$WORK/fake/android/util/SparseArray.java" <<'JAVA'
package android.util;
import java.util.TreeMap;
public class SparseArray<E> {
  private final TreeMap<Integer, E> map = new TreeMap<>();
  public SparseArray() {}
  public SparseArray(int capacity) {}
  public E get(int key) { return map.get(key); }
  public E get(int key, E valueIfKeyNotFound) { E v = map.get(key); return v == null ? valueIfKeyNotFound : v; }
  public void put(int key, E value) { map.put(key, value); }
  public void append(int key, E value) { map.put(key, value); }
  public void remove(int key) { map.remove(key); }
  public void delete(int key) { map.remove(key); }
  public void clear() { map.clear(); }
  public int size() { return map.size(); }
  public int keyAt(int index) { return (Integer) map.keySet().toArray()[index]; }
  public E valueAt(int index) { return (E) map.values().toArray()[index]; }
  public int indexOfKey(int key) { int i = 0; for (int k : map.keySet()) { if (k == key) return i; i++; } return -1; }
  public int indexOfValue(E value) { int i = 0; for (E v : map.values()) { if (v == value) return i; i++; } return -1; }
}
JAVA
cat > "$WORK/fake/android/util/SparseBooleanArray.java" <<'JAVA'
package android.util;
import java.util.TreeMap;
public class SparseBooleanArray {
  private final TreeMap<Integer, Boolean> map = new TreeMap<>();
  public SparseBooleanArray() {}
  public SparseBooleanArray(int capacity) {}
  public boolean get(int key) { Boolean v = map.get(key); return v != null && v; }
  public boolean get(int key, boolean valueIfKeyNotFound) { Boolean v = map.get(key); return v == null ? valueIfKeyNotFound : v; }
  public void put(int key, boolean value) { map.put(key, value); }
  public void append(int key, boolean value) { map.put(key, value); }
  public void delete(int key) { map.remove(key); }
  public void removeAt(int index) { map.remove(keyAt(index)); }
  public void clear() { map.clear(); }
  public int size() { return map.size(); }
  public int keyAt(int index) { return (Integer) map.keySet().toArray()[index]; }
  public boolean valueAt(int index) { return (Boolean) map.values().toArray()[index]; }
  public int indexOfKey(int key) { int i = 0; for (int k : map.keySet()) { if (k == key) return i; i++; } return -1; }
}
JAVA
cat > "$WORK/fake/android/util/SparseIntArray.java" <<'JAVA'
package android.util;
import java.util.TreeMap;
public class SparseIntArray {
  private final TreeMap<Integer, Integer> map = new TreeMap<>();
  public SparseIntArray() {}
  public SparseIntArray(int capacity) {}
  public int get(int key) { Integer v = map.get(key); return v == null ? 0 : v; }
  public int get(int key, int valueIfKeyNotFound) { Integer v = map.get(key); return v == null ? valueIfKeyNotFound : v; }
  public void put(int key, int value) { map.put(key, value); }
  public void append(int key, int value) { map.put(key, value); }
  public void delete(int key) { map.remove(key); }
  public void clear() { map.clear(); }
  public int size() { return map.size(); }
  public int keyAt(int index) { return (Integer) map.keySet().toArray()[index]; }
  public int valueAt(int index) { return (Integer) map.values().toArray()[index]; }
  public int indexOfKey(int key) { int i = 0; for (int k : map.keySet()) { if (k == key) return i; i++; } return -1; }
}
JAVA
cat > "$WORK/fake/android/util/Log.java" <<'JAVA'
package android.util;
public final class Log {
  public static final int VERBOSE = 2, DEBUG = 3, INFO = 4, WARN = 5, ERROR = 6;
  public static int v(String t, String m) { return 0; }
  public static int d(String t, String m) { return 0; }
  public static int i(String t, String m) { return 0; }
  public static int w(String t, String m) { return 0; }
  public static int w(String t, String m, Throwable e) { return 0; }
  public static int e(String t, String m) { return 0; }
  public static int e(String t, String m, Throwable e) { return 0; }
  public static String getStackTraceString(Throwable e) { return String.valueOf(e); }
}
JAVA
cat > "$WORK/fake/android/text/TextUtils.java" <<'JAVA'
package android.text;
public class TextUtils {
  public static boolean isEmpty(CharSequence s) { return s == null || s.length() == 0; }
  public static boolean equals(CharSequence a, CharSequence b) {
    if (a == b) return true;
    if (a == null || b == null || a.length() != b.length()) return false;
    return a.toString().equals(b.toString());
  }
}
JAVA

"$JAVA_HOME/bin/javac" -encoding UTF-8 -cp "$CP" -d "$WORK/classes" \
  "$WORK"/fake/android/net/Uri.java "$WORK"/fake/android/util/*.java "$WORK"/fake/android/text/*.java "$ANDROID_DIR/tools/MediaSampleCheck.java"
"$JAVA_HOME/bin/java" -cp "$WORK/classes:$CP" MediaSampleCheck "$WORK/samples"
