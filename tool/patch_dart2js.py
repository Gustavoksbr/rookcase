"""Só para o build web: o dart2js (JavaScript, usado como reserva quando o navegador não tem
WebAssembly GC) não aceita literais inteiros acima de 2^53. Reescreve cada um como
((alto << 32) | baixo): o mesmo valor de 64 bits no WebAssembly e no celular, e compila em JS.
Aplica no dartchess (cópia baixada pelo pub) e no lib/ do app, só no ambiente do build."""
import json
import pathlib
import re
import sys

root = pathlib.Path(__file__).resolve().parent.parent
cfg = json.loads((root / ".dart_tool" / "package_config.json").read_text())
dirs = [root / "lib"]
for p in cfg["packages"]:
    if p["name"] == "dartchess":
        uri = p["rootUri"]
        base = pathlib.Path(uri[7:] if uri.startswith("file://") else (root / ".dart_tool" / uri).resolve())
        dirs.append(base / p.get("packageUri", "lib/"))

lit = re.compile(r"\b0[xX]([0-9a-fA-F]+)\b")


def fix(m: re.Match) -> str:
    v = int(m.group(1), 16)
    if v < 2**53:
        return m.group(0)
    return f"((0x{v >> 32:08x} << 32) | 0x{v & 0xFFFFFFFF:08x})"


n = 0
for d in dirs:
    for f in pathlib.Path(d).rglob("*.dart"):
        s = f.read_text()
        t = lit.sub(fix, s)
        if t != s:
            f.write_text(t)
            n += 1
print(f"dart2js: {n} arquivo(s) ajustado(s) em {[str(d) for d in dirs]}")

# chessground: a peça arrastada é desenhada no Overlay mais próximo (o da aba), mas com
# posição global; no PC a aba começa depois da navegação lateral e a peça saía deslocada.
# Usa o Overlay da raiz, que começa no canto da tela.
for p in cfg["packages"]:
    if p["name"] == "chessground":
        uri = p["rootUri"]
        base = pathlib.Path(uri[7:] if uri.startswith("file://") else (root / ".dart_tool" / uri).resolve())
        for f in (base / "lib").rglob("*.dart"):
            s = f.read_text()
            t = s.replace("Overlay.of(context, debugRequiredFor: widget)", "Overlay.of(context, rootOverlay: true, debugRequiredFor: widget)")
            if t != s:
                f.write_text(t)
                print(f"chessground: overlay da raiz em {f.name}")
sys.exit(0 if len(dirs) > 1 else 1)
