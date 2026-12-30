"""Ajusta o web/ gerado pelo `flutter create`: nome, descrição, cores e ícones do Rookcase."""
import json
import pathlib
import re
import shutil

root = pathlib.Path(__file__).resolve().parent.parent
web = root / "web"
logo = root / "assets" / "icon" / "logo-512.png"

idx = web / "index.html"
html = idx.read_text()
html = re.sub(r"<title>.*?</title>", "<title>Rookcase</title>", html, flags=re.S)
html = re.sub(r'<meta name="description" content="[^"]*">',
              '<meta name="description" content="Sua estante de xadrez: partidas, aberturas e o que cada jogador joga, organizados em pastas.">',
              html)
html = html.replace('content="chess_bookcase"', 'content="Rookcase"')
if 'name="theme-color"' not in html:
    html = html.replace("</head>", '  <meta name="theme-color" content="#161512">\n</head>')
idx.write_text(html)

man = web / "manifest.json"
m = json.loads(man.read_text())
m.update({
    "name": "Rookcase",
    "short_name": "Rookcase",
    "description": "Sua estante de xadrez: partidas, aberturas e o que cada jogador joga, organizados em pastas.",
    "background_color": "#161512",
    "theme_color": "#161512",
    "lang": "pt-BR",
})
man.write_text(json.dumps(m, ensure_ascii=False, indent=2))

for f in ["favicon.png", "icons/Icon-192.png", "icons/Icon-512.png", "icons/Icon-maskable-192.png", "icons/Icon-maskable-512.png"]:
    t = web / f
    if t.exists():
        shutil.copyfile(logo, t)
# volta do login do Lichess: devolve o endereço (com o código) para a janela do app
(web / "oauth.html").write_text("""<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Rookcase</title></head>
<body style="background:#161512;color:#ddd;font-family:sans-serif">
<p>Voltando para o Rookcase…</p>
<script>
  if (window.opener) { window.opener.postMessage(location.href, location.origin); window.close(); }
  else { document.body.innerHTML = '<p>Pode fechar esta janela e voltar para o Rookcase.</p>'; }
</script>
</body></html>
""")
print("web/ ajustado")
