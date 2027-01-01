#!/usr/bin/env python3
"""Copia a base web (app/) para os assets do Android aplicando a camada
Android: viewport responsivo + android.css/android.js. A pasta app/ original
(LG/webOS) nunca é alterada.

Dois ajustes são aplicados SÓ na cópia Android do app.js (com asserção de
que o trecho original existe exatamente uma vez; se a base mudar, o build
para em vez de gerar um APK silenciosamente quebrado):

1. applyScale vira escala 1: o Android usa layout fluido em 100% da
   viewport, sem o palco 1920x1080 escalado da TV. Sem isso, o
   ensureVisible da base dividia a rolagem pela escala da TV (~0,2 no
   celular) e rolava menus/categorias ~5x além do ponto — era o que
   "quebrava" os menus superior/inferior ao voltar.
2. Expõe window.__AuraApp (Screens/Home/Player/Modal/Focus/Sync/...) para
   a camada Android implementar a máquina de estados do botão Voltar e
   para os testes E2E dirigirem o app sem aparelho.
"""
import pathlib
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]          # raiz do repo
SRC = ROOT / "app"
OVERLAY = ROOT / "android" / "web-overlay"
DST = ROOT / "android" / "app" / "src" / "main" / "assets" / "www"

PATCHES = [
    (
        "        if (ui.max_connections) this.row(a, 'Conexões', str(ui.active_cons || 0) + ' em uso de ' + ui.max_connections);",
        "        // Conexões aparecem na consulta atualizável da camada Android.",
    ),
    (
        "var APP_VERSION = '2.0.1';",
        "var APP_VERSION = '2.1.1';",
    ),
    (
        "if (!Player.v.paused) Player.v.pause();",
        "if (!Player.v.paused && !(window.AuraAndroid && AuraAndroid.isPip && AuraAndroid.isPip())) Player.v.pause();",
    ),
    (
        "    var s = Math.min(w / 1920, h / 1080);",
        "    var s = 1; // Android: layout fluido, sem palco escalado (ver sync-web.py)",
    ),
    (
        "  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);",
        "  window.__AuraApp = {Screens: Screens, Home: Home, Detail: Detail, Player: Player,\n"
        "    Settings: Settings, ProfileScreen: ProfileScreen, Modal: Modal, Focus: Focus,\n"
        "    Store: Store, Sync: Sync, ViewerProfiles: ViewerProfiles, Demo: Demo, Xtream: Xtream, Toast: Toast, setCardImg: setCardImg, askExit: askExit, handleKey: handleKey};\n"
        "  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);",
    ),
]


def main() -> int:
    if DST.exists():
        shutil.rmtree(DST)
    DST.mkdir(parents=True)
    (DST / "assets").mkdir()

    shutil.copy2(SRC / "styles.css", DST / "styles.css")
    js = (SRC / "app.js").read_text(encoding="utf-8")
    for old, new in PATCHES:
        if js.count(old) != 1:
            print(f"ERRO: trecho p/ patch Android não encontrado 1x: {old[:60]}...", file=sys.stderr)
            return 1
        js = js.replace(old, new)
    (DST / "app.js").write_text(js, encoding="utf-8")

    for f in (SRC / "assets").iterdir():
        if f.is_file():
            shutil.copy2(f, DST / "assets" / f.name)
    for name in ("android.css", "android.js", "experience.css", "experience.js", "playback-control.js"):
        shutil.copy2(OVERLAY / name, DST / name)

    html = (SRC / "index.html").read_text(encoding="utf-8")
    old_viewport = '<meta name="viewport" content="width=1920, height=1080, initial-scale=1">'
    new_viewport = ('<meta name="viewport" content="width=device-width, initial-scale=1, '
                    'maximum-scale=1, user-scalable=no, viewport-fit=cover">')
    if old_viewport not in html:
        print("ERRO: viewport original não encontrado em app/index.html", file=sys.stderr)
        return 1
    html = html.replace(old_viewport, new_viewport)
    html = html.replace(
        '<link rel="stylesheet" href="styles.css">',
        '<link rel="stylesheet" href="styles.css">\n<link rel="stylesheet" href="android.css">\n<link rel="stylesheet" href="experience.css">')
    html = html.replace(
        '<script src="app.js"></script>',
        '<script src="playback-control.js"></script>\n<script src="experience.js"></script>\n<script src="android.js"></script>\n<script src="app.js"></script>')
    (DST / "index.html").write_text(html, encoding="utf-8")
    print(f"www sincronizado em {DST}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


