#!/usr/bin/env bash
# Gera o APK de teste (debug) do Aura Player sem Gradle:
# aapt2 (recursos/manifesto/assets + R das bibliotecas) + javac + d8
# (dex, multidex) + zipalign + apksigner. O player é o Media3/ExoPlayer
# nativo; as dependências vêm de tools/fetch-deps.sh (Google Maven /
# Maven Central, versões fixas iguais às do app/build.gradle).
#
# Uso:
#   ./build-apk.sh [caminho-do-apk-de-saida]
#
# Requisitos: JDK 17, Android SDK (platform android-34 + build-tools 34),
# Python 3, curl, zip e unzip. Variáveis: JAVA_HOME, ANDROID_HOME.
# Sem elas, tenta ~/workspace/android-toolchain/{jdk,sdk}.
set -euo pipefail

ANDROID_DIR="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:-$ANDROID_DIR/build/Aura_Player_Android_2.0.1_teste_v4.apk}"
BUILD="$ANDROID_DIR/build"
DEPS="$ANDROID_DIR/.deps"
KEYSTORE="$ANDROID_DIR/debug.keystore"

if [ -z "${JAVA_HOME:-}" ]; then
  for c in "$HOME/workspace/android-toolchain/jdk" /usr/lib/jvm/java-17-openjdk-amd64; do
    [ -x "$c/bin/javac" ] && JAVA_HOME="$c" && break
  done
fi
[ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/javac" ] || {
  echo "ERRO: JDK 17 não encontrado. Defina JAVA_HOME." >&2; exit 1; }
export JAVA_HOME PATH="$JAVA_HOME/bin:$PATH"

SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [ -z "$SDK" ]; then
  for c in "$HOME/workspace/android-toolchain/sdk" "$HOME/Android/Sdk" /opt/android-sdk; do
    [ -d "$c/build-tools" ] && SDK="$c" && break
  done
fi
[ -n "$SDK" ] && [ -d "$SDK/build-tools" ] || {
  echo "ERRO: Android SDK não encontrado. Defina ANDROID_HOME." >&2; exit 1; }

BT="$(ls -d "$SDK"/build-tools/*/ | sort -V | tail -1)"; BT="${BT%/}"
ANDROID_JAR="$(ls "$SDK"/platforms/android-*/android.jar | sort -V | tail -1)"
echo "JDK: $JAVA_HOME | SDK: $SDK | BuildTools: $BT"

# --- base web + camada Android nos assets ---
python3 "$ANDROID_DIR/tools/sync-web.py"

# --- dependências Media3/AndroidX ---
bash "$ANDROID_DIR/tools/fetch-deps.sh"

rm -rf "$BUILD"
mkdir -p "$BUILD/res" "$BUILD/classes" "$BUILD/dex" "$BUILD/libs" "$BUILD/gen" "$(dirname "$OUT")"

# Extrai classes.jar e res/ de cada AAR; JARs vão direto para o classpath.
CP="$ANDROID_JAR"
RES_ZIPS=()
EXTRA_PKGS=""
for aar in "$DEPS"/*.aar; do
  name="$(basename "$aar" .aar)"
  dir="$BUILD/libs/$name"
  mkdir -p "$dir"
  (cd "$dir" && unzip -qo "$aar")
  [ -f "$dir/classes.jar" ] && CP="$CP:$dir/classes.jar"
  if [ -d "$dir/res" ]; then
    "$BT/aapt2" compile --dir "$dir/res" -o "$BUILD/res/$name.zip"
    RES_ZIPS+=("$BUILD/res/$name.zip")
  fi
  pkg="$(sed -n 's/.*package="\([^"]*\)".*/\1/p' "$dir/AndroidManifest.xml" 2>/dev/null | head -1)"
  [ -n "$pkg" ] && EXTRA_PKGS="${EXTRA_PKGS:+$EXTRA_PKGS:}$pkg"
done
for jar in "$DEPS"/*.jar; do CP="$CP:$jar"; done

# --- recursos + manifesto + assets (+ R.java do app e das bibliotecas) ---
"$BT/aapt2" compile --dir "$ANDROID_DIR/app/src/main/res" -o "$BUILD/res/app.zip"
"$BT/aapt2" link \
  -o "$BUILD/unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$ANDROID_DIR/app/src/main/AndroidManifest.xml" \
  -A "$ANDROID_DIR/app/src/main/assets" \
  --java "$BUILD/gen" \
  --extra-packages "$EXTRA_PKGS" \
  "$BUILD/res/app.zip" "${RES_ZIPS[@]}"

# --- compilar Java (app + R gerados) e gerar dex ---
find "$ANDROID_DIR/app/src/main/java" "$BUILD/gen" -name '*.java' > "$BUILD/sources.txt"
javac --release 8 -encoding UTF-8 -cp "$CP" -d "$BUILD/classes" @"$BUILD/sources.txt"
# shellcheck disable=SC2046
"$BT/d8" --lib "$ANDROID_JAR" --min-api 21 --output "$BUILD/dex" \
  $(find "$BUILD/classes" -name '*.class') \
  $(for aar in "$DEPS"/*.aar; do echo "$BUILD/libs/$(basename "$aar" .aar)/classes.jar"; done) \
  "$DEPS"/*.jar

# --- montar, alinhar e assinar (debug) ---
cp "$BUILD/unsigned.apk" "$BUILD/with-dex.apk"
(cd "$BUILD/dex" && zip -q "$BUILD/with-dex.apk" classes*.dex)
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
