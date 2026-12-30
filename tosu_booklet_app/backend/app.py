"""
市内企業紹介デジタル冊子システム - バックエンド (app.py)
- Flask + SQLite + ReportLab + pypdf
- フロントエンド (.a4-sheet) と同一寸法・配色・比率でA4縦1ページのPDFを生成
- 環境変数なしでも起動可能（初回DB作成時に admin / admin123 を自動作成）
"""

from __future__ import annotations

import base64
from datetime import datetime
from functools import wraps
import io
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
from typing import Any
from urllib.parse import quote

from flask import Flask, Response, jsonify, redirect, request, send_file, send_from_directory, session
from pypdf import PdfWriter
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from werkzeug.security import check_password_hash, generate_password_hash

# ==================== パス・定数設定 ====================

BASE_DIR = Path(__file__).resolve().parent
FRONTEND_DIST_DIR = BASE_DIR.parent / "frontend" / "dist"
DB_PATH = BASE_DIR / "booklet_system.db"
PENDING_DIR = BASE_DIR / "pending_requests"
APPROVED_DIR = BASE_DIR / "generated_pdfs"

PENDING_DIR.mkdir(parents=True, exist_ok=True)
APPROVED_DIR.mkdir(parents=True, exist_ok=True)

# PDF描画用のカラーパレット（フロントエンド index.html の .a4-sheet と完全一致）
PRIMARY_COLOR_RGB = (0.059, 0.463, 0.431)     # #0f766e
PRIMARY_DARK_RGB = (0.067, 0.369, 0.349)      # #115e59
PRIMARY_LIGHT_BG_RGB = (0.941, 0.992, 0.980)  # #f0fdfa
BORDER_COLOR_RGB = (0.796, 0.835, 0.882)      # #cbd5e1
SUBTLE_BORDER_RGB = (0.886, 0.910, 0.941)     # #e2e8f0
TABLE_HEAD_BG_RGB = (0.945, 0.961, 0.976)     # #f1f5f9
TABLE_SUBHEAD_BG_RGB = (0.973, 0.980, 0.988)  # #f8fafc
TEXT_DARK_RGB = (0.059, 0.090, 0.165)         # #0f172a
TEXT_BODY_RGB = (0.118, 0.161, 0.231)         # #1e293b
TEXT_MUTED_RGB = (0.392, 0.455, 0.545)        # #64748b

ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get(
        "ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(",")
    if origin.strip()
]

# ==================== Flask初期化 ====================

app = Flask(__name__, static_folder=str(FRONTEND_DIST_DIR), static_url_path="/assets_static")
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["SESSION_COOKIE_SECURE"] = os.environ.get("SESSION_COOKIE_SECURE", "false").lower() == "true"
app.config["MAX_CONTENT_LENGTH"] = 16 * 1024 * 1024  # 16MB上限


@app.after_request
def apply_cors_headers(response: Response) -> Response:
    origin = request.headers.get("Origin")
    if origin and origin in ALLOWED_ORIGINS:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Access-Control-Allow-Credentials"] = "true"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type"
        response.headers["Access-Control-Allow-Methods"] = "GET,POST,PUT,DELETE,OPTIONS"
    return response


# ==================== データベース・設定ヘルパー ====================

def now_str() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M")


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def get_setting(key: str, default: str = "") -> str:
    with get_db() as conn:
        row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
        return str(row["value"]) if row and row["value"] is not None else default


def get_setting_with_meta(key: str) -> tuple[str, str]:
    with get_db() as conn:
        row = conn.execute("SELECT value, updated_at FROM settings WHERE key = ?", (key,)).fetchone()
        if not row:
            return "", ""
        return str(row["value"] or ""), str(row["updated_at"] or "")


def set_setting(key: str, value: str) -> None:
    ts = now_str()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO settings (key, value, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (key, value, ts),
        )
        conn.commit()


def init_db() -> None:
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT,
                updated_at TEXT
            );

            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                login_id TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('admin', 'contributor')),
                company_name TEXT DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS submissions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'pending', 'approved', 'rejected')),
                reject_reason TEXT DEFAULT '',
                company_name TEXT NOT NULL,
                industry_category TEXT DEFAULT 'その他',
                address TEXT DEFAULT '',
                contact TEXT DEFAULT '',
                website_url TEXT DEFAULT '',
                company_info TEXT DEFAULT '',
                photo_data_url TEXT DEFAULT '',
                pr_text TEXT DEFAULT '',
                job_description TEXT DEFAULT '',
                required_skills TEXT DEFAULT '',
                senior_message TEXT DEFAULT '',
                starting_salary TEXT DEFAULT '',
                bonus TEXT DEFAULT '',
                overtime_hours REAL,
                annual_holidays INTEGER,
                paid_leave_days REAL,
                average_tenure REAL,
                recruitment_history_json TEXT DEFAULT '[]',
                pdf_filename TEXT DEFAULT '',
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            """
        )
        # 既存DB向けマイグレーション: website_url / company_info カラムが無ければ追加
        sub_cols = {r["name"] for r in conn.execute("PRAGMA table_info(submissions)").fetchall()}
        if "website_url" not in sub_cols:
            conn.execute("ALTER TABLE submissions ADD COLUMN website_url TEXT DEFAULT ''")
        if "company_info" not in sub_cols:
            conn.execute("ALTER TABLE submissions ADD COLUMN company_info TEXT DEFAULT ''")

        # SECRET_KEY を環境変数またはDBに永続化（再起動してもセッション維持）
        env_secret = os.environ.get("SECRET_KEY", "").strip()
        if env_secret:
            app.secret_key = env_secret
        else:
            row = conn.execute("SELECT value FROM settings WHERE key = 'secret_key'").fetchone()
            if row and row["value"]:
                app.secret_key = str(row["value"])
            else:
                generated_secret = secrets.token_hex(32)
                conn.execute(
                    "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)",
                    ("secret_key", generated_secret, now_str()),
                )
                app.secret_key = generated_secret

        # 初回起動時のみ管理者アカウントを自動作成（デフォルト: admin / admin123）
        admin_count = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'admin'").fetchone()[0]
        if admin_count == 0:
            admin_id = os.environ.get("ADMIN_INITIAL_ID", "admin").strip() or "admin"
            admin_pw = os.environ.get("ADMIN_INITIAL_PASSWORD", "admin123")
            admin_name = os.environ.get("ADMIN_INITIAL_NAME", "市役所 商工振興課")
            conn.execute(
                """
                INSERT INTO users (login_id, password_hash, role, company_name, created_at)
                VALUES (?, ?, 'admin', ?, ?)
                """,
                (admin_id, generate_password_hash(admin_pw), admin_name, now_str()),
            )

        # 任意の閲覧用合言葉初期値（環境変数指定時のみ・未設定なら管理者画面で設定）
        pass_row = conn.execute("SELECT key FROM settings WHERE key = 'viewer_passphrase'").fetchone()
        if not pass_row:
            env_pass = os.environ.get("VIEWER_PASSPHRASE", "").strip()
            conn.execute(
                "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)",
                ("viewer_passphrase", env_pass, now_str() if env_pass else ""),
            )

        # 任意の動作確認用ダミーデータ
        if os.environ.get("SEED_SAMPLE_DATA", "false").lower() == "true":
            sub_count = conn.execute("SELECT COUNT(*) FROM submissions").fetchone()[0]
            if sub_count == 0:
                admin_user = conn.execute("SELECT id FROM users WHERE role = 'admin' LIMIT 1").fetchone()
                if admin_user:
                    sample_history = json.dumps(
                        [
                            {"yearLabel": "2025年卒", "jobOpenings": 5, "applicants": 7, "hired": 5, "turnover": 0},
                            {"yearLabel": "2024年卒", "jobOpenings": 4, "applicants": 6, "hired": 4, "turnover": 0},
                            {"yearLabel": "2023年卒", "jobOpenings": 4, "applicants": 5, "hired": 4, "turnover": 1},
                        ],
                        ensure_ascii=False,
                    )
                    conn.execute(
                        """
                        INSERT INTO submissions (
                            user_id, status, company_name, industry_category, address, contact,
                            pr_text, job_description, required_skills, senior_message,
                            starting_salary, bonus, overtime_hours, annual_holidays,
                            paid_leave_days, average_tenure, recruitment_history_json,
                            pdf_filename, updated_at
                        ) VALUES (?, 'approved', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            admin_user["id"],
                            "株式会社未来テック製作所",
                            "製造・技術・生産",
                            "○○市工業団地1-2-3",
                            "採用担当（TEL: 0942-00-1111）",
                            "創業50年、自動車やロボット向け精密部品を製造しています。充実した研修制度があり、未経験からプロの技術を身につけられます。",
                            "NC旋盤やマシニングセンタを用いた金属部品の加工・品質検査業務。\n・入社3ヶ月は先輩社員がマンツーマン指導\n・図面の読み方から丁寧に習得可能",
                            "・ものづくりに興味がある方\n・チームワークを大切にできる方\n・専門知識は入社後の資格取得支援で習得可能",
                            "高校卒業後に入社して3年目です。最初は緊張しましたが、先輩が優しく教えてくれるので安心して成長できました！（製造部・2024年卒）",
                            "195000",
                            "年2回（計3.5ヶ月分）",
                            12.5,
                            118,
                            13.2,
                            14.8,
                            sample_history,
                            "sample_未来テック製作所.pdf",
                            now_str(),
                        ),
                    )
        conn.commit()


# ==================== ファイル名・PDF生成ユーティリティ ====================

_REGISTERED_JP_FONT: str | None = None


def sanitize_filename(name: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|\s]+', "_", (name or "").strip())
    return cleaned[:60] or "company"


def safe_pdf_download_name(data: dict[str, Any], suffix: str = "紹介シート") -> str:
    base = sanitize_filename(str(data.get("company_name") or "company"))
    return f"{base}_{suffix}.pdf"


def get_japanese_pdf_font() -> str:
    global _REGISTERED_JP_FONT
    if _REGISTERED_JP_FONT:
        return _REGISTERED_JP_FONT

    font_candidates = [
        ("Meiryo", r"C:\Windows\Fonts\meiryo.ttc", 0),
        ("YuGothic", r"C:\Windows\Fonts\YuGothM.ttc", 0),
        ("MSGothic", r"C:\Windows\Fonts\msgothic.ttc", 0),
        ("NotoSansJP", "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", 0),
        ("NotoSansJP", "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc", 0),
        ("IPAGothic", "/usr/share/fonts/truetype/fonts-japanese-gothic.ttf", None),
    ]
    for font_name, font_path, subfont_idx in font_candidates:
        if os.path.exists(font_path):
            try:
                if subfont_idx is not None:
                    pdfmetrics.registerFont(TTFont(font_name, font_path, subfontIndex=subfont_idx))
                else:
                    pdfmetrics.registerFont(TTFont(font_name, font_path))
                _REGISTERED_JP_FONT = font_name
                return _REGISTERED_JP_FONT
            except Exception:
                continue

    pdfmetrics.registerFont(UnicodeCIDFont("HeiseiKakuGo-W5"))
    _REGISTERED_JP_FONT = "HeiseiKakuGo-W5"
    return _REGISTERED_JP_FONT


def _wrap_text_lines(text: str, font_name: str, font_size: float, max_width: float) -> list[str]:
    """改行・箇条書きを保持しつつ、ReportLab実測幅で自動折り返しを行う"""
    raw = str(text or "").strip()
    if not raw:
        return ["―"]

    result: list[str] = []
    for paragraph in raw.splitlines():
        if not paragraph:
            result.append("")
            continue
        current = ""
        for ch in paragraph:
            candidate = current + ch
            if pdfmetrics.stringWidth(candidate, font_name, font_size) <= max_width:
                current = candidate
            else:
                if current:
                    result.append(current)
                current = ch
        if current:
            result.append(current)
    return result or ["―"]


def _draw_section_box(
    c: canvas.Canvas,
    x: float,
    y_top: float,
    w: float,
    h: float,
    title: str,
    body_text: str,
    font_name: str,
) -> None:
    """フロントエンド .a4-box と同一デザインの見出し帯付きテキストボックス"""
    # cqw換算: 1cqw = 2.1mm (A4幅210mm基準)
    header_h = 6.3 * mm
    radius = 1.9 * mm
    c.setStrokeColorRGB(*BORDER_COLOR_RGB)
    c.setLineWidth(0.74)
    c.setFillColorRGB(1, 1, 1)
    c.roundRect(x, y_top - h, w, h, radius, stroke=1, fill=1)

    # 見出し帯背景（上部のみ角丸）
    c.setFillColorRGB(*PRIMARY_LIGHT_BG_RGB)
    c.roundRect(x, y_top - header_h, w, header_h, radius, stroke=0, fill=1)
    c.rect(x, y_top - header_h, w, radius, stroke=0, fill=1)
    c.setStrokeColorRGB(*BORDER_COLOR_RGB)
    c.setLineWidth(0.55)
    c.line(x, y_top - header_h, x + w, y_top - header_h)

    # 左アクセントバー（#0f766e）
    c.setFillColorRGB(*PRIMARY_COLOR_RGB)
    c.roundRect(
        x + 3.36 * mm,
        y_top - header_h + 1.47 * mm,
        1.09 * mm,
        3.36 * mm,
        0.4 * mm,
        stroke=0,
        fill=1,
    )

    c.setFillColorRGB(*PRIMARY_DARK_RGB)
    c.setFont(font_name, 8.9)
    c.drawString(x + 6.2 * mm, y_top - header_h + 2.0 * mm, title)

    pad_x = 3.25 * mm
    pad_y = 2.1 * mm
    max_w = w - pad_x * 2
    avail_h = h - header_h - pad_y * 2

    # 目安字数内はフロントエンド同等(9.1pt)、溢れる場合のみ段階的に縮小
    chosen_size = 9.1
    chosen_lines: list[str] = ["―"]
    for size in (9.1, 8.6, 8.1, 7.6, 7.1, 6.7):
        wrapped = _wrap_text_lines(body_text, font_name, size, max_w)
        leading = size * 1.4
        if len(wrapped) * leading <= avail_h:
            chosen_size = size
            chosen_lines = wrapped
            break
        chosen_size = size
        chosen_lines = wrapped

    leading = chosen_size * 1.4
    max_lines = max(1, int(avail_h // leading))
    c.setFillColorRGB(*TEXT_BODY_RGB)
    c.setFont(font_name, chosen_size)
    ty = y_top - header_h - pad_y - chosen_size * 0.85
    for line in chosen_lines[:max_lines]:
        c.drawString(x + pad_x, ty, line)
        ty -= leading


def generate_company_pdf(data: dict[str, Any], output_path: str | os.PathLike[str] | io.IOBase) -> None:
    """フロントエンド .a4-sheet と同一寸法・配色・比率でA4縦1ページの企業紹介PDFを生成する"""
    if isinstance(output_path, (str, os.PathLike)):
        # ReportLab の Canvas は Path オブジェクトを扱えないため文字列へ変換する
        output_path = os.fspath(output_path)
        parent_dir = os.path.dirname(output_path)
        if parent_dir:
            os.makedirs(parent_dir, exist_ok=True)

    font_name = get_japanese_pdf_font()
    c = canvas.Canvas(output_path, pagesize=A4)
    width, height = A4  # 210mm x 297mm

    # 外枠余白（index.html .a4-sheet: padding 4.0cqw 4.76cqw 3.8cqw）
    margin_x = 10.0 * mm
    margin_top = 8.4 * mm
    margin_bottom = 8.0 * mm
    content_w = width - margin_x * 2  # 190mm
    section_gap = 2.83 * mm           # 1.35cqw

    y = height - margin_top

    # ==================== 1. ヘッダー帯 ====================
    header_h = 14.5 * mm
    comp_name = str(data.get("company_name") or "（企業名未入力）")
    website_url = str(data.get("website_url") or "").strip()

    cat_text = f"業種：{data.get('industry_category') or 'その他'}"
    c.setFont(font_name, 8.8)
    pill_h = 6.9 * mm
    pill_w = min(84 * mm, pdfmetrics.stringWidth(cat_text, font_name, 8.8) + 10.0 * mm)
    c.setFillColorRGB(*PRIMARY_COLOR_RGB)
    c.roundRect(
        width - margin_x - pill_w,
        y - 10.2 * mm,
        pill_w,
        pill_h,
        pill_h / 2,
        stroke=0,
        fill=1,
    )
    c.setFillColorRGB(1, 1, 1)
    c.drawCentredString(width - margin_x - pill_w / 2, y - 7.9 * mm, cat_text)

    # 左側：一番上に企業名、その下にURL
    header_text_max_w = content_w - pill_w - 4.0 * mm
    name_size = 15.5
    for s in (15.5, 14.0, 12.5, 11.0):
        if pdfmetrics.stringWidth(comp_name, font_name, s) <= header_text_max_w:
            name_size = s
            break
    c.setFillColorRGB(*TEXT_DARK_RGB)
    c.setFont(font_name, name_size)
    header_name_line = _wrap_text_lines(comp_name, font_name, name_size, header_text_max_w)[0]
    c.drawString(margin_x, y - 6.6 * mm, header_name_line)

    if website_url:
        c.setFillColorRGB(*TEXT_MUTED_RGB)
        c.setFont(font_name, 8.0)
        url_line = _wrap_text_lines(website_url, font_name, 8.0, header_text_max_w)[0]
        c.drawString(margin_x, y - 11.4 * mm, url_line)

    y -= header_h
    c.setStrokeColorRGB(*PRIMARY_COLOR_RGB)
    c.setLineWidth(1.47)  # 0.7cqw
    c.line(margin_x, y, width - margin_x, y)
    y -= section_gap

    # ==================== 2. 上段：企業情報枠 ＋ 4:3写真 (60mm x 45mm) ====================
    top_h = 45.0 * mm    # 21.43cqw
    photo_w = 60.0 * mm  # 28.57cqw
    top_gap = 3.5 * mm   # 1.67cqw
    info_w = content_w - photo_w - top_gap
    radius = 1.9 * mm

    # 企業情報ボックス
    c.setStrokeColorRGB(*BORDER_COLOR_RGB)
    c.setLineWidth(0.74)
    c.setFillColorRGB(1, 1, 1)
    c.roundRect(margin_x, y - top_h, info_w, top_h, radius, stroke=1, fill=1)

    ih = 6.3 * mm
    c.setFillColorRGB(*PRIMARY_LIGHT_BG_RGB)
    c.roundRect(margin_x, y - ih, info_w, ih, radius, stroke=0, fill=1)
    c.rect(margin_x, y - ih, info_w, radius, stroke=0, fill=1)
    c.setStrokeColorRGB(*BORDER_COLOR_RGB)
    c.setLineWidth(0.55)
    c.line(margin_x, y - ih, margin_x + info_w, y - ih)

    c.setFillColorRGB(*PRIMARY_COLOR_RGB)
    c.roundRect(
        margin_x + 3.36 * mm,
        y - ih + 1.47 * mm,
        1.09 * mm,
        3.36 * mm,
        0.4 * mm,
        stroke=0,
        fill=1,
    )
    c.setFillColorRGB(*PRIMARY_DARK_RGB)
    c.setFont(font_name, 8.9)
    c.drawString(margin_x + 6.2 * mm, y - ih + 2.0 * mm, "企業情報")

    # 企業情報ボックス本文：上部に企業情報テキスト、下部に所在地・連絡先（URLはヘッダーのみ）
    info_pad_x = 3.55 * mm
    info_text_w = info_w - info_pad_x * 2
    comp_info_text = str(data.get("company_info") or "").strip()

    meta_bottom_y = y - top_h + 2.4 * mm
    addr_line = _wrap_text_lines(f"所在地：{data.get('address') or '―'}", font_name, 7.8, info_text_w)[0]
    contact_line = _wrap_text_lines(f"連絡先：{data.get('contact') or '―'}", font_name, 7.8, info_text_w)[0]
    c.setFillColorRGB(*TEXT_BODY_RGB)
    c.setFont(font_name, 7.8)
    c.drawString(margin_x + info_pad_x, meta_bottom_y, contact_line)
    c.drawString(margin_x + info_pad_x, meta_bottom_y + 3.9 * mm, addr_line)

    # 企業情報テキストと下部メタ情報の区切り線
    sep_y = meta_bottom_y + 7.2 * mm
    c.setStrokeColorRGB(*SUBTLE_BORDER_RGB)
    c.setLineWidth(0.5)
    c.line(margin_x + info_pad_x, sep_y, margin_x + info_w - info_pad_x, sep_y)

    # 上部：提出された企業情報テキスト（自動サイズ調整）
    body_top = y - ih - 2.1 * mm
    avail_info_h = body_top - (sep_y + 1.4 * mm)
    if comp_info_text:
        chosen_info_size = 8.4
        chosen_info_lines: list[str] = []
        for s in (8.4, 7.9, 7.4, 7.0, 6.6):
            wrapped = _wrap_text_lines(comp_info_text, font_name, s, info_text_w)
            if len(wrapped) * (s * 1.38) <= avail_info_h:
                chosen_info_size = s
                chosen_info_lines = wrapped
                break
            chosen_info_size = s
            chosen_info_lines = wrapped
        leading = chosen_info_size * 1.38
        max_info_lines = max(1, int(avail_info_h // leading))
        c.setFillColorRGB(*TEXT_BODY_RGB)
        c.setFont(font_name, chosen_info_size)
        ty = body_top - chosen_info_size * 0.85
        for line in chosen_info_lines[:max_info_lines]:
            c.drawString(margin_x + info_pad_x, ty, line)
            ty -= leading
    else:
        c.setFillColorRGB(*TEXT_MUTED_RGB)
        c.setFont(font_name, 8.0)
        c.drawString(margin_x + info_pad_x, body_top - 4.0 * mm, "―")

    # 写真枠（60mm x 45mm 正確な4:3）
    px = margin_x + info_w + top_gap
    c.setFillColorRGB(*TABLE_HEAD_BG_RGB)
    c.setStrokeColorRGB(*BORDER_COLOR_RGB)
    c.setLineWidth(0.74)
    c.roundRect(px, y - top_h, photo_w, top_h, radius, stroke=1, fill=1)

    photo_data_url = str(data.get("photo_data_url") or "")
    drew_photo = False
    if photo_data_url.startswith("data:image/") and "," in photo_data_url:
        try:
            b64_part = photo_data_url.split(",", 1)[1]
            img_bytes = base64.b64decode(b64_part)
            reader = ImageReader(io.BytesIO(img_bytes))
            c.saveState()
            clip_path = c.beginPath()
            clip_path.roundRect(
                px + 0.35 * mm,
                y - top_h + 0.35 * mm,
                photo_w - 0.7 * mm,
                top_h - 0.7 * mm,
                radius,
            )
            c.clipPath(clip_path, stroke=0)
            c.drawImage(
                reader,
                px,
                y - top_h,
                width=photo_w,
                height=top_h,
                preserveAspectRatio=True,
                anchor="c",
                mask="auto",
            )
            c.restoreState()
            drew_photo = True
        except Exception:
            drew_photo = False
    if not drew_photo:
        c.setFillColorRGB(*TEXT_MUTED_RGB)
        c.setFont(font_name, 8.0)
        c.drawCentredString(px + photo_w / 2, y - top_h / 2 + 1.5 * mm, "職場・社員写真")
        c.drawCentredString(px + photo_w / 2, y - top_h / 2 - 2.8 * mm, "(比率 4:3)")

    y -= top_h + section_gap

    # ==================== 3. 中段4セクション（A4余白を使い切る） ====================
    labor_row_h = 8.4 * mm
    labor_total_h = labor_row_h * 3
    hist_row_h = 6.6 * mm
    hist_total_h = hist_row_h * 5
    footnote_h = 4.6 * mm
    mid_gap = 2.6 * mm  # 1.24cqw

    sections_total_avail = (
        y
        - margin_bottom
        - footnote_h
        - hist_total_h
        - section_gap
        - labor_total_h
        - section_gap
        - mid_gap * 3
    )

    # フロントエンドCSSの flex 比率（28 : 44.5 : 44.5 : 33.5）
    section_specs = [
        ("企業PR（会社アピール）", str(data.get("pr_text") or ""), 28.0),
        ("仕事内容", str(data.get("job_description") or ""), 44.5),
        ("求める能力", str(data.get("required_skills") or ""), 44.5),
        ("先輩社員からのメッセージ", str(data.get("senior_message") or ""), 33.5),
    ]
    ratio_sum = sum(r for _, _, r in section_specs)

    for sec_title, sec_body, ratio in section_specs:
        sec_h = sections_total_avail * (ratio / ratio_sum)
        _draw_section_box(c, margin_x, y, content_w, sec_h, sec_title, sec_body, font_name)
        y -= sec_h + mid_gap

    y += mid_gap - section_gap

    # ==================== 4. 下段1：労働条件テーブル（6項目） ====================
    def fmt_salary(val: Any) -> str:
        s = str(val or "").replace(",", "").strip()
        if not s:
            return "―"
        try:
            return f"{int(float(s)):,}円"
        except ValueError:
            return s

    def fmt_val(val: Any, unit: str) -> str:
        if val is None or str(val).strip() == "":
            return "―"
        return f"{val}{unit}"

    labor_rows = [
        ("高卒新卒者総支給額見込み", "※2026年4月採用分【2026年2月末時点】", fmt_salary(data.get("starting_salary")), "賞与(2024年)", str(data.get("bonus") or "―")),
        ("月平均 残業時間(2024年)", "", fmt_val(data.get("overtime_hours"), " 時間"), "年間休日数(2024年)", fmt_val(data.get("annual_holidays"), " 日")),
        ("年平均 有給取得日数(2024年)", "", fmt_val(data.get("paid_leave_days"), " 日"), "平均勤続年数(2024年)", fmt_val(data.get("average_tenure"), " 年")),
    ]
    col_w = [content_w * 0.263, content_w * 0.237, content_w * 0.263, content_w * 0.237]

    c.setLineWidth(0.63)
    c.setStrokeColorRGB(*BORDER_COLOR_RGB)
    for l_lbl, l_note, l_val, r_lbl, r_val in labor_rows:
        cx = margin_x
        c.setFillColorRGB(*TABLE_HEAD_BG_RGB)
        c.rect(cx, y - labor_row_h, col_w[0], labor_row_h, stroke=1, fill=1)
        c.setFillColorRGB(*TEXT_BODY_RGB)
        if l_note:
            c.setFont(font_name, 7.9)
            c.drawString(cx + 2.5 * mm, y - 3.6 * mm, l_lbl)
            c.setFillColorRGB(*TEXT_MUTED_RGB)
            c.setFont(font_name, 6.1)
            c.drawString(cx + 2.5 * mm, y - 6.6 * mm, l_note)
        else:
            c.setFont(font_name, 8.0)
            c.drawString(cx + 2.5 * mm, y - 5.1 * mm, l_lbl)
        cx += col_w[0]

        c.setFillColorRGB(1, 1, 1)
        c.rect(cx, y - labor_row_h, col_w[1], labor_row_h, stroke=1, fill=1)
        c.setFillColorRGB(*TEXT_DARK_RGB)
        c.setFont(font_name, 9.6 if l_note else 8.1)
        c.drawString(cx + 2.5 * mm, y - 5.1 * mm, l_val)
        cx += col_w[1]

        c.setFillColorRGB(*TABLE_HEAD_BG_RGB)
        c.rect(cx, y - labor_row_h, col_w[2], labor_row_h, stroke=1, fill=1)
        c.setFillColorRGB(*TEXT_BODY_RGB)
        c.setFont(font_name, 8.0)
        c.drawString(cx + 2.5 * mm, y - 5.1 * mm, r_lbl)
        cx += col_w[2]

        c.setFillColorRGB(1, 1, 1)
        c.rect(cx, y - labor_row_h, col_w[3], labor_row_h, stroke=1, fill=1)
        c.setFillColorRGB(*TEXT_DARK_RGB)
        c.setFont(font_name, 8.1)
        c.drawString(cx + 2.5 * mm, y - 5.1 * mm, r_val)
        y -= labor_row_h

    y -= section_gap

    # ==================== 5. 下段2：採用・定着実績テーブル ====================
    raw_hist = data.get("recruitment_history") or data.get("recruitment_history_json") or "[]"
    try:
        hist = json.loads(raw_hist) if isinstance(raw_hist, str) else raw_hist
    except Exception:
        hist = []
    if not isinstance(hist, list):
        hist = []
    while len(hist) < 3:
        hist.append({})

    h_cols = [content_w * 0.25, content_w * 0.25, content_w * 0.25, content_w * 0.25]
    headers = ["項目", "2025年卒", "2024年卒", "2023年卒"]

    cx = margin_x
    for i, text in enumerate(headers):
        c.setFillColorRGB(*TABLE_HEAD_BG_RGB)
        c.rect(cx, y - hist_row_h, h_cols[i], hist_row_h, stroke=1, fill=1)
        c.setFillColorRGB(*TEXT_BODY_RGB)
        c.setFont(font_name, 8.1)
        if i == 0:
            c.drawString(cx + 2.3 * mm, y - 4.3 * mm, text)
        else:
            c.drawCentredString(cx + h_cols[i] / 2, y - 4.3 * mm, text)
        cx += h_cols[i]
    y -= hist_row_h

    hist_rows = [
        ("jobOpenings", "求人数"),
        ("applicants", "応募者数※"),
        ("hired", "採用者数※"),
        ("turnover", "離職者数"),
    ]
    for key, label in hist_rows:
        cx = margin_x
        c.setFillColorRGB(*TABLE_SUBHEAD_BG_RGB)
        c.rect(cx, y - hist_row_h, h_cols[0], hist_row_h, stroke=1, fill=1)
        c.setFillColorRGB(*TEXT_BODY_RGB)
        c.setFont(font_name, 8.1)
        c.drawString(cx + 2.3 * mm, y - 4.3 * mm, label)
        cx += h_cols[0]
        for idx in range(3):
            val = hist[idx].get(key) if isinstance(hist[idx], dict) else None
            c.setFillColorRGB(1, 1, 1)
            c.rect(cx, y - hist_row_h, h_cols[idx + 1], hist_row_h, stroke=1, fill=1)
            c.setFillColorRGB(*TEXT_DARK_RGB)
            c.setFont(font_name, 8.1)
            c.drawCentredString(cx + h_cols[idx + 1] / 2, y - 4.3 * mm, fmt_val(val, " 人"))
            cx += h_cols[idx + 1]
        y -= hist_row_h

    c.setFillColorRGB(*TEXT_MUTED_RGB)
    c.setFont(font_name, 7.0)
    c.drawRightString(width - margin_x, y - 3.2 * mm, "※高卒程度の人数")

    c.showPage()
    c.save()


def _pdf_path_for(status: str, filename: str) -> Path | None:
    if not filename:
        return None
    if status == "approved":
        return APPROVED_DIR / filename
    if status == "pending":
        return PENDING_DIR / filename
    return None


def _remove_submission_pdf_files(filename: str) -> None:
    if not filename:
        return
    for folder in (PENDING_DIR, APPROVED_DIR):
        target = folder / filename
        if target.exists():
            try:
                target.unlink()
            except OSError:
                pass


def _serialize_submission(row: sqlite3.Row, include_author: bool = False) -> dict[str, Any]:
    d = dict(row)
    raw_hist = d.pop("recruitment_history_json", "[]")
    try:
        hist = json.loads(raw_hist) if isinstance(raw_hist, str) else raw_hist
    except Exception:
        hist = []
    if not isinstance(hist, list):
        hist = []
    defaults = [
        {"yearLabel": "2025年卒", "jobOpenings": None, "applicants": None, "hired": None, "turnover": None},
        {"yearLabel": "2024年卒", "jobOpenings": None, "applicants": None, "hired": None, "turnover": None},
        {"yearLabel": "2023年卒", "jobOpenings": None, "applicants": None, "hired": None, "turnover": None},
    ]
    for i in range(3):
        if i < len(hist) and isinstance(hist[i], dict):
            defaults[i].update(hist[i])
    d["recruitment_history"] = defaults
    if not include_author:
        d.pop("author_login_id", None)
    return d


def _parse_optional_float(val: Any) -> float | None:
    if val is None or str(val).strip() == "":
        return None
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def _parse_optional_int(val: Any) -> int | None:
    if val is None or str(val).strip() == "":
        return None
    try:
        return int(float(val))
    except (TypeError, ValueError):
        return None


def _extract_submission_fields(payload: dict[str, Any]) -> dict[str, Any]:
    hist = payload.get("recruitment_history")
    if isinstance(hist, list):
        hist_json = json.dumps(hist[:3], ensure_ascii=False)
    else:
        hist_json = json.dumps([], ensure_ascii=False)

    return {
        "company_name": str(payload.get("company_name") or "").strip(),
        "industry_category": str(payload.get("industry_category") or "その他").strip(),
        "address": str(payload.get("address") or "").strip(),
        "contact": str(payload.get("contact") or "").strip(),
        "website_url": str(payload.get("website_url") or "").strip(),
        "company_info": str(payload.get("company_info") or ""),
        "photo_data_url": str(payload.get("photo_data_url") or ""),
        "pr_text": str(payload.get("pr_text") or ""),
        "job_description": str(payload.get("job_description") or ""),
        "required_skills": str(payload.get("required_skills") or ""),
        "senior_message": str(payload.get("senior_message") or ""),
        "starting_salary": str(payload.get("starting_salary") or "").strip(),
        "bonus": str(payload.get("bonus") or "").strip(),
        "overtime_hours": _parse_optional_float(payload.get("overtime_hours")),
        "annual_holidays": _parse_optional_int(payload.get("annual_holidays")),
        "paid_leave_days": _parse_optional_float(payload.get("paid_leave_days")),
        "average_tenure": _parse_optional_float(payload.get("average_tenure")),
        "recruitment_history_json": hist_json,
    }


def _send_pdf_response(buf: io.BytesIO, filename: str, download: bool) -> Response:
    buf.seek(0)
    resp = send_file(
        buf,
        mimetype="application/pdf",
        as_attachment=download,
        download_name=filename,
    )
    quoted = quote(filename)
    disposition = "attachment" if download else "inline"
    resp.headers["Content-Disposition"] = f"{disposition}; filename*=UTF-8''{quoted}"
    return resp


# ==================== 認証ヘルパー・デコレータ ====================

def _get_valid_session_user() -> dict[str, Any] | None:
    uid = session.get("user_id")
    if not uid:
        return None
    with get_db() as conn:
        row = conn.execute(
            "SELECT id, login_id, role, company_name FROM users WHERE id = ?",
            (uid,),
        ).fetchone()
    if not row:
        session.clear()
        return None
    return dict(row)


def _is_viewer_authenticated() -> bool:
    if not session.get("viewer_auth"):
        return False
    current_pass = get_setting("viewer_passphrase", "")
    if not current_pass:
        return False
    return session.get("viewer_passphrase_snapshot") == current_pass


def api_login_required(role: str | None = None):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            user = _get_valid_session_user()
            if not user:
                return jsonify({"status": "error", "message": "ログインが必要です"}), 401
            if role and user["role"] != role:
                return jsonify({"status": "error", "message": "この操作を行う権限がありません"}), 403
            return fn(*args, **kwargs)
        return wrapper
    return decorator


def api_viewer_or_user_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if _get_valid_session_user() or _is_viewer_authenticated():
            return fn(*args, **kwargs)
        return jsonify({"status": "error", "message": "閲覧認証が必要です"}), 401
    return wrapper


# ==================== 認証API ====================

@app.route("/api/auth/me", methods=["GET"])
def api_auth_me():
    user = _get_valid_session_user()
    current_pass = get_setting("viewer_passphrase", "")
    return jsonify(
        {
            "authenticated": bool(user),
            "viewer_authenticated": _is_viewer_authenticated(),
            "viewer_passphrase_configured": bool(current_pass),
            "role": user["role"] if user else None,
            "user": (
                {
                    "id": user["id"],
                    "login_id": user["login_id"],
                    "company_name": user["company_name"],
                }
                if user
                else None
            ),
        }
    )


@app.route("/api/auth/login", methods=["POST"])
def api_login():
    data = request.get_json(silent=True) or {}
    login_id = str(data.get("login_id") or "").strip()
    password = str(data.get("password") or "")

    with get_db() as conn:
        row = conn.execute(
            "SELECT id, login_id, password_hash, role, company_name FROM users WHERE login_id = ?",
            (login_id,),
        ).fetchone()

    if not row or not check_password_hash(row["password_hash"], password):
        return jsonify({"status": "error", "message": "ログインIDまたはパスワードが正しくありません"}), 401

    session["user_id"] = row["id"]
    redirect_to = "/admin" if row["role"] == "admin" else "/post"
    return jsonify({"status": "success", "redirect_to": redirect_to})


@app.route("/api/auth/viewer-login", methods=["POST"])
def api_viewer_login():
    data = request.get_json(silent=True) or {}
    input_pass = str(data.get("passphrase") or "").strip()
    current_pass = get_setting("viewer_passphrase", "")

    if not current_pass:
        return jsonify({"status": "error", "message": "現在、閲覧用の合言葉が設定されていません"}), 403
    if input_pass != current_pass:
        return jsonify({"status": "error", "message": "合言葉が正しくありません"}), 401

    session["viewer_auth"] = True
    session["viewer_passphrase_snapshot"] = current_pass
    return jsonify({"status": "success"})


@app.route("/api/auth/logout", methods=["POST"])
def api_logout():
    session.clear()
    return jsonify({"status": "success"})


# ==================== 公開・投稿者API ====================

@app.route("/api/submissions/approved", methods=["GET"])
@api_viewer_or_user_required
def api_get_approved_submissions():
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM submissions WHERE status = 'approved' ORDER BY updated_at DESC, id DESC"
        ).fetchall()
    return jsonify({"items": [_serialize_submission(r) for r in rows]})


@app.route("/api/contributor/submissions", methods=["GET"])
@api_login_required(role="contributor")
def api_contributor_list():
    user = _get_valid_session_user()
    assert user is not None
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM submissions WHERE user_id = ? ORDER BY updated_at DESC, id DESC",
            (user["id"],),
        ).fetchall()
    return jsonify({"items": [_serialize_submission(r) for r in rows]})


@app.route("/api/contributor/submissions", methods=["POST"])
@api_login_required(role="contributor")
def api_contributor_save():
    user = _get_valid_session_user()
    assert user is not None
    payload = request.get_json(silent=True) or {}
    action = payload.get("action", "draft")
    new_status = "pending" if action == "submit" else "draft"

    fields = _extract_submission_fields(payload)
    if not fields["company_name"]:
        return jsonify({"status": "error", "message": "企業名を入力してください"}), 400

    sub_id = payload.get("id")
    ts = now_str()

    with get_db() as conn:
        if sub_id:
            existing = conn.execute(
                "SELECT * FROM submissions WHERE id = ? AND user_id = ?",
                (sub_id, user["id"]),
            ).fetchone()
            if not existing:
                return jsonify({"status": "error", "message": "対象の投稿が見つかりません"}), 404

            old_filename = str(existing["pdf_filename"] or "")
            new_filename = f"{sub_id}_{sanitize_filename(fields['company_name'])}.pdf"
            conn.execute(
                """
                UPDATE submissions
                SET status = ?, reject_reason = '', company_name = ?, industry_category = ?,
                    address = ?, contact = ?, website_url = ?, company_info = ?, photo_data_url = ?, pr_text = ?,
                    job_description = ?, required_skills = ?, senior_message = ?,
                    starting_salary = ?, bonus = ?, overtime_hours = ?, annual_holidays = ?,
                    paid_leave_days = ?, average_tenure = ?, recruitment_history_json = ?,
                    pdf_filename = ?, updated_at = ?
                WHERE id = ? AND user_id = ?
                """,
                (
                    new_status,
                    fields["company_name"],
                    fields["industry_category"],
                    fields["address"],
                    fields["contact"],
                    fields["website_url"],
                    fields["company_info"],
                    fields["photo_data_url"],
                    fields["pr_text"],
                    fields["job_description"],
                    fields["required_skills"],
                    fields["senior_message"],
                    fields["starting_salary"],
                    fields["bonus"],
                    fields["overtime_hours"],
                    fields["annual_holidays"],
                    fields["paid_leave_days"],
                    fields["average_tenure"],
                    fields["recruitment_history_json"],
                    new_filename,
                    ts,
                    sub_id,
                    user["id"],
                ),
            )
            conn.commit()
            _remove_submission_pdf_files(old_filename)
            saved_id = int(sub_id)
        else:
            cur = conn.execute(
                """
                INSERT INTO submissions (
                    user_id, status, reject_reason, company_name, industry_category,
                    address, contact, website_url, company_info, photo_data_url, pr_text, job_description,
                    required_skills, senior_message, starting_salary, bonus,
                    overtime_hours, annual_holidays, paid_leave_days, average_tenure,
                    recruitment_history_json, pdf_filename, updated_at
                ) VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)
                """,
                (
                    user["id"],
                    new_status,
                    fields["company_name"],
                    fields["industry_category"],
                    fields["address"],
                    fields["contact"],
                    fields["website_url"],
                    fields["company_info"],
                    fields["photo_data_url"],
                    fields["pr_text"],
                    fields["job_description"],
                    fields["required_skills"],
                    fields["senior_message"],
                    fields["starting_salary"],
                    fields["bonus"],
                    fields["overtime_hours"],
                    fields["annual_holidays"],
                    fields["paid_leave_days"],
                    fields["average_tenure"],
                    fields["recruitment_history_json"],
                    ts,
                ),
            )
            saved_id = int(cur.lastrowid)
            new_filename = f"{saved_id}_{sanitize_filename(fields['company_name'])}.pdf"
            conn.execute("UPDATE submissions SET pdf_filename = ? WHERE id = ?", (new_filename, saved_id))
            conn.commit()

    if new_status == "pending":
        try:
            generate_company_pdf(fields, PENDING_DIR / new_filename)
        except Exception as exc:
            app.logger.exception("Failed to generate pending PDF: %s", exc)
            return jsonify({"status": "error", "message": "提出データの保存は完了しましたが、PDF生成に失敗しました"}), 500
        msg = "管理者へ提出しました（承認待ち）"
    else:
        msg = "下書きを保存しました"

    return jsonify({"status": "success", "id": saved_id, "message": msg})


# ==================== 管理者API ====================

@app.route("/api/admin/submissions", methods=["GET"])
@api_login_required(role="admin")
def api_admin_list_submissions():
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT s.*, u.login_id AS author_login_id
            FROM submissions s
            LEFT JOIN users u ON s.user_id = u.id
            WHERE s.status != 'draft'
            ORDER BY
                CASE s.status WHEN 'pending' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END,
                s.updated_at DESC,
                s.id DESC
            """
        ).fetchall()
    return jsonify({"items": [_serialize_submission(r, include_author=True) for r in rows]})


@app.route("/api/admin/submissions/<int:sub_id>", methods=["PUT"])
@api_login_required(role="admin")
def api_admin_update_submission(sub_id: int):
    payload = request.get_json(silent=True) or {}
    fields = _extract_submission_fields(payload)
    if not fields["company_name"]:
        return jsonify({"status": "error", "message": "企業名を入力してください"}), 400

    with get_db() as conn:
        existing = conn.execute("SELECT * FROM submissions WHERE id = ?", (sub_id,)).fetchone()
        if not existing:
            return jsonify({"status": "error", "message": "対象の提出データが見つかりません"}), 404

        old_filename = str(existing["pdf_filename"] or "")
        status = str(existing["status"])
        new_filename = f"{sub_id}_{sanitize_filename(fields['company_name'])}.pdf"
        conn.execute(
            """
            UPDATE submissions
            SET company_name = ?, industry_category = ?, address = ?, contact = ?,
                website_url = ?, company_info = ?, photo_data_url = ?, pr_text = ?, job_description = ?,
                required_skills = ?, senior_message = ?, starting_salary = ?, bonus = ?,
                overtime_hours = ?, annual_holidays = ?, paid_leave_days = ?, average_tenure = ?,
                recruitment_history_json = ?, pdf_filename = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                fields["company_name"],
                fields["industry_category"],
                fields["address"],
                fields["contact"],
                fields["website_url"],
                fields["company_info"],
                fields["photo_data_url"],
                fields["pr_text"],
                fields["job_description"],
                fields["required_skills"],
                fields["senior_message"],
                fields["starting_salary"],
                fields["bonus"],
                fields["overtime_hours"],
                fields["annual_holidays"],
                fields["paid_leave_days"],
                fields["average_tenure"],
                fields["recruitment_history_json"],
                new_filename,
                now_str(),
                sub_id,
            ),
        )
        conn.commit()

    _remove_submission_pdf_files(old_filename)
    dest = _pdf_path_for(status, new_filename)
    if dest:
        generate_company_pdf(fields, dest)

    return jsonify({"status": "success", "message": "管理者として変更内容を保存し、PDFを更新しました"})


@app.route("/api/admin/submissions/<int:sub_id>/approve", methods=["POST"])
@api_login_required(role="admin")
def api_admin_approve_submission(sub_id: int):
    with get_db() as conn:
        row = conn.execute("SELECT * FROM submissions WHERE id = ?", (sub_id,)).fetchone()
        if not row:
            return jsonify({"status": "error", "message": "対象データが見つかりません"}), 404
        row_dict = dict(row)
        old_filename = str(row_dict.get("pdf_filename") or "")
        new_filename = old_filename or f"{sub_id}_{sanitize_filename(row_dict.get('company_name', 'company'))}.pdf"
        conn.execute(
            "UPDATE submissions SET status = 'approved', reject_reason = '', pdf_filename = ?, updated_at = ? WHERE id = ?",
            (new_filename, now_str(), sub_id),
        )
        conn.commit()

    _remove_submission_pdf_files(old_filename)
    generate_company_pdf(row_dict, APPROVED_DIR / new_filename)
    return jsonify({"status": "success", "message": "承認して一般公開しました"})


@app.route("/api/admin/submissions/<int:sub_id>/reject", methods=["POST"])
@api_login_required(role="admin")
def api_admin_reject_submission(sub_id: int):
    payload = request.get_json(silent=True) or {}
    reason = str(payload.get("reason") or "").strip()

    with get_db() as conn:
        row = conn.execute("SELECT pdf_filename FROM submissions WHERE id = ?", (sub_id,)).fetchone()
        if not row:
            return jsonify({"status": "error", "message": "対象データが見つかりません"}), 404
        old_filename = str(row["pdf_filename"] or "")
        conn.execute(
            "UPDATE submissions SET status = 'rejected', reject_reason = ?, updated_at = ? WHERE id = ?",
            (reason, now_str(), sub_id),
        )
        conn.commit()

    _remove_submission_pdf_files(old_filename)
    return jsonify({"status": "success", "message": "差し戻し（拒否）処理が完了しました"})


# ==================== 管理者API：アカウント・合言葉管理 ====================

@app.route("/api/admin/settings/viewer-passphrase", methods=["GET"])
@api_login_required(role="admin")
def api_admin_get_viewer_passphrase():
    val, updated_at = get_setting_with_meta("viewer_passphrase")
    return jsonify({"passphrase": val, "updated_at": updated_at})


@app.route("/api/admin/settings/viewer-passphrase", methods=["PUT"])
@api_login_required(role="admin")
def api_admin_set_viewer_passphrase():
    payload = request.get_json(silent=True) or {}
    new_pass = str(payload.get("passphrase") or "").strip()
    set_setting("viewer_passphrase", new_pass)
    if new_pass:
        msg = "一般閲覧用の合言葉を保存しました（以前の閲覧認証は無効化されます）"
    else:
        msg = "合言葉をクリアし、一般閲覧を一時停止しました"
    return jsonify({"status": "success", "passphrase": new_pass, "message": msg})


@app.route("/api/admin/users", methods=["GET"])
@api_login_required(role="admin")
def api_admin_list_users():
    with get_db() as conn:
        rows = conn.execute(
            "SELECT id, login_id, role, company_name, created_at FROM users ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, id ASC"
        ).fetchall()
    return jsonify({"users": [dict(r) for r in rows]})


@app.route("/api/admin/users", methods=["POST"])
@api_login_required(role="admin")
def api_admin_create_user():
    payload = request.get_json(silent=True) or {}
    login_id = str(payload.get("login_id") or "").strip()
    password = str(payload.get("password") or "")
    company_name = str(payload.get("company_name") or "").strip()

    if not login_id:
        return jsonify({"status": "error", "message": "ログインIDを入力してください"}), 400
    if len(password) < 4:
        return jsonify({"status": "error", "message": "パスワードは4文字以上で入力してください"}), 400

    try:
        with get_db() as conn:
            conn.execute(
                """
                INSERT INTO users (login_id, password_hash, role, company_name, created_at)
                VALUES (?, ?, 'contributor', ?, ?)
                """,
                (login_id, generate_password_hash(password), company_name, now_str()),
            )
            conn.commit()
    except sqlite3.IntegrityError:
        return jsonify({"status": "error", "message": "そのログインIDはすでに使われています"}), 409

    return jsonify({"status": "success", "message": f"アカウント「{login_id}」を発行しました"})


@app.route("/api/admin/users/<int:user_id>", methods=["PUT"])
@api_login_required(role="admin")
def api_admin_update_user(user_id: int):
    current_user = _get_valid_session_user()
    assert current_user is not None
    payload = request.get_json(silent=True) or {}
    login_id = str(payload.get("login_id") or "").strip()
    company_name = str(payload.get("company_name") or "").strip()
    new_password = str(payload.get("new_password") or "")

    if not login_id:
        return jsonify({"status": "error", "message": "ログインIDを入力してください"}), 400
    if new_password and len(new_password) < 4:
        return jsonify({"status": "error", "message": "パスワードは4文字以上で入力してください"}), 400

    try:
        with get_db() as conn:
            existing = conn.execute("SELECT id FROM users WHERE id = ?", (user_id,)).fetchone()
            if not existing:
                return jsonify({"status": "error", "message": "対象アカウントが見つかりません"}), 404

            if new_password:
                conn.execute(
                    "UPDATE users SET login_id = ?, company_name = ?, password_hash = ? WHERE id = ?",
                    (login_id, company_name, generate_password_hash(new_password), user_id),
                )
            else:
                conn.execute(
                    "UPDATE users SET login_id = ?, company_name = ? WHERE id = ?",
                    (login_id, company_name, user_id),
                )
            conn.commit()
    except sqlite3.IntegrityError:
        return jsonify({"status": "error", "message": "そのログインIDはすでに使われています"}), 409

    return jsonify(
        {
            "status": "success",
            "message": f"アカウント「{login_id}」を更新しました",
            "updated_self": current_user["id"] == user_id,
            "login_id": login_id,
            "company_name": company_name,
        }
    )


@app.route("/api/admin/users/<int:user_id>", methods=["DELETE"])
@api_login_required(role="admin")
def api_admin_delete_user(user_id: int):
    current_user = _get_valid_session_user()
    assert current_user is not None

    with get_db() as conn:
        target = conn.execute("SELECT id, login_id, role FROM users WHERE id = ?", (user_id,)).fetchone()
        if not target:
            return jsonify({"status": "error", "message": "対象アカウントが見つかりません"}), 404
        if target["role"] == "admin" or target["id"] == current_user["id"]:
            return jsonify({"status": "error", "message": "管理者アカウントは削除できません"}), 400

        pdf_rows = conn.execute("SELECT pdf_filename FROM submissions WHERE user_id = ?", (user_id,)).fetchall()
        conn.execute("DELETE FROM submissions WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        conn.commit()

    for r in pdf_rows:
        _remove_submission_pdf_files(str(r["pdf_filename"] or ""))

    return jsonify({"status": "success", "message": f"アカウント「{target['login_id']}」を削除しました"})


# ==================== PDF生成・配信・結合API ====================

@app.route("/api/pdf/preview", methods=["POST"])
@api_login_required()
def preview_unsaved_pdf():
    payload = request.get_json(silent=True) or {}
    download = request.args.get("download") == "1"
    try:
        buf = io.BytesIO()
        generate_company_pdf(payload, buf)
        filename = safe_pdf_download_name(payload, suffix="プレビュー")
        return _send_pdf_response(buf, filename, download)
    except Exception as exc:
        app.logger.exception("Failed to generate preview PDF: %s", exc)
        return jsonify({"status": "error", "message": "プレビューPDFの生成に失敗しました"}), 500


@app.route("/api/submissions/<int:sub_id>/pdf", methods=["GET"])
@api_viewer_or_user_required
def get_submission_pdf(sub_id: int):
    with get_db() as conn:
        row = conn.execute("SELECT * FROM submissions WHERE id = ?", (sub_id,)).fetchone()
    if not row:
        return jsonify({"status": "error", "message": "対象の企業データが見つかりません"}), 404

    row_dict = dict(row)
    status = str(row_dict.get("status") or "")
    user = _get_valid_session_user()

    if status != "approved":
        if not user:
            return jsonify({"status": "error", "message": "このPDFを閲覧する権限がありません"}), 403
        is_owner = user["id"] == row_dict.get("user_id")
        is_admin = user["role"] == "admin"
        if status == "draft" and not is_owner:
            return jsonify({"status": "error", "message": "下書きPDFは作成者本人のみ閲覧できます"}), 403
        if status in ("pending", "rejected") and not (is_owner or is_admin):
            return jsonify({"status": "error", "message": "このPDFを閲覧する権限がありません"}), 403

    download = request.args.get("download") == "1"
    download_name = safe_pdf_download_name(row_dict, suffix="紹介シート")

    buf = io.BytesIO()
    generate_company_pdf(row_dict, buf)
    return _send_pdf_response(buf, download_name, download)


@app.route("/api/pdf/bundle", methods=["GET"])
@api_viewer_or_user_required
def bundle_approved_pdfs():
    category = str(request.args.get("category") or "ALL").strip()
    download = request.args.get("download") == "1"

    with get_db() as conn:
        if category and category != "ALL":
            rows = conn.execute(
                "SELECT * FROM submissions WHERE status = 'approved' AND industry_category = ? ORDER BY company_name ASC, id ASC",
                (category,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM submissions WHERE status = 'approved' ORDER BY industry_category ASC, company_name ASC, id ASC"
            ).fetchall()

    if not rows:
        return jsonify({"status": "error", "message": "出力対象の承認済み企業データがありません"}), 404

    writer = PdfWriter()
    for row in rows:
        row_dict = dict(row)
        single_buf = io.BytesIO()
        generate_company_pdf(row_dict, single_buf)
        single_buf.seek(0)
        writer.append(single_buf)

    out_buf = io.BytesIO()
    writer.write(out_buf)
    writer.close()

    label = "全業種" if not category or category == "ALL" else sanitize_filename(category)
    return _send_pdf_response(out_buf, f"企業紹介冊子_{label}.pdf", download)


# ==================== 静的アセット・SPA配信ルート ====================

@app.route("/favicon.ico")
def favicon():
    return ("", 204)


@app.route("/assets/<path:filename>")
def serve_vite_assets(filename: str):
    return send_from_directory(str(FRONTEND_DIST_DIR / "assets"), filename)


def _serve_spa_index() -> Response:
    index_path = FRONTEND_DIST_DIR / "index.html"
    if not index_path.exists():
        return Response(
            "frontend/dist/index.html が見つかりません。先に frontend で npm run build を実行してください。",
            status=500,
            mimetype="text/plain; charset=utf-8",
        )
    return send_from_directory(str(FRONTEND_DIST_DIR), "index.html")


@app.route("/")
def page_index():
    return _serve_spa_index()


@app.route("/login")
def page_login():
    return _serve_spa_index()


@app.route("/post")
def page_post():
    user = _get_valid_session_user()
    if not user or user["role"] != "contributor":
        return redirect("/login")
    return _serve_spa_index()


@app.route("/admin")
def page_admin():
    user = _get_valid_session_user()
    if not user or user["role"] != "admin":
        return redirect("/login")
    return _serve_spa_index()


# ==================== 起動処理 ====================

init_db()

if __name__ == "__main__":
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "false").lower() == "true"
    print(f"市内企業紹介デジタル冊子システム 起動中: http://127.0.0.1:{port}/")
    app.run(host=host, port=port, debug=debug)