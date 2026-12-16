"""
============================================================================
市内企業紹介デジタル冊子システム - 本番実装版バックエンド (app.py)
============================================================================
【主な実装機能】
1. ユーザー権限と認証（SQLite + Werkzeugパスワードハッシュ化）
   - 一般閲覧者（viewer）: 合言葉のみのログイン（approvedデータのみ閲覧可）
   - 投稿者（contributor）: ID/パスワード認証（作成・編集・提出・自分の履歴確認）
   - 管理者（admin）: ID/パスワード認証（審査・編集・承認/拒否・アカウント発行・PW強制リセット）
2. データの状態遷移（draft -> pending -> approved / rejected）
3. サーバー側での厳格なURLアクセス制御（/, /login, /post, /admin）およびAPI権限検証
4. 初回起動時のテスト用アカウント・サンプルデータ自動シード処理
5. ReportLabによるA4企業紹介シートPDFの自動生成
============================================================================
"""

import os
import re
import json
import sqlite3
import textwrap
from datetime import datetime
from functools import wraps
from flask import (
    Flask,
    request,
    jsonify,
    session,
    redirect,
    send_from_directory,
    Response,
)
from flask_cors import CORS
from werkzeug.security import generate_password_hash, check_password_hash
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

# ==================== アプリケーション基本設定 ====================

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
FRONTEND_DIST_DIR = os.path.abspath(os.path.join(BASE_DIR, "..", "frontend", "dist"))
DB_PATH = os.path.join(BASE_DIR, "booklet_system.db")
PDF_DIR = os.path.join(BASE_DIR, "generated_pdfs")       # 承認済み（approved）公開用PDF
PENDING_DIR = os.path.join(BASE_DIR, "pending_requests") # 承認待ち（pending）一時PDF

os.makedirs(PDF_DIR, exist_ok=True)
os.makedirs(PENDING_DIR, exist_ok=True)

# 一般閲覧者用の合言葉（環境変数 VIEWER_PASSPHRASE があれば優先）
VIEWER_PASSPHRASE_HASH = generate_password_hash(
    os.environ.get("VIEWER_PASSPHRASE", "tosu2026")
)

app = Flask(__name__, static_folder=FRONTEND_DIST_DIR, static_url_path="/assets_static")
# 本番環境では環境変数 SECRET_KEY にランダムな長い文字列を設定してください
app.secret_key = os.environ.get("SECRET_KEY", "tosu-digital-booklet-secret-key-2026")
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"

# Vite開発サーバー（localhost:5173 / 127.0.0.1:5173）からのCookie付き通信を許可
CORS(
    app,
    supports_credentials=True,
    origins=["http://localhost:5173", "http://127.0.0.1:5173"],
)


# ==================== データベース接続・初期化・シード処理 ====================


def get_db() -> sqlite3.Connection:
    """SQLiteデータベース接続を取得する（Rowファクトリ有効）"""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db_and_seed() -> None:
    """テーブル作成および初回起動時のテスト用アカウント・初期データ投入を行う"""
    with get_db() as conn:
        # 1. ユーザーテーブル（パスワードは必ずハッシュ化して保存）
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                login_id TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('admin', 'contributor')),
                company_name TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );
            """
        )

        # 2. 企業紹介投稿データテーブル（承認ワークフロー管理）
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS submissions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('draft', 'pending', 'approved', 'rejected')),
                reject_reason TEXT NOT NULL DEFAULT '',
                company_name TEXT NOT NULL,
                industry_category TEXT NOT NULL DEFAULT 'その他',
                address TEXT NOT NULL DEFAULT '',
                contact TEXT NOT NULL DEFAULT '',
                photo_data_url TEXT NOT NULL DEFAULT '',
                pr_text TEXT NOT NULL DEFAULT '',
                job_description TEXT NOT NULL DEFAULT '',
                required_skills TEXT NOT NULL DEFAULT '',
                senior_message TEXT NOT NULL DEFAULT '',
                starting_salary TEXT NOT NULL DEFAULT '',
                bonus TEXT NOT NULL DEFAULT '',
                overtime_hours REAL,
                annual_holidays INTEGER,
                paid_leave_days REAL,
                average_tenure REAL,
                recruitment_history_json TEXT NOT NULL DEFAULT '[]',
                pdf_filename TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            """
        )

        # 初回シード判定（usersテーブルが空の場合のみテストアカウントを作成）
        user_count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        if user_count == 0:
            now_str = datetime.now().strftime("%Y-%m-%d %H:%M")

            # テスト用管理者アカウント（1名）: admin / admin123
            conn.execute(
                """
                INSERT INTO users (login_id, password_hash, role, company_name, created_at)
                VALUES (?, ?, 'admin', ?, ?)
                """,
                ("admin", generate_password_hash("admin123"), "市役所 商工振興課", now_str),
            )

            # テスト用投稿者アカウント（1名）: company01 / pass123
            cur = conn.execute(
                """
                INSERT INTO users (login_id, password_hash, role, company_name, created_at)
                VALUES (?, ?, 'contributor', ?, ?)
                """,
                (
                    "company01",
                    generate_password_hash("pass123"),
                    "株式会社未来テック製作所",
                    now_str,
                ),
            )
            contributor_id = cur.lastrowid

            # 初期動作確認用のサンプル承認済みデータ（1件）
            sample_history = json.dumps(
                [
                    {"yearLabel": "2025年卒", "jobOpenings": 5, "applicants": 7, "hired": 5, "turnover": 0},
                    {"yearLabel": "2024年卒", "jobOpenings": 4, "applicants": 6, "hired": 4, "turnover": 0},
                    {"yearLabel": "2023年卒", "jobOpenings": 4, "applicants": 5, "hired": 4, "turnover": 1},
                ],
                ensure_ascii=False,
            )
            sample_pdf = "株式会社未来テック製作所_紹介シート.pdf"
            conn.execute(
                """
                INSERT INTO submissions (
                    user_id, status, reject_reason, company_name, industry_category,
                    address, contact, photo_data_url, pr_text, job_description,
                    required_skills, senior_message, starting_salary, bonus,
                    overtime_hours, annual_holidays, paid_leave_days, average_tenure,
                    recruitment_history_json, pdf_filename, updated_at
                ) VALUES (?, 'approved', '', ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    contributor_id,
                    "株式会社未来テック製作所",
                    "製造・技術・生産",
                    "○○市工業団地1-2-3",
                    "採用担当：田中（TEL: 0942-00-1111）",
                    "創業50年、自動車やロボット向け精密部品を製造しています。最新鋭の自動化設備と充実した研修制度があり、未経験の高校生でもゼロからプロの技術を身につけられます。",
                    "NC旋盤やマシニングセンタを用いた金属部品の加工・品質検査業務。先輩社員とペアになり丁寧に指導します。",
                    "ものづくりに興味がある方、チームワークを大切にできる方。",
                    "高校卒業後に入社して3年目です。先輩が優しく教えてくれるので安心して成長できました！",
                    "195000",
                    "年2回（計3.5ヶ月分）",
                    12.5,
                    118,
                    13.2,
                    14.8,
                    sample_history,
                    sample_pdf,
                    now_str,
                ),
            )

            # サンプルPDFも生成しておく
            sample_row = conn.execute(
                "SELECT * FROM submissions WHERE pdf_filename = ?", (sample_pdf,)
            ).fetchone()
            if sample_row:
                generate_company_pdf(dict(sample_row), os.path.join(PDF_DIR, sample_pdf))

        conn.commit()


# ==================== PDF自動生成（ReportLab） ====================


def _register_japanese_font() -> str:
    """OS環境に応じて利用可能な日本語フォントを登録してフォント名を返す"""
    candidate_paths = [
        "C:/Windows/Fonts/meiryo.ttc",
        "C:/Windows/Fonts/msgothic.ttc",
        "/System/Library/Fonts/ヒラギノ角ゴシック W3.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/fonts-japanese-gothic.ttf",
    ]
    for path in candidate_paths:
        if os.path.exists(path):
            try:
                pdfmetrics.registerFont(TTFont("JPFont", path))
                return "JPFont"
            except Exception:
                continue
    return "Helvetica"


def sanitize_filename(name: str) -> str:
    """ファイル名に使用できない記号を安全な文字へ置換する"""
    cleaned = re.sub(r'[\\/:*?"<>|]', "_", name.strip())
    return cleaned or "企業紹介"


def generate_company_pdf(data: dict, output_path: str) -> None:
    """データベースの企業紹介レコードからA4サイズPDFを生成する"""
    c = canvas.Canvas(output_path, pagesize=A4)
    width, height = A4
    font_name = _register_japanese_font()

    # ヘッダー帯
    c.setFont(font_name, 9)
    c.setFillColorRGB(0.35, 0.4, 0.45)
    c.drawString(45, height - 40, "○○市役所 高校生向け企業紹介ガイド")
    c.drawRightString(
        width - 45, height - 40, f"業種：{data.get('industry_category', 'その他')}"
    )

    # 企業名タイトル
    c.setFont(font_name, 18)
    c.setFillColorRGB(0.05, 0.1, 0.2)
    c.drawString(45, height - 68, str(data.get("company_name", "")))

    c.setFont(font_name, 9.5)
    c.setFillColorRGB(0.25, 0.25, 0.25)
    c.drawString(45, height - 88, f"所在地：{data.get('address') or '―'}")
    c.drawString(45, height - 103, f"連絡先：{data.get('contact') or '―'}")

    c.setStrokeColorRGB(0.1, 0.35, 0.75)
    c.setLineWidth(1.5)
    c.line(45, height - 114, width - 45, height - 114)

    y = height - 138
    sections = [
        ("【 企業PR 】", data.get("pr_text", "")),
        ("【 仕事内容 】", data.get("job_description", "")),
        ("【 求める能力 】", data.get("required_skills", "")),
        ("【 先輩社員からのメッセージ 】", data.get("senior_message", "")),
    ]

    for title, body in sections:
        c.setFont(font_name, 10.5)
        c.setFillColorRGB(0.1, 0.3, 0.65)
        c.drawString(45, y, title)
        y -= 16

        c.setFont(font_name, 9.5)
        c.setFillColorRGB(0.1, 0.1, 0.1)
        wrapped_lines = []
        for raw_line in (body or "―").split("\n"):
            wrapped_lines.extend(textwrap.wrap(raw_line, width=52) or [""])

        for line in wrapped_lines[:4]:
            c.drawString(52, y, line)
            y -= 14
        y -= 8

    # 労働条件サマリー
    c.setStrokeColorRGB(0.8, 0.82, 0.85)
    c.setLineWidth(0.8)
    c.line(45, y + 4, width - 45, y + 4)
    y -= 14

    c.setFont(font_name, 10.5)
    c.setFillColorRGB(0.1, 0.3, 0.65)
    c.drawString(45, y, "【 労働条件・処遇データ 】")
    y -= 16

    c.setFont(font_name, 9.5)
    c.setFillColorRGB(0.1, 0.1, 0.1)
    salary = data.get("starting_salary") or "―"
    bonus = data.get("bonus") or "―"
    overtime = f"{data['overtime_hours']}時間" if data.get("overtime_hours") is not None else "―"
    holidays = f"{data['annual_holidays']}日" if data.get("annual_holidays") is not None else "―"
    paid_leave = f"{data['paid_leave_days']}日" if data.get("paid_leave_days") is not None else "―"
    tenure = f"{data['average_tenure']}年" if data.get("average_tenure") is not None else "―"

    c.drawString(52, y, f"高卒総支給見込：{salary}円　／　賞与：{bonus}")
    y -= 15
    c.drawString(52, y, f"月平均残業時間：{overtime}　／　年間休日数：{holidays}")
    y -= 15
    c.drawString(52, y, f"年平均有給取得：{paid_leave}　／　平均勤続年数：{tenure}")
    y -= 24

    # 採用実績
    c.setFont(font_name, 10.5)
    c.setFillColorRGB(0.1, 0.3, 0.65)
    c.drawString(45, y, "【 採用・定着実績（高卒程度） 】")
    y -= 16

    c.setFont(font_name, 9)
    c.setFillColorRGB(0.15, 0.15, 0.15)
    try:
        hist = json.loads(data.get("recruitment_history_json") or "[]")
    except Exception:
        hist = []

    for h in hist:
        yr = h.get("yearLabel", "")
        jo = h.get("jobOpenings") if h.get("jobOpenings") is not None else "―"
        ap = h.get("applicants") if h.get("applicants") is not None else "―"
        hi = h.get("hired") if h.get("hired") is not None else "―"
        tu = h.get("turnover") if h.get("turnover") is not None else "―"
        c.drawString(52, y, f"{yr}：求人 {jo}人 ／ 応募 {ap}人 ／ 採用 {hi}人 ／ 離職 {tu}人")
        y -= 14

    c.setFont(font_name, 8)
    c.setFillColorRGB(0.5, 0.5, 0.5)
    c.drawString(45, 32, f"ステータス: {data.get('status', '')} | 更新日時: {data.get('updated_at', '')}")
    c.showPage()
    c.save()


# ==================== 権限検証デコレータ ====================


def api_role_required(*allowed_roles: str):
    """APIエンドポイント用のロール権限チェックデコレータ"""

    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            user_id = session.get("user_id")
            role = session.get("role")
            if not user_id or role not in allowed_roles:
                return jsonify({"status": "error", "message": "アクセス権限がありません"}), 403
            return fn(*args, **kwargs)

        return wrapper

    return decorator


def api_viewer_or_user_required(fn):
    """一般閲覧者（合言葉認証済み）またはログイン済みユーザーのみ許可"""

    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not session.get("viewer_authenticated") and not session.get("user_id"):
            return jsonify({"status": "error", "message": "閲覧パスワードの認証が必要です"}), 401
        return fn(*args, **kwargs)

    return wrapper


# ==================== サーバー側ページルーティング＆アクセス制御 ====================


def serve_spa_entry() -> Response:
    """ビルド済みフロントエンド(dist/index.html)を配信する"""
    index_path = os.path.join(FRONTEND_DIST_DIR, "index.html")
    if os.path.exists(index_path):
        return send_from_directory(FRONTEND_DIST_DIR, "index.html")

    return Response(
        """
        <!DOCTYPE html>
        <html lang="ja">
        <head><meta charset="UTF-8"><title>ビルド案内</title></head>
        <body style="font-family:sans-serif;padding:2rem;line-height:1.6;">
          <h2>フロントエンドのビルドファイルが見つかりません</h2>
          <p><code>tosu_booklet_app/frontend</code> フォルダで <code>npm run build</code> を実行すると、このURLから画面が表示されます。</p>
          <p>開発サーバー（Vite）を使用中の場合は <a href="http://localhost:5173/">http://localhost:5173/</a> にアクセスしてください。</p>
        </body>
        </html>
        """,
        status=200,
        mimetype="text/html",
    )


@app.route("/")
def page_index():
    """一般ユーザー向け閲覧ページ（画面内で合言葉未認証時はログインゲートを表示）"""
    return serve_spa_entry()


@app.route("/login")
def page_login():
    """投稿者・管理者用ログインページ（すでにログイン済みなら権限に応じたURLへリダイレクト）"""
    role = session.get("role")
    if role == "admin":
        return redirect("/admin")
    if role == "contributor":
        return redirect("/post")
    return serve_spa_entry()


@app.route("/post")
def page_post():
    """投稿者専用ページ（投稿者以外はサーバー側で /login へ強制リダイレクト）"""
    if session.get("role") != "contributor":
        return redirect("/login")
    return serve_spa_entry()


@app.route("/admin")
def page_admin():
    """管理者専用ページ（管理者以外はサーバー側で /login へ強制リダイレクト）"""
    if session.get("role") != "admin":
        return redirect("/login")
    return serve_spa_entry()


# ==================== 認証API（ログイン・ログアウト・セッション確認） ====================


@app.route("/api/auth/me", methods=["GET"])
def auth_me():
    """現在のセッション認証状態・ロール情報を返却する"""
    user_id = session.get("user_id")
    if user_id:
        return jsonify(
            {
                "authenticated": True,
                "viewer_authenticated": True,
                "role": session.get("role"),
                "user": {
                    "id": user_id,
                    "login_id": session.get("login_id"),
                    "company_name": session.get("company_name"),
                },
            }
        )

    return jsonify(
        {
            "authenticated": False,
            "viewer_authenticated": bool(session.get("viewer_authenticated")),
            "role": None,
            "user": None,
        }
    )


@app.route("/api/auth/viewer-login", methods=["POST"])
def auth_viewer_login():
    """一般ユーザー（閲覧者）用の合言葉ログイン"""
    data = request.json or {}
    passphrase = str(data.get("passphrase") or "").strip()

    if not passphrase or not check_password_hash(VIEWER_PASSPHRASE_HASH, passphrase):
        return jsonify({"status": "error", "message": "閲覧パスワード（合言葉）が正しくありません"}), 401

    session["viewer_authenticated"] = True
    return jsonify({"status": "success", "message": "認証に成功しました"})


@app.route("/api/auth/login", methods=["POST"])
def auth_login():
    """投稿者（contributor）・管理者（admin）のID/パスワードログイン"""
    data = request.json or {}
    login_id = str(data.get("login_id") or "").strip()
    password = str(data.get("password") or "")

    if not login_id or not password:
        return jsonify({"status": "error", "message": "ログインIDとパスワードを入力してください"}), 400

    with get_db() as conn:
        user = conn.execute("SELECT * FROM users WHERE login_id = ?", (login_id,)).fetchone()

    if not user or not check_password_hash(user["password_hash"], password):
        return jsonify({"status": "error", "message": "ログインIDまたはパスワードが間違っています"}), 401

    session.clear()
    session["user_id"] = user["id"]
    session["login_id"] = user["login_id"]
    session["role"] = user["role"]
    session["company_name"] = user["company_name"]
    session["viewer_authenticated"] = True

    redirect_to = "/admin" if user["role"] == "admin" else "/post"
    return jsonify(
        {
            "status": "success",
            "message": "ログインしました",
            "role": user["role"],
            "redirect_to": redirect_to,
        }
    )


@app.route("/api/auth/logout", methods=["POST"])
def auth_logout():
    """ログアウト（セッション破棄）"""
    session.clear()
    return jsonify({"status": "success", "message": "ログアウトしました"})


# ==================== 共通シリアライズヘルパー ====================


def row_to_submission_dict(row: sqlite3.Row) -> dict:
    """SQLiteのRowオブジェクトをフロントエンド用JSON辞書へ変換する"""
    d = dict(row)
    try:
        d["recruitment_history"] = json.loads(d.pop("recruitment_history_json", "[]"))
    except Exception:
        d["recruitment_history"] = []
    return d


# ==================== 一般閲覧者向けAPI（approvedのみ） ====================


@app.route("/api/submissions/approved", methods=["GET"])
@api_viewer_or_user_required
def get_approved_submissions():
    """承認済み（approved）の企業紹介データ一覧のみを返す"""
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM submissions WHERE status = 'approved' ORDER BY updated_at DESC, id DESC"
        ).fetchall()
    return jsonify({"status": "success", "items": [row_to_submission_dict(r) for r in rows]})


# ==================== 投稿者（contributor）向けAPI ====================


@app.route("/api/contributor/submissions", methods=["GET"])
@api_role_required("contributor")
def get_contributor_submissions():
    """ログイン中の投稿者自身が作成した全データ（draft/pending/approved/rejected）を返す"""
    user_id = session["user_id"]
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM submissions WHERE user_id = ? ORDER BY updated_at DESC, id DESC",
            (user_id,),
        ).fetchall()
    return jsonify({"status": "success", "items": [row_to_submission_dict(r) for r in rows]})


@app.route("/api/contributor/submissions", methods=["POST"])
@api_role_required("contributor")
def save_or_submit_contributor_data():
    """投稿者によるデータの新規作成・編集・下書き保存(draft)・提出(pending)"""
    user_id = session["user_id"]
    data = request.json or {}

    company_name = str(data.get("company_name") or "").strip()
    if not company_name:
        return jsonify({"status": "error", "message": "企業名を入力してください"}), 400

    action = data.get("action")  # 'draft' または 'submit'
    next_status = "pending" if action == "submit" else "draft"
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
    pdf_filename = f"{sanitize_filename(company_name)}_紹介シート.pdf"
    rec_history_json = json.dumps(data.get("recruitment_history") or [], ensure_ascii=False)
    sub_id = data.get("id")

    with get_db() as conn:
        if sub_id:
            existing = conn.execute(
                "SELECT * FROM submissions WHERE id = ? AND user_id = ?", (sub_id, user_id)
            ).fetchone()
            if not existing:
                return jsonify({"status": "error", "message": "対象データが見つかりません"}), 404

            conn.execute(
                """
                UPDATE submissions SET
                    status = ?, reject_reason = '', company_name = ?, industry_category = ?,
                    address = ?, contact = ?, photo_data_url = ?, pr_text = ?,
                    job_description = ?, required_skills = ?, senior_message = ?,
                    starting_salary = ?, bonus = ?, overtime_hours = ?,
                    annual_holidays = ?, paid_leave_days = ?, average_tenure = ?,
                    recruitment_history_json = ?, pdf_filename = ?, updated_at = ?
                WHERE id = ? AND user_id = ?
                """,
                (
                    next_status,
                    company_name,
                    data.get("industry_category", "その他"),
                    data.get("address", ""),
                    data.get("contact", ""),
                    data.get("photo_data_url", ""),
                    data.get("pr_text", ""),
                    data.get("job_description", ""),
                    data.get("required_skills", ""),
                    data.get("senior_message", ""),
                    str(data.get("starting_salary") or ""),
                    data.get("bonus", ""),
                    data.get("overtime_hours"),
                    data.get("annual_holidays"),
                    data.get("paid_leave_days"),
                    data.get("average_tenure"),
                    rec_history_json,
                    pdf_filename,
                    now_str,
                    sub_id,
                    user_id,
                ),
            )
            target_id = sub_id
        else:
            cur = conn.execute(
                """
                INSERT INTO submissions (
                    user_id, status, reject_reason, company_name, industry_category,
                    address, contact, photo_data_url, pr_text, job_description,
                    required_skills, senior_message, starting_salary, bonus,
                    overtime_hours, annual_holidays, paid_leave_days, average_tenure,
                    recruitment_history_json, pdf_filename, updated_at
                ) VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    user_id,
                    next_status,
                    company_name,
                    data.get("industry_category", "その他"),
                    data.get("address", ""),
                    data.get("contact", ""),
                    data.get("photo_data_url", ""),
                    data.get("pr_text", ""),
                    data.get("job_description", ""),
                    data.get("required_skills", ""),
                    data.get("senior_message", ""),
                    str(data.get("starting_salary") or ""),
                    data.get("bonus", ""),
                    data.get("overtime_hours"),
                    data.get("annual_holidays"),
                    data.get("paid_leave_days"),
                    data.get("average_tenure"),
                    rec_history_json,
                    pdf_filename,
                    now_str,
                ),
            )
            target_id = cur.lastrowid

        saved_row = conn.execute("SELECT * FROM submissions WHERE id = ?", (target_id,)).fetchone()
        conn.commit()

    # 提出（pending）時は承認待ちフォルダへ仮PDFを生成
    if next_status == "pending" and saved_row:
        generate_company_pdf(dict(saved_row), os.path.join(PENDING_DIR, pdf_filename))
        msg = "管理者へデータを提出しました（承認待ち）"
    else:
        msg = "下書きを保存しました（管理者にはまだ公開されません）"

    return jsonify({"status": "success", "message": msg, "id": target_id})


# ==================== 管理者（admin）向けAPI（審査・編集・ユーザー管理） ====================


@app.route("/api/admin/submissions", methods=["GET"])
@api_role_required("admin")
def admin_get_submissions():
    """管理者向けに提出済みデータ一覧を返す（draftは管理者に見せない仕様）"""
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT s.*, u.login_id AS author_login_id
            FROM submissions s
            LEFT JOIN users u ON s.user_id = u.id
            WHERE s.status != 'draft'
            ORDER BY
                CASE s.status
                    WHEN 'pending' THEN 1
                    WHEN 'rejected' THEN 2
                    WHEN 'approved' THEN 3
                    ELSE 4
                END,
                s.updated_at DESC
            """
        ).fetchall()
    return jsonify({"status": "success", "items": [row_to_submission_dict(r) for r in rows]})


@app.route("/api/admin/submissions/<int:sub_id>", methods=["PUT"])
@api_role_required("admin")
def admin_update_submission(sub_id: int):
    """管理者が提出データの内容を直接編集・上書きする"""
    data = request.json or {}
    company_name = str(data.get("company_name") or "").strip()
    if not company_name:
        return jsonify({"status": "error", "message": "企業名を入力してください"}), 400

    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
    pdf_filename = f"{sanitize_filename(company_name)}_紹介シート.pdf"
    rec_history_json = json.dumps(data.get("recruitment_history") or [], ensure_ascii=False)

    with get_db() as conn:
        existing = conn.execute(
            "SELECT * FROM submissions WHERE id = ? AND status != 'draft'", (sub_id,)
        ).fetchone()
        if not existing:
            return jsonify({"status": "error", "message": "対象データが見つかりません"}), 404

        conn.execute(
            """
            UPDATE submissions SET
                company_name = ?, industry_category = ?, address = ?, contact = ?,
                photo_data_url = ?, pr_text = ?, job_description = ?,
                required_skills = ?, senior_message = ?, starting_salary = ?,
                bonus = ?, overtime_hours = ?, annual_holidays = ?,
                paid_leave_days = ?, average_tenure = ?,
                recruitment_history_json = ?, pdf_filename = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                company_name,
                data.get("industry_category", "その他"),
                data.get("address", ""),
                data.get("contact", ""),
                data.get("photo_data_url", ""),
                data.get("pr_text", ""),
                data.get("job_description", ""),
                data.get("required_skills", ""),
                data.get("senior_message", ""),
                str(data.get("starting_salary") or ""),
                data.get("bonus", ""),
                data.get("overtime_hours"),
                data.get("annual_holidays"),
                data.get("paid_leave_days"),
                data.get("average_tenure"),
                rec_history_json,
                pdf_filename,
                now_str,
                sub_id,
            ),
        )
        updated_row = conn.execute("SELECT * FROM submissions WHERE id = ?", (sub_id,)).fetchone()
        conn.commit()

    # ステータスに応じてPDFも最新内容で再生成
    if updated_row:
        row_dict = dict(updated_row)
        if row_dict["status"] == "approved":
            generate_company_pdf(row_dict, os.path.join(PDF_DIR, pdf_filename))
        elif row_dict["status"] == "pending":
            generate_company_pdf(row_dict, os.path.join(PENDING_DIR, pdf_filename))

    return jsonify({"status": "success", "message": "企業情報を更新しました"})


@app.route("/api/admin/submissions/<int:sub_id>/approve", methods=["POST"])
@api_role_required("admin")
def admin_approve_submission(sub_id: int):
    """管理者が提出データを承認（approved）し、一般ユーザーへ公開する"""
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM submissions WHERE id = ? AND status != 'draft'", (sub_id,)
        ).fetchone()
        if not row:
            return jsonify({"status": "error", "message": "対象データが見つかりません"}), 404

        pdf_filename = row["pdf_filename"] or f"{sanitize_filename(row['company_name'])}_紹介シート.pdf"
        conn.execute(
            """
            UPDATE submissions
            SET status = 'approved', reject_reason = '', pdf_filename = ?, updated_at = ?
            WHERE id = ?
            """,
            (pdf_filename, now_str, sub_id),
        )
        approved_row = conn.execute("SELECT * FROM submissions WHERE id = ?", (sub_id,)).fetchone()
        conn.commit()

    # 承認待ちPDFを削除し、公開用フォルダへ最新PDFを出力
    pending_path = os.path.join(PENDING_DIR, pdf_filename)
    if os.path.exists(pending_path):
        os.remove(pending_path)
    if approved_row:
        generate_company_pdf(dict(approved_row), os.path.join(PDF_DIR, pdf_filename))

    return jsonify({"status": "success", "message": "承認して一般ページに公開しました"})


@app.route("/api/admin/submissions/<int:sub_id>/reject", methods=["POST"])
@api_role_required("admin")
def admin_reject_submission(sub_id: int):
    """管理者が提出データを拒否（rejected・差し戻し）する"""
    data = request.json or {}
    reason = str(data.get("reason") or "").strip() or "内容を確認のうえ修正して再提出してください。"
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")

    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM submissions WHERE id = ? AND status != 'draft'", (sub_id,)
        ).fetchone()
        if not row:
            return jsonify({"status": "error", "message": "対象データが見つかりません"}), 404

        pdf_filename = row["pdf_filename"]
        conn.execute(
            """
            UPDATE submissions
            SET status = 'rejected', reject_reason = ?, updated_at = ?
            WHERE id = ?
            """,
            (reason, now_str, sub_id),
        )
        conn.commit()

    # 承認待ちフォルダの一時PDFを削除（公開用にも出さない）
    if pdf_filename:
        for folder in (PENDING_DIR, PDF_DIR):
            p = os.path.join(folder, pdf_filename)
            if os.path.exists(p):
                os.remove(p)

    return jsonify({"status": "success", "message": "投稿者へ差し戻し（拒否）しました"})


# ==================== 管理者（admin）向けアカウント・パスワード管理API ====================


@app.route("/api/admin/users", methods=["GET"])
@api_role_required("admin")
def admin_list_users():
    """登録ユーザー一覧を返す（パスワードハッシュは除外）"""
    with get_db() as conn:
        rows = conn.execute(
            "SELECT id, login_id, role, company_name, created_at FROM users ORDER BY id ASC"
        ).fetchall()
    return jsonify({"status": "success", "users": [dict(r) for r in rows]})


@app.route("/api/admin/users", methods=["POST"])
@api_role_required("admin")
def admin_create_contributor():
    """管理者が投稿者（contributor）アカウントを新規発行する"""
    data = request.json or {}
    login_id = str(data.get("login_id") or "").strip()
    password = str(data.get("password") or "").strip()
    company_name = str(data.get("company_name") or "").strip()

    if not login_id or not password:
        return jsonify({"status": "error", "message": "ログインIDと初期パスワードは必須です"}), 400
    if len(password) < 4:
        return jsonify({"status": "error", "message": "パスワードは4文字以上で設定してください"}), 400

    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
    pw_hash = generate_password_hash(password)

    try:
        with get_db() as conn:
            conn.execute(
                """
                INSERT INTO users (login_id, password_hash, role, company_name, created_at)
                VALUES (?, ?, 'contributor', ?, ?)
                """,
                (login_id, pw_hash, company_name, now_str),
            )
            conn.commit()
    except sqlite3.IntegrityError:
        return jsonify({"status": "error", "message": "このログインIDは既に使用されています"}), 409

    return jsonify({"status": "success", "message": f"投稿者アカウント「{login_id}」を発行しました"})


@app.route("/api/admin/users/<int:target_user_id>/reset-password", methods=["POST"])
@api_role_required("admin")
def admin_reset_user_password(target_user_id: int):
    """管理者が指定ユーザーのパスワードを仮パスワードで強制リセットする"""
    data = request.json or {}
    new_password = str(data.get("new_password") or "").strip()

    if len(new_password) < 4:
        return jsonify({"status": "error", "message": "新しい仮パスワードは4文字以上で入力してください"}), 400

    pw_hash = generate_password_hash(new_password)
    with get_db() as conn:
        user = conn.execute("SELECT login_id FROM users WHERE id = ?", (target_user_id,)).fetchone()
        if not user:
            return jsonify({"status": "error", "message": "対象ユーザーが見つかりません"}), 404

        conn.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            (pw_hash, target_user_id),
        )
        conn.commit()

    return jsonify(
        {
            "status": "success",
            "message": f"「{user['login_id']}」のパスワードを強制リセットしました",
        }
    )


# ==================== PDFファイル配信ルート（権限チェック付き） ====================


@app.route("/view/<filename>")
@api_viewer_or_user_required
def view_public_pdf(filename: str):
    """公開済み（approved）PDFファイルの配信"""
    return send_from_directory(PDF_DIR, filename)


@app.route("/admin/view/<filename>")
@api_role_required("admin")
def view_pending_pdf(filename: str):
    """管理者用：承認待ち（pending）PDFファイルの配信"""
    return send_from_directory(PENDING_DIR, filename)


# ==================== エントリーポイント ====================

init_db_and_seed()

if __name__ == "__main__":
    app.run(host="0.0.0.0",debug=True, port=5000) #host="0.0.0.0"を消す
