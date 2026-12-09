#!/usr/bin/env bash
# Gera o APK de teste (debug) do Aura Player sem Gradle:
# aapt2 (recursos/manifesto/assets) + javac + d8 (dex) + zipalign + apksigner.
#
# Uso:
#   ./build-apk.sh [caminho-do-apk-de-saida]
#
# Requisitos: JDK 17 e Android SDK (platform android-34 + build-tools 34).
# Variáveis aceitas: JAVA_HOME, ANDROID_HOME (ou ANDROID_SDK_ROOT).
# Sem elas, tenta ~/workspace/android-toolchain/{jdk,sdk} e caminhos comuns.
set -euo pipefail

ANDROID_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_DIR="$(dirname "$ANDROID_DIR")"
OUT="${1:-$ANDROID_DIR/build/Aura_Player_Android_2.0.1_teste_v2.apk}"
BUILD="$ANDROID_DIR/build"
KEYSTORE="$ANDROID_DIR/debug.keystore"

# --- localizar JDK ---
if [ -z "${JAVA_HOME:-}" ]; then
  for c in "$HOME/workspace/android-toolchain/jdk" /usr/lib/jvm/java-17-openjdk-amd64; do
    [ -x "$c/bin/javac" ] && JAVA_HOME="$c" && break
  done
fi
[ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/javac" ] || {
  echo "ERRO: JDK 17 não encontrado. Defina JAVA_HOME." >&2; exit 1; }
export JAVA_HOME PATH="$JAVA_HOME/bin:$PATH"

# --- localizar Android SDK ---
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [ -z "$SDK" ]; then
  for c in "$HOME/workspace/android-toolchain/sdk" "$HOME/Android/Sdk" /opt/android-sdk; do
    [ -d "$c/build-tools" ] && SDK="$c" && break
  done
fi
[ -n "$SDK" ] && [ -d "$SDK/build-tools" ] || {
  echo "ERRO: Android SDK não encontrado. Defina ANDROID_HOME." >&2; exit 1; }

BT="$(ls -d "$SDK"/build-tools/*/ | sort -V | tail -1)"
BT="${BT%/}"
ANDROID_JAR="$(ls "$SDK"/platforms/android-*/android.jar | sort -V | tail -1)"
echo "JDK:      $JAVA_HOME"
echo "SDK:      $SDK"
echo "BuildTools: $BT"
echo "android.jar: $ANDROID_JAR"

# --- sincronizar base web + camada Android ---
python3 "$ANDROID_DIR/tools/sync-web.py"

rm -rf "$BUILD"
mkdir -p "$BUILD/res" "$BUILD/classes" "$BUILD/dex" "$(dirname "$OUT")"

# --- recursos + manifesto + assets ---
"$BT/aapt2" compile --dir "$ANDROID_DIR/app/src/main/res" -o "$BUILD/res.zip"
"$BT/aapt2" link \
  -o "$BUILD/unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$ANDROID_DIR/app/src/main/AndroidManifest.xml" \
  -A "$ANDROID_DIR/app/src/main/assets" \
  "$BUILD/res.zip"

# --- compilar Java e gerar dex ---
find "$ANDROID_DIR/app/src/main/java" -name '*.java' > "$BUILD/sources.txt"
javac --release 8 -encoding UTF-8 -cp "$ANDROID_JAR" -d "$BUILD/classes" @"$BUILD/sources.txt"
# shellcheck disable=SC2046
"$BT/d8" --lib "$ANDROID_JAR" --min-api 21 --output "$BUILD/dex" \
  $(find "$BUILD/classes" -name '*.class')

# --- montar, alinhar e assinar (debug) ---
cp "$BUILD/unsigned.apk" "$BUILD/with-dex.apk"
(cd "$BUILD/dex" && zip -q "$BUILD/with-dex.apk" classes.dex)
"$BT/zipalign" -f 4 "$BUILD/with-dex.apk" "$BUILD/aligned.apk"

if [ ! -f "$KEYSTORE" ]; then
  echo "Gerando keystore de debug local (não versionado)..."
  keytool -genkeypair -keystore "$KEYSTORE" -storepass android -keypass android \
    -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Android Debug,O=Aura Player,C=BR" >/dev/null 2>&1
fi
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass pass:android --key-pass pass:android \
  --out "$OUT" "$BUILD/aligned.apk"

echo
echo "APK gerado: $OUT"
"$BT/apksigner" verify --verbose "$OUT" | head -5
"$BT/aapt" dump badging "$OUT" | head -8
ls -lh "$OUT"
sha256sum "$OUT" 2>/dev/null || shasum -a 256 "$OUT"
