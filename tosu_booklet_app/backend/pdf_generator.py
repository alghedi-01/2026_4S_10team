from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
import os


def create_pending_pdf(filepath, company_name, catchphrase, description, contact):
    c = canvas.Canvas(filepath, pagesize=A4)
    width, height = A4
    # Linux（Ubuntu）とWindowsの両方で動くように分岐
    if os.path.exists("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"):
        font_path = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
    else:
        font_path = "C:/Windows/Fonts/meiryo.ttc"
    pdfmetrics.registerFont(TTFont('Meiryo', font_path))

    c.setFont("Meiryo", 20)
    c.drawString(50, height - 60, company_name)
    c.setFont("Meiryo", 12)
    c.setFillColorRGB(0.3, 0.3, 0.3)
    c.drawString(50, height - 90, f"「 {catchphrase} 」")
    c.setStrokeColorRGB(0, 0.33, 0.7)
    c.setLineWidth(2)
    c.line(50, height - 105, width - 50, height - 105)
    c.setFont("Meiryo", 14)
    c.setFillColorRGB(0, 0, 0)
    c.drawString(50, height - 140, "【 企業PR・事業内容 】")

    text_y = height - 170
    for line in description.split('\n'):
        c.drawString(50, text_y, line)
        text_y -= 20

    c.drawString(50, text_y - 20, f"【 お問合せ先 】 {contact}")
    c.setFont("Meiryo", 9)
    c.setFillColorRGB(0.5, 0.5, 0.5)
    c.drawString(50, 40, "鳥栖市 高校生向け企業紹介冊子（承認待ちデータ）")
    c.showPage()
    c.save()
