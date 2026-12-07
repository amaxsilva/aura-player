#!/usr/bin/env python3
"""Gera as imagens limpas da loja LG do Aura Player.

Sem conteúdo de terceiros: apenas a marca, a paleta e composições fiéis
à UI real (app/index.html + app/styles.css) com dados fictícios/neutros.
Requer Pillow. Uso: python3 scripts/gerar-assets-lg.py [pasta-saida]
Saída padrão: docs/loja-lg-assets/
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

BG = (7, 9, 14)
SURFACE = (14, 18, 27)
SURFACE2 = (21, 26, 38)
TEXT = (238, 241, 247)
MUTED = (154, 163, 184)
MINT = (62, 224, 197)
VIOLET = (143, 123, 255)
DARK_ON_MINT = (6, 17, 15)

FONT_DIRS = [
    "/usr/share/fonts/truetype/dejavu",
    "/usr/share/fonts/truetype/noto",
    "/usr/share/fonts",
]


def font(size, bold=False):
    names = (["DejaVuSans-Bold.ttf", "NotoSans-Bold.ttf"] if bold
             else ["DejaVuSans.ttf", "NotoSans-Regular.ttf"])
    for d in FONT_DIRS:
        for n in names:
            p = os.path.join(d, n)
            if os.path.exists(p):
                return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def glow(img, cx, cy, radius, color, alpha=90):
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse([cx - radius, cy - radius, cx + radius, cy + radius],
              fill=color + (alpha,))
    layer = layer.filter(ImageFilter.GaussianBlur(radius // 2))
    img.paste(Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB"),
              (0, 0))


def brand(d, x, y, size):
    f = font(size, bold=True)
    d.text((x, y), "aura", font=f, fill=TEXT)
    w = d.textlength("aura", font=f)
    d.text((x + w, y), ".", font=f, fill=MINT)
    return w + d.textlength(".", font=f)


def mark(d, x, y, s):
    """Quadrado arredondado com gradiente menta->violeta e a letra 'a'."""
    tile = Image.new("RGB", (s, s))
    td = ImageDraw.Draw(tile)
    for i in range(s):
        td.line([(i, 0), (i, s)], fill=lerp(MINT, VIOLET, i / max(s - 1, 1)))
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s - 1, s - 1],
                                           radius=int(s * 0.28), fill=255)
    base = d._image
    base.paste(tile, (x, y), mask)
    f = font(int(s * 0.62), bold=True)
    tw = d.textlength("a", font=f)
    d.text((x + (s - tw) / 2, y + s * 0.10), "a", font=f, fill=(7, 9, 14))


def wrap(d, text, f, max_w):
    lines, cur = [], ""
    for word in text.split():
        trial = (cur + " " + word).strip()
        if d.textlength(trial, font=f) <= max_w or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines


def para(d, x, y, text, f, fill, max_w, leading):
    for line in wrap(d, text, f, max_w):
        d.text((x, y), line, font=f, fill=fill)
        y += leading
    return y


def base_screen():
    img = Image.new("RGB", (1920, 1080), BG)
    glow(img, 380, 300, 520, MINT, 55)
    glow(img, 1500, 880, 560, VIOLET, 55)
    return img


def sidebar(d, active):
    d.rectangle([0, 0, 110, 1080], fill=BG)
    mark(d, 30, 48, 50)
    items = ["Buscar", "Filmes", "Séries", "TV ao vivo", "Favoritos"]
    y = 250
    for name in items:
        color = MINT if name == active else MUTED
        d.ellipse([45, y + 8, 65, y + 28], outline=color, width=4)
        if name == active:
            d.rectangle([0, y, 4, y + 40], fill=MINT)
        y += 92
    d.ellipse([45, 960, 65, 980], outline=MUTED, width=4)


def card(d, x, y, w, h, title, hue, focused=False):
    top = lerp(hue, BG, 0.35)
    bottom = lerp(hue, BG, 0.78)
    for i in range(h):
        d.line([(x, y + i), (x + w, y + i)], fill=lerp(top, bottom, i / h))
    d.rounded_rectangle([x, y, x + w, y + h], radius=12,
                        outline=(255, 255, 255) if focused else None,
                        width=5 if focused else 1)
    f = font(30, bold=True)
    lines = wrap(d, title, f, w - 32)
    ty = y + h // 2 - len(lines) * 20
    for line in lines:
        tw = d.textlength(line, font=f)
        d.text((x + (w - tw) / 2, ty), line, font=f, fill=TEXT)
        ty += 40
    d.text((x, y + h + 12), title, font=font(22), fill=TEXT if focused else MUTED)


def icon_400(out):
    img = Image.new("RGB", (400, 400), BG)
    glow(img, 110, 90, 200, MINT, 70)
    glow(img, 320, 330, 200, VIOLET, 70)
    d = ImageDraw.Draw(img)
    mark(d, 100, 70, 200)
    f = font(64, bold=True)
    w = d.textlength("aura", font=f) + d.textlength(".", font=f)
    brand(d, (400 - w) / 2, 300, 64)
    img.save(os.path.join(out, "icon-400x400.png"))


def splash(out):
    img = base_screen()
    d = ImageDraw.Draw(img)
    mark(d, 860, 330, 200)
    f = font(120, bold=True)
    w = d.textlength("aura", font=f) + d.textlength(".", font=f)
    brand(d, (1920 - w) / 2, 580, 120)
    img.save(os.path.join(out, "splash-1920x1080.png"))


def shot_login(out):
    img = base_screen()
    d = ImageDraw.Draw(img)
    brand(d, 160, 340, 120)
    para(d, 160, 500, "Seus filmes, séries e canais em uma experiência "
                      "feita para a TV.", font(34), MUTED, 720, 48)
    para(d, 160, 640, "O Aura Player é um reprodutor neutro: não fornece "
                      "conteúdo, listas nem assinaturas. Você conecta a "
                      "fonte do seu próprio provedor licenciado.",
         font(26), MUTED, 720, 38)
    d.rounded_rectangle([1080, 160, 1760, 920], radius=28, fill=SURFACE)
    d.text((1140, 216), "Conectar meu serviço", font=font(40, bold=True),
           fill=(255, 255, 255))
    para(d, 1140, 276, "URL, usuário e senha fornecidos por quem vende o "
                       "serviço. Ficam só nesta TV.", font(24), MUTED, 560, 34)
    y = 380
    for label, value in [("URL do serviço", "https://servidor.exemplo"),
                         ("Usuário", "usuario-exemplo"),
                         ("Senha", "••••••••")]:
        d.text((1140, y), label, font=font(22), fill=MUTED)
        d.rounded_rectangle([1140, y + 36, 1700, y + 112], radius=16,
                            fill=SURFACE2,
                            outline=MINT if label == "URL do serviço" else None,
                            width=3)
        d.text((1166, y + 56), value, font=font(30), fill=(255, 255, 255))
        y += 150
    d.rounded_rectangle([1140, y + 10, 1700, y + 82], radius=36, fill=MINT)
    tw = d.textlength("Conectar", font=font(28, bold=True))
    d.text((1140 + (560 - tw) / 2, y + 28), "Conectar",
           font=font(28, bold=True), fill=DARK_ON_MINT)
    img.save(os.path.join(out, "screenshot-01-conectar-1920x1080.png"))


def shot_home(out):
    img = base_screen()
    d = ImageDraw.Draw(img)
    sidebar(d, "Filmes")
    d.text((190, 110), "FILME EXEMPLO", font=font(22, bold=True), fill=MINT)
    d.text((190, 150), "Uma História de Exemplo", font=font(74, bold=True),
           fill=(255, 255, 255))
    d.text((190, 250), "2026  ·  Drama  ·  1h 48min", font=font(26),
           fill=(185, 192, 210))
    para(d, 190, 300, "Sinopse fictícia usada apenas para demonstrar a "
                      "interface do aplicativo, sem conteúdo de terceiros.",
         font(26), (201, 207, 221), 860, 40)
    d.text((190, 560), "Continuar assistindo", font=font(31, bold=True),
            fill=(255, 255, 255))
    titles = ["Filme Exemplo", "Aventura Exemplo", "Comédia Exemplo",
              "Drama Exemplo", "Mistério Exemplo", "Romance Exemplo"]
    hues = [MINT, VIOLET, (255, 180, 84), (84, 160, 255), (255, 107, 125),
            (120, 220, 160)]
    for i, (t, hue) in enumerate(zip(titles, hues)):
        card(d, 190 + i * 282, 630, 250, 330, t, hue, focused=(i == 0))
    img.save(os.path.join(out, "screenshot-02-filmes-1920x1080.png"))


def shot_live(out):
    img = base_screen()
    d = ImageDraw.Draw(img)
    sidebar(d, "TV ao vivo")
    d.rectangle([110, 0, 510, 1080], fill=(11, 14, 22))
    d.rounded_rectangle([138, 46, 482, 122], radius=38, fill=SURFACE2)
    d.text((210, 68), "Buscar", font=font(28), fill=MUTED)
    cats = ["Todos os canais", "Notícias", "Esportes", "Filmes", "Infantil",
            "Documentários"]
    y = 170
    for i, c in enumerate(cats):
        if i == 0:
            d.rounded_rectangle([130, y - 8, 490, y + 52], radius=14,
                                fill=(18, 42, 38))
        d.text((154, y), c, font=font(26, bold=(i == 0)),
               fill=(255, 255, 255) if i == 0 else MUTED)
        y += 76
    d.text((590, 60), "TV ao vivo", font=font(44, bold=True),
           fill=(255, 255, 255))
    d.text((590, 124), "Agora: Jornal Exemplo  ·  Depois: Programa Exemplo",
           font=font(24), fill=MINT)
    names = ["Canal Exemplo 1", "Canal Exemplo 2", "Canal Exemplo 3",
             "Canal Exemplo 4", "Canal Exemplo 5", "Canal Exemplo 6",
             "Canal Exemplo 7", "Canal Exemplo 8"]
    hues = [MINT, VIOLET, (84, 160, 255), (255, 180, 84)] * 2
    for i, (t, hue) in enumerate(zip(names, hues)):
        x = 590 + (i % 4) * 320
        y = 210 + (i // 4) * 330
        card(d, x, y, 290, 220, t, hue, focused=(i == 0))
    img.save(os.path.join(out, "screenshot-03-tv-ao-vivo-1920x1080.png"))


def shot_settings(out):
    img = base_screen()
    d = ImageDraw.Draw(img)
    sidebar(d, "Favoritos")
    d.text((220, 90), "Configurações", font=font(54, bold=True),
           fill=(255, 255, 255))
    rows = [
        ("Plano", "Local (grátis) — tudo fica nesta TV"),
        ("Conta Aura Premium (opcional)", "Sincronizar favoritos e progresso"),
        ("Provedores salvos", "Gerenciar suas fontes conectadas"),
        ("Controle parental", "PIN e categorias ocultas"),
        ("Política de privacidade", "Como seus dados são tratados"),
        ("Versão", "2.0.0"),
    ]
    y = 210
    for i, (title, sub) in enumerate(rows):
        d.rounded_rectangle([220, y, 1700, y + 112], radius=18,
                            fill=(255, 255, 255) if i == 0 else SURFACE)
        d.text((270, y + 18), title, font=font(32, bold=True),
               fill=BG if i == 0 else TEXT)
        d.text((270, y + 62), sub, font=font(24),
               fill=(60, 66, 80) if i == 0 else MUTED)
        y += 136
    img.save(os.path.join(out, "screenshot-04-configuracoes-1920x1080.png"))


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "..", "docs",
        "loja-lg-assets")
    out = os.path.normpath(out)
    os.makedirs(out, exist_ok=True)
    icon_400(out)
    splash(out)
    shot_login(out)
    shot_home(out)
    shot_live(out)
    shot_settings(out)
    for name in sorted(os.listdir(out)):
        if name.endswith(".png"):
            with Image.open(os.path.join(out, name)) as im:
                print(name, im.size, im.format)


if __name__ == "__main__":
    main()
