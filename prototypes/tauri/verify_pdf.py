"""Check and render the actual native WebView2 PDFs in the Lab verification output."""
from pathlib import Path
import sys

out = Path(__file__).resolve().parents[2] / "dist/temp/tauri"
if (out / "pdf/pymupdf").is_dir():
    sys.path.insert(0, str(out / "pdf"))
import pymupdf


def check(name, content):
    with pymupdf.open(out / (name + ".pdf")) as pdf:
        assert len(pdf) >= (2 if name == "multi" else 1)
        text = "".join(page.get_text() for page in pdf)
        for phrase in content:
            assert phrase in text, phrase
        assert "切换模式" not in text and "Alt+Q" not in text
        for i, page in enumerate(pdf):
            assert abs(page.rect.width - 595) < 2 and abs(page.rect.height - 842) < 2
            assert page.get_text().strip()
            page.get_pixmap().save(out / f"{name}-{i+1}.png")
        print(f"{name}: {len(pdf)} A4 pages, {len(text)} extracted characters")


check("sample", ["即时输入校验", "源码输入校验", "图表与公式", "CodeMirror", "greeting", "mc"])
check("multi", ["第1节", "第5节", "末页校验"])
