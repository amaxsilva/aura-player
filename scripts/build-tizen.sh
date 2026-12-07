#!/bin/sh
# Empacota o Aura Player para Samsung Tizen (.wgt) a partir de app/.
#
# Uso:
#   sh scripts/build-tizen.sh [arquivo-de-saida.wgt]
#
# Sem certificado: gera um .wgt NÃO assinado, só para inspeção.
# Ele NÃO instala numa TV Samsung de verdade.
#
# Com certificado: informe o nome do perfil criado no Certificate
# Manager do Tizen Studio pela variável TIZEN_PROFILE e tenha a CLI
# "tizen" no PATH. O pacote sai assinado com esse perfil.
#
#   TIZEN_PROFILE=meu-perfil sh scripts/build-tizen.sh
#
# Nunca coloque certificado, senha ou chave neste repositório: o
# perfil fica só na sua máquina, no Tizen Studio.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
OUT=${1:-"$ROOT/dist/AuraPlayer.wgt"}
case "$OUT" in
  /*) ;;
  *) OUT="$ROOT/$OUT" ;;
esac

STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT INT TERM

# Copia o app e tira o que é só do LG webOS / não vai para a Samsung.
cp -R "$ROOT/app/." "$STAGE/"
rm -f "$STAGE/appinfo.json" "$STAGE/largeIcon.png" "$STAGE"/*.ipk "$STAGE"/*.wgt

mkdir -p "$(dirname -- "$OUT")"
rm -f "$OUT"

if [ -n "${TIZEN_PROFILE:-}" ]; then
  if ! command -v tizen >/dev/null 2>&1; then
    echo "Erro: TIZEN_PROFILE informado, mas a CLI 'tizen' não está no PATH." >&2
    echo "Instale o Tizen Studio e adicione ~/tizen-studio/tools/ide/bin ao PATH." >&2
    exit 1
  fi
  # A CLI assina e gera o .wgt dentro da pasta de staging.
  tizen package -t wgt -s "$TIZEN_PROFILE" -- "$STAGE"
  SIGNED=$(find "$STAGE" -maxdepth 1 -name '*.wgt' | head -n 1)
  if [ -z "$SIGNED" ]; then
    echo "Erro: a CLI tizen não gerou o .wgt assinado." >&2
    exit 1
  fi
  cp "$SIGNED" "$OUT"
  echo "Pacote ASSINADO com o perfil '$TIZEN_PROFILE': $OUT"
else
  if ! command -v zip >/dev/null 2>&1; then
    echo "Erro: o comando 'zip' é necessário para montar o .wgt não assinado." >&2
    exit 1
  fi
  (cd "$STAGE" && zip -qr "$OUT" .)
  echo "Pacote NÃO assinado (só inspeção, não instala na TV): $OUT"
  echo "Para assinar: TIZEN_PROFILE=<perfil-do-certificate-manager> sh scripts/build-tizen.sh"
fi
