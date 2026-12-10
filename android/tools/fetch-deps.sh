#!/usr/bin/env bash
# Baixa as dependências do player nativo (Media3/ExoPlayer + AndroidX)
# dos repositórios oficiais (Google Maven / Maven Central) para
# android/.deps (não versionado). Versões fixas = as do app/build.gradle.
set -euo pipefail

ANDROID_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DEPS="$ANDROID_DIR/.deps"
mkdir -p "$DEPS"
GOOGLE="https://dl.google.com/dl/android/maven2"
CENTRAL="https://repo.maven.apache.org/maven2"

fetch() { # fetch <url> <arquivo>
  if [ -s "$DEPS/$2" ]; then return; fi
  echo "baixando $2"
  curl -fsSL --retry 3 -o "$DEPS/$2.tmp" "$1"
  mv "$DEPS/$2.tmp" "$DEPS/$2"
}
gaar() { fetch "$GOOGLE/$(echo "$1" | tr . /)/$2/$3/$2-$3.aar" "$2-$3.aar"; }
gjar() { fetch "$GOOGLE/$(echo "$1" | tr . /)/$2/$3/$2-$3.jar" "$2-$3.jar"; }
cjar() { fetch "$CENTRAL/$(echo "$1" | tr . /)/$2/$3/$2-$3.jar" "$2-$3.jar"; }

# Media3 1.4.1 (player, HLS, DASH, UI/legendas e módulos internos)
for m in media3-exoplayer media3-exoplayer-hls media3-exoplayer-dash media3-ui \
         media3-common media3-container media3-datasource media3-decoder \
         media3-extractor media3-database; do
  gaar androidx.media3 "$m" 1.4.1
done
# AndroidX exigido pelo Media3
gaar androidx.core core 1.8.0
gaar androidx.exifinterface exifinterface 1.3.6
gaar androidx.media media 1.7.0
gaar androidx.recyclerview recyclerview 1.3.0
gaar androidx.annotation annotation-experimental 1.3.1
gaar androidx.lifecycle lifecycle-runtime 2.3.1
gaar androidx.versionedparcelable versionedparcelable 1.1.1
gaar androidx.customview customview 1.0.0
gaar androidx.customview customview-poolingcontainer 1.0.0
gjar androidx.annotation annotation 1.3.0
gjar androidx.collection collection 1.2.0
gjar androidx.concurrent concurrent-futures 1.0.0
gjar androidx.lifecycle lifecycle-common 2.3.1
# Guava (media3-common) + Kotlin stdlib (annotation-experimental)
cjar com.google.guava guava 33.0.0-android
cjar com.google.guava failureaccess 1.0.2
cjar com.google.guava listenablefuture 9999.0-empty-to-avoid-conflict-with-guava
cjar com.google.code.findbugs jsr305 3.0.2
cjar org.checkerframework checker-qual 3.33.0
cjar com.google.errorprone error_prone_annotations 2.21.1
cjar com.google.j2objc j2objc-annotations 2.8
cjar org.jetbrains.kotlin kotlin-stdlib 1.7.10
cjar org.jetbrains annotations 13.0

echo "dependências em $DEPS ($(ls "$DEPS" | wc -l) arquivos)"
