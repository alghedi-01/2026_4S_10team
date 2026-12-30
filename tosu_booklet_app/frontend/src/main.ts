/**
 * ============================================================================
 * 市内企業紹介デジタル冊子システム - 本番実装版フロントエンド (src/main.ts)
 * ============================================================================
 * 【URL構成と権限】
 * - /      : 一般ユーザー向け閲覧ページ（合言葉ログイン後、approvedデータのみ表示）
 * - /login : 投稿者（contributor）・管理者（admin）用ログイン画面
 * - /post  : 投稿者専用ページ（作成・編集・下書き保存・提出・ステータス確認）
 * - /admin : 管理者専用ページ（審査・編集・承認/拒否・アカウント管理・合言葉設定）
 * ============================================================================
 */

// ==================== 型定義 ====================

export type UserRole = 'admin' | 'contributor';

export type SubmissionStatus = 'draft' | 'pending' | 'approved' | 'rejected';

export interface AuthState {
  authenticated: boolean;
  viewer_authenticated: boolean;
  viewer_passphrase_configured?: boolean;
  role: UserRole | null;
  user: {
    id: number;
    login_id: string;
    company_name: string;
  } | null;
}

export interface RecruitmentRecord {
  yearLabel: string;
  jobOpenings: number | null;
  applicants: number | null;
  hired: number | null;
  turnover: number | null;
}

export interface CompanySubmission {
  id?: number;
  user_id?: number;
  author_login_id?: string;
  status: SubmissionStatus;
  reject_reason?: string;
  company_name: string;
  industry_category: string;
  address: string;
  contact: string;
  website_url: string;
  company_info: string;
  photo_data_url: string;
  pr_text: string;
  job_description: string;
  required_skills: string;
  senior_message: string;
  starting_salary: string;
  bonus: string;
  overtime_hours: number | null;
  annual_holidays: number | null;
  paid_leave_days: number | null;
  average_tenure: number | null;
  recruitment_history: [RecruitmentRecord, RecruitmentRecord, RecruitmentRecord];
  pdf_filename?: string;
  updated_at?: string;
}

export interface ManagedUser {
  id: number;
  login_id: string;
  role: UserRole;
  company_name: string;
  created_at: string;
}

interface CropState {
  img: HTMLImageElement | null;
  scale: number;
  offsetX: number;
  offsetY: number;
  isDragging: boolean;
  startX: number;
  startY: number;
  onComplete: ((croppedDataUrl: string) => void) | null;
}

// ==================== 定数 ====================

const API_BASE = '/api';

// 各テキスト項目の目安字数と入力上限（箇条書きの記号・改行分のゆとりを確保）
const TEXT_FIELD_SPECS: ReadonlyArray<{
  name: 'pr_text' | 'job_description' | 'required_skills' | 'senior_message';
  label: string;
  guide: number;
  max: number;
  rows: number;
  note: string;
  placeholder: string;
}> = [
  {
    name: 'pr_text',
    label: '会社アピール',
    guide: 150,
    max: 220,
    rows: 4,
    note: '※箇条書きも可',
    placeholder: '会社の強みや事業の特徴を記入してください。\n・例：地元で50年の実績\n・例：未経験からの研修制度が充実',
  },
  {
    name: 'job_description',
    label: '仕事内容',
    guide: 300,
    max: 380,
    rows: 6,
    note: '※箇条書きも可',
    placeholder: '具体的な業務内容や入社後の研修の流れを記入してください。\n・例：製品の加工・品質検査\n・例：入社3ヶ月は先輩社員がサポート',
  },
  {
    name: 'required_skills',
    label: '求める能力',
    guide: 300,
    max: 380,
    rows: 6,
    note: '※箇条書きも可',
    placeholder: '高校生に求める意欲や姿勢・資格支援などを記入してください。\n・例：ものづくりに興味がある方\n・例：チームワークを大切にできる方',
  },
  {
    name: 'senior_message',
    label: '先輩社員からのメッセージ',
    guide: 200,
    max: 260,
    rows: 4,
    note: '',
    placeholder: '若手社員からのリアルなメッセージや職場の雰囲気を記入してください。',
  },
] as const;

const JOB_CATEGORIES: readonly string[] = [
  '製造・技術・生産',
  '情報通信・IT・システム',
  '建設・建築・土木',
  '医療・福祉・介護',
  '販売・接客・サービス',
  '事務・企画・営業',
  '物流・運輸・インフラ',
  'その他',
] as const;

// ==================== グローバル状態 ====================

let currentAuth: AuthState = {
  authenticated: false,
  viewer_authenticated: false,
  viewer_passphrase_configured: false,
  role: null,
  user: null,
};

let currentPreviewData: CompanySubmission | null = null;
let currentPreviewOptions: { isFormPreview: boolean } = { isFormPreview: false };
let viewerCategoryFilter = 'ALL';
let adminStatusFilter: 'ALL' | 'pending' | 'approved' | 'rejected' = 'pending';
let adminCategoryFilter = 'ALL';
let adminTab: 'submissions' | 'users' = 'submissions';
let editingSubmission: CompanySubmission | null = null;
let latestApprovedFiltered: CompanySubmission[] = [];

// ==================== 共通ヘルパー ====================

function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return '';
  return String(str).replace(/[&<>"']/g, (m) => {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return map[m] || m;
  });
}

function showToast(message: string, type: 'success' | 'error' | 'info' = 'info'): void {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  const styles: Record<string, string> = {
    success: 'bg-emerald-600 text-white',
    error: 'bg-rose-600 text-white',
    info: 'bg-slate-800 text-white',
  };
  toast.className = `${styles[type]} px-4 py-3 rounded-xl shadow-lg text-sm font-medium pointer-events-auto transition-all duration-200`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 250);
  }, 3200);
}

function getStatusBadgeHtml(status: SubmissionStatus): string {
  switch (status) {
    case 'approved':
      return '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">承認済み（公開中）</span>';
    case 'pending':
      return '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800">承認待ち（審査中）</span>';
    case 'rejected':
      return '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800">拒否（要修正・再提出）</span>';
    default:
      return '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-200 text-slate-700">下書き（未提出）</span>';
  }
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { message?: string }).message || `通信エラー (${res.status})`);
  }
  return data as T;
}

// ==================== ヘッダー描画 ====================

function renderGlobalHeader(): void {
  const header = document.getElementById('global-header');
  if (!header) return;

  const path = window.location.pathname;
  let rightControls = '';

  if (currentAuth.authenticated && currentAuth.user) {
    const roleLabel = currentAuth.role === 'admin' ? '管理者' : '投稿者';
    const roleBadgeColor =
      currentAuth.role === 'admin'
        ? 'bg-primary-100 text-primary-900'
        : 'bg-emerald-100 text-emerald-800';
    const dashboardPath = currentAuth.role === 'admin' ? '/admin' : '/post';
    const dashboardLabel = currentAuth.role === 'admin' ? '管理者画面' : 'マイページ';

    rightControls = `
      <div class="flex flex-wrap items-center gap-1.5 sm:gap-2.5 w-full sm:w-auto">
        <a href="/" class="px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${path === '/' ? 'bg-primary-50 text-primary-800 font-bold' : 'text-slate-600 hover:bg-slate-100'}">
          公開一覧
        </a>
        <a href="${dashboardPath}" class="px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${path === dashboardPath ? 'bg-primary-50 text-primary-800 font-bold' : 'text-slate-600 hover:bg-slate-100'}">
          ${dashboardLabel}
        </a>
        <div class="flex items-center gap-1.5 sm:pl-2 sm:border-l sm:border-slate-200">
          <span class="px-2 py-0.5 rounded-md text-[11px] font-bold whitespace-nowrap ${roleBadgeColor}">${roleLabel}</span>
          <span class="text-xs font-bold text-slate-700 truncate max-w-[110px] sm:max-w-none">${escapeHtml(currentAuth.user.login_id)}</span>
        </div>
        <button type="button" id="header-logout-btn" class="ml-auto sm:ml-0 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 whitespace-nowrap cursor-pointer">
          ログアウト
        </button>
      </div>
    `;
  } else if (currentAuth.viewer_authenticated) {
    rightControls = `
      <div class="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
        <span class="px-2.5 py-1 rounded-full text-[11px] sm:text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
          閲覧認証済み
        </span>
        <button type="button" id="header-logout-btn" class="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 whitespace-nowrap cursor-pointer">
          閲覧終了
        </button>
      </div>
    `;
  } else {
    rightControls = `
      <div class="flex flex-wrap items-center gap-2 w-full sm:w-auto">
        <a href="/" class="px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${path === '/' ? 'bg-primary-50 text-primary-800 font-bold' : 'text-slate-600 hover:bg-slate-100'}">
          一般閲覧
        </a>
      </div>
    `;
  }

  header.innerHTML = `
    <div class="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 sm:py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
      <a href="/" class="flex items-center gap-2.5 min-w-0">
        <div class="w-9 h-9 rounded-lg bg-primary-700 text-white flex items-center justify-center font-bold text-lg shadow-xs shrink-0">
          企
        </div>
        <div class="min-w-0">
          <h1 class="text-base sm:text-lg font-bold text-slate-900 leading-tight truncate">市内企業紹介デジタル冊子</h1>
          <p class="text-[11px] sm:text-xs text-slate-500 truncate">高校生向け市内企業説明会 ポータル</p>
        </div>
      </a>
      ${rightControls}
    </div>
  `;

  document.getElementById('header-logout-btn')?.addEventListener('click', async () => {
    try {
      await apiFetch(`${API_BASE}/auth/logout`, { method: 'POST' });
    } catch {
      // ログアウト通信エラー時はそのまま画面遷移
    }
    window.location.href = '/';
  });
}

// ==================== 共通A4企業紹介シート HTMLビルダー ====================

function renderA4SheetHtml(data: CompanySubmission): string {
  const fmtNum = (val: number | null | undefined, unit: string): string =>
    val !== null && val !== undefined && String(val) !== '' ? `${escapeHtml(val)}${unit}` : '―';

  const fmtSalary = (val: string | undefined): string => {
    if (!val) return '―';
    const n = Number(String(val).replace(/,/g, '').trim());
    return Number.isFinite(n) ? `${n.toLocaleString()}円` : escapeHtml(val);
  };

  const hist = data.recruitment_history || [
    { yearLabel: '2025年卒', jobOpenings: null, applicants: null, hired: null, turnover: null },
    { yearLabel: '2024年卒', jobOpenings: null, applicants: null, hired: null, turnover: null },
    { yearLabel: '2023年卒', jobOpenings: null, applicants: null, hired: null, turnover: null },
  ];

  const photoHtml = data.photo_data_url
    ? `<img src="${data.photo_data_url}" alt="企業写真" />`
    : `<span>職場・社員写真</span><span>(比率 4:3)</span>`;

  const historyRows: Array<[keyof Omit<RecruitmentRecord, 'yearLabel'>, string]> = [
    ['jobOpenings', '求人数'],
    ['applicants', '応募者数※'],
    ['hired', '採用者数※'],
    ['turnover', '離職者数'],
  ];

  return `
    <div class="a4-sheet border border-slate-300 shadow-sm">
      <div class="a4-header">
        <div class="min-w-0 flex-1">
          <div class="a4-city-name">${escapeHtml(data.company_name || '（企業名未入力）')}</div>
          ${data.website_url ? `<div class="a4-city-url">${escapeHtml(data.website_url)}</div>` : ''}
        </div>
        <span class="a4-category-pill">業種：${escapeHtml(data.industry_category || 'その他')}</span>
      </div>

      <div class="a4-top-row">
        <div class="a4-box">
          <div class="a4-box-header">企業情報</div>
          <div class="a4-company-body">
            <div class="a4-company-info-text">${escapeHtml(data.company_info || '―')}</div>
            <div class="a4-company-meta">
              <div><strong>所在地：</strong>${escapeHtml(data.address || '―')}</div>
              <div><strong>連絡先：</strong>${escapeHtml(data.contact || '―')}</div>
            </div>
          </div>
        </div>
        <div class="a4-photo-frame">${photoHtml}</div>
      </div>

      <div class="a4-sections">
        <div class="a4-box a4-box-appeal">
          <div class="a4-box-header">企業PR（会社アピール）</div>
          <div class="a4-box-body">${escapeHtml(data.pr_text || '―')}</div>
        </div>
        <div class="a4-box a4-box-job">
          <div class="a4-box-header">仕事内容</div>
          <div class="a4-box-body">${escapeHtml(data.job_description || '―')}</div>
        </div>
        <div class="a4-box a4-box-skills">
          <div class="a4-box-header">求める能力</div>
          <div class="a4-box-body">${escapeHtml(data.required_skills || '―')}</div>
        </div>
        <div class="a4-box a4-box-senior">
          <div class="a4-box-header">先輩社員からのメッセージ</div>
          <div class="a4-box-body">${escapeHtml(data.senior_message || '―')}</div>
        </div>
      </div>

      <table class="a4-labor-table">
        <tbody>
          <tr>
            <th>高卒新卒者総支給額見込み<span class="a4-labor-note">※2026年4月採用分【2026年2月末時点】</span></th>
            <td class="a4-salary-val">${fmtSalary(data.starting_salary)}</td>
            <th>賞与(2024年)</th>
            <td>${escapeHtml(data.bonus || '―')}</td>
          </tr>
          <tr>
            <th>月平均 残業時間(2024年)</th>
            <td>${fmtNum(data.overtime_hours, ' 時間')}</td>
            <th>年間休日数(2024年)</th>
            <td>${fmtNum(data.annual_holidays, ' 日')}</td>
          </tr>
          <tr>
            <th>年平均 有給取得日数(2024年)</th>
            <td>${fmtNum(data.paid_leave_days, ' 日')}</td>
            <th>平均勤続年数(2024年)</th>
            <td>${fmtNum(data.average_tenure, ' 年')}</td>
          </tr>
        </tbody>
      </table>

      <div class="a4-history-wrap">
        <table class="a4-history-table">
          <thead>
            <tr>
              <th style="text-align:left">項目</th>
              <th>2025年卒</th>
              <th>2024年卒</th>
              <th>2023年卒</th>
            </tr>
          </thead>
          <tbody>
            ${historyRows
              .map(
                ([key, label]) => `
              <tr>
                <th>${label}</th>
                <td>${fmtNum(hist[0]?.[key], ' 人')}</td>
                <td>${fmtNum(hist[1]?.[key], ' 人')}</td>
                <td>${fmtNum(hist[2]?.[key], ' 人')}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
        <div class="a4-footnote">※高卒程度の人数</div>
      </div>
    </div>
  `;
}

// ==================== モーダル制御（プレビュー・サーバーPDF連携・4:3トリミング） ====================

function extractFilenameFromDisposition(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const utf8Match = disposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return fallback;
    }
  }
  const plainMatch = disposition.match(/filename\s*=\s*"?([^";]+)"?/i);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim();
  }
  return fallback;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

async function readPdfErrorMessage(res: Response, defaultMsg: string): Promise<string> {
  try {
    const errJson = (await res.json()) as { message?: string };
    return errJson.message || defaultMsg;
  } catch {
    return defaultMsg;
  }
}

/**
 * 未保存フォーム内容をバックエンドへ送り、本番と同一のReportLab版PDFを取得・表示/保存する
 */
async function requestUnsavedPdf(
  data: CompanySubmission,
  mode: 'open' | 'download',
  triggerBtn?: HTMLButtonElement | null
): Promise<void> {
  const prevLabel = triggerBtn?.textContent ?? '';
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = 'PDF生成中...';
  }

  // ポップアップブロック防止のため、別タブ表示時はクリック直後に空タブを確保
  const pendingTab = mode === 'open' ? window.open('about:blank', '_blank') : null;

  try {
    const res = await fetch(`${API_BASE}/pdf/preview${mode === 'download' ? '?download=1' : ''}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });

    if (!res.ok) {
      pendingTab?.close();
      const msg = await readPdfErrorMessage(res, 'プレビューPDFの生成に失敗しました');
      showToast(msg, 'error');
      return;
    }

    const blob = await res.blob();
    const fallbackName = `${(data.company_name || 'company').trim()}_プレビュー.pdf`;
    const filename = extractFilenameFromDisposition(res.headers.get('Content-Disposition'), fallbackName);

    if (mode === 'download') {
      triggerBlobDownload(blob, filename);
      showToast('プレビューPDFをダウンロードしました', 'success');
      return;
    }

    const objectUrl = URL.createObjectURL(blob);
    if (pendingTab && !pendingTab.closed) {
      pendingTab.location.href = objectUrl;
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } else {
      triggerBlobDownload(blob, filename);
      showToast('別タブ表示がブロックされたため、PDFを保存しました', 'info');
    }
  } catch (err) {
    pendingTab?.close();
    console.error('Failed to request unsaved PDF preview:', err);
    showToast('プレビューPDFの取得に失敗しました', 'error');
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = prevLabel;
    }
  }
}

/**
 * 保存済み企業のReportLab版PDFを開く／ダウンロードする
 */
async function handleSavedSubmissionPdf(
  data: CompanySubmission,
  mode: 'open' | 'download',
  triggerBtn?: HTMLButtonElement | null
): Promise<void> {
  if (!data.id) {
    await requestUnsavedPdf(data, mode, triggerBtn);
    return;
  }

  const pdfUrl = `${API_BASE}/submissions/${data.id}/pdf${mode === 'download' ? '?download=1' : ''}`;
  if (mode === 'open') {
    window.open(pdfUrl, '_blank', 'noopener');
    return;
  }

  const prevLabel = triggerBtn?.textContent ?? '';
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = '取得中...';
  }
  try {
    const res = await fetch(pdfUrl, { credentials: 'include' });
    if (!res.ok) {
      const msg = await readPdfErrorMessage(res, 'PDFファイルの取得に失敗しました');
      showToast(msg, 'error');
      return;
    }
    const blob = await res.blob();
    const fallbackName = data.pdf_filename || `${(data.company_name || 'company').trim()}_紹介シート.pdf`;
    const filename = extractFilenameFromDisposition(res.headers.get('Content-Disposition'), fallbackName);
    triggerBlobDownload(blob, filename);
    showToast('PDFをダウンロードしました', 'success');
  } catch (err) {
    console.error('Failed to download submission PDF:', err);
    showToast('PDFダウンロードに失敗しました', 'error');
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = prevLabel;
    }
  }
}

/**
 * 業種別（または全業種）の承認済みPDFをバックエンドで1冊に結合してダウンロードする
 */
async function requestBundlePdf(category: string, triggerBtn?: HTMLButtonElement | null): Promise<void> {
  const prevLabel = triggerBtn?.textContent ?? '';
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = 'PDF結合中...';
  }

  try {
    const url = `${API_BASE}/pdf/bundle?category=${encodeURIComponent(category || 'ALL')}&download=1`;
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) {
      const msg = await readPdfErrorMessage(res, '一括PDFの生成に失敗しました');
      showToast(msg, 'error');
      return;
    }
    const blob = await res.blob();
    const label = !category || category === 'ALL' ? '全業種' : category;
    const filename = extractFilenameFromDisposition(
      res.headers.get('Content-Disposition'),
      `企業紹介冊子_${label}.pdf`
    );
    triggerBlobDownload(blob, filename);
    showToast('一括冊子PDFをダウンロードしました', 'success');
  } catch (err) {
    console.error('Failed to download bundled PDF:', err);
    showToast('一括PDFの通信に失敗しました', 'error');
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = prevLabel;
    }
  }
}

function openSheetPreviewModal(
  data: CompanySubmission,
  titleText: string,
  options: { isFormPreview?: boolean } = {}
): void {
  try {
    currentPreviewData = data;
    currentPreviewOptions = { isFormPreview: Boolean(options.isFormPreview) };
    const modal = document.getElementById('preview-modal');
    const titleEl = document.getElementById('preview-modal-title');
    const bodyEl = document.getElementById('preview-modal-body');
    if (!modal || !titleEl || !bodyEl) {
      throw new Error('プレビューモーダル要素が見つかりません');
    }

    const isFormPreview = currentPreviewOptions.isFormPreview;

    titleEl.textContent = titleText;
    bodyEl.innerHTML = `
      <div class="w-full max-w-[600px] mx-auto space-y-3">
        ${
          isFormPreview
            ? `<div class="bg-primary-50 border border-primary-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span class="text-xs text-primary-900 font-medium">入力中の最新内容で、本番と同じReportLab版PDFを確認できます</span>
                <button type="button" id="modal-inline-open-pdf-btn" class="w-full sm:w-auto text-center px-3 py-2 sm:py-1.5 rounded-lg bg-primary-700 hover:bg-primary-800 text-white text-xs font-bold shrink-0 cursor-pointer">
                  実際のPDFで確認 ↗
                </button>
              </div>`
            : ''
        }
        <p class="sm:hidden text-[11px] text-slate-500 text-center">※紙面は左右にスワイプして全体を確認できます</p>
        <div class="a4-preview-wrapper rounded-lg">
          ${renderA4SheetHtml(data)}
        </div>
      </div>
    `;

    document.getElementById('modal-inline-open-pdf-btn')?.addEventListener('click', (e) => {
      void requestUnsavedPdf(data, 'open', e.currentTarget as HTMLButtonElement);
    });

    modal.classList.remove('hidden');
  } catch (err) {
    console.error('Failed to open sheet preview modal:', err);
    showToast('シートプレビューの表示に失敗しました', 'error');
  }
}

// ==================== 4:3 画像トリミング制御（PC・スマホタッチ対応） ====================

let cropState: CropState = {
  img: null,
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  isDragging: false,
  startX: 0,
  startY: 0,
  onComplete: null,
};

function openImageCropper(file: File, onComplete: (croppedDataUrl: string) => void): void {
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.getElementById('crop-canvas') as HTMLCanvasElement | null;
      const zoomInput = document.getElementById('crop-zoom') as HTMLInputElement | null;
      const modal = document.getElementById('crop-modal');
      if (!canvas || !zoomInput || !modal) return;

      const targetW = 400;
      const targetH = 300;
      canvas.width = targetW;
      canvas.height = targetH;

      const minScale = Math.max(targetW / img.width, targetH / img.height);
      cropState = {
        img,
        scale: minScale,
        offsetX: (targetW - img.width * minScale) / 2,
        offsetY: (targetH - img.height * minScale) / 2,
        isDragging: false,
        startX: 0,
        startY: 0,
        onComplete,
      };

      zoomInput.min = String(minScale * 0.8);
      zoomInput.max = String(minScale * 3.5);
      zoomInput.step = String(minScale * 0.05);
      zoomInput.value = String(minScale);

      drawCropCanvas();
      modal.classList.remove('hidden');
    };
    if (typeof ev.target?.result === 'string') {
      img.src = ev.target.result;
    }
  };
  reader.readAsDataURL(file);
}

function drawCropCanvas(): void {
  const canvas = document.getElementById('crop-canvas') as HTMLCanvasElement | null;
  const ctx = canvas?.getContext('2d');
  const { img, scale, offsetX, offsetY } = cropState;
  if (!canvas || !ctx || !img) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, offsetX, offsetY, img.width * scale, img.height * scale);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(canvas.width / 3, 0);
  ctx.lineTo(canvas.width / 3, canvas.height);
  ctx.moveTo((canvas.width * 2) / 3, 0);
  ctx.lineTo((canvas.width * 2) / 3, canvas.height);
  ctx.moveTo(0, canvas.height / 3);
  ctx.lineTo(canvas.width, canvas.height / 3);
  ctx.moveTo(0, (canvas.height * 2) / 3);
  ctx.lineTo(canvas.width, (canvas.height * 2) / 3);
  ctx.stroke();
}

function initCropEvents(): void {
  const canvas = document.getElementById('crop-canvas') as HTMLCanvasElement | null;
  const zoomInput = document.getElementById('crop-zoom') as HTMLInputElement | null;
  if (!canvas || !zoomInput) return;

  const getPos = (e: PointerEvent): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (canvas.width / rect.width),
      y: (e.clientY - rect.top) * (canvas.height / rect.height),
    };
  };

  canvas.addEventListener('pointerdown', (e: PointerEvent) => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const pos = getPos(e);
    cropState.isDragging = true;
    cropState.startX = pos.x - cropState.offsetX;
    cropState.startY = pos.y - cropState.offsetY;
  });

  canvas.addEventListener('pointermove', (e: PointerEvent) => {
    if (!cropState.isDragging) return;
    e.preventDefault();
    const pos = getPos(e);
    cropState.offsetX = pos.x - cropState.startX;
    cropState.offsetY = pos.y - cropState.startY;
    drawCropCanvas();
  });

  const endDrag = (): void => {
    cropState.isDragging = false;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  zoomInput.addEventListener('input', () => {
    const prevScale = cropState.scale;
    const nextScale = Number(zoomInput.value);
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    cropState.offsetX = cx - ((cx - cropState.offsetX) * nextScale) / prevScale;
    cropState.offsetY = cy - ((cy - cropState.offsetY) * nextScale) / prevScale;
    cropState.scale = nextScale;
    drawCropCanvas();
  });

  const closeCropModal = (): void => {
    document.getElementById('crop-modal')?.classList.add('hidden');
  };

  document.getElementById('crop-cancel-btn')?.addEventListener('click', closeCropModal);
  document.getElementById('crop-close-btn')?.addEventListener('click', closeCropModal);

  document.getElementById('crop-apply-btn')?.addEventListener('click', () => {
    if (!cropState.img) return;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = 640;
    outCanvas.height = 480;
    const ratio = outCanvas.width / canvas.width;
    const outCtx = outCanvas.getContext('2d');
    if (outCtx) {
      outCtx.fillStyle = '#ffffff';
      outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
      outCtx.drawImage(
        cropState.img,
        cropState.offsetX * ratio,
        cropState.offsetY * ratio,
        cropState.img.width * cropState.scale * ratio,
        cropState.img.height * cropState.scale * ratio
      );
      cropState.onComplete?.(outCanvas.toDataURL('image/jpeg', 0.85));
    }
    closeCropModal();
    showToast('写真を 4:3 比率でトリミングしました', 'success');
  });
}

function initGlobalModals(): void {
  const previewModal = document.getElementById('preview-modal');
  document.getElementById('preview-close-btn')?.addEventListener('click', () => {
    previewModal?.classList.add('hidden');
  });

  previewModal?.addEventListener('click', (e) => {
    if (e.target === previewModal) {
      previewModal.classList.add('hidden');
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && previewModal && !previewModal.classList.contains('hidden')) {
      previewModal.classList.add('hidden');
    }
  });

  document.getElementById('preview-open-pdf-btn')?.addEventListener('click', (e) => {
    if (!currentPreviewData) return;
    const btn = e.currentTarget as HTMLButtonElement;
    if (currentPreviewOptions.isFormPreview) {
      void requestUnsavedPdf(currentPreviewData, 'open', btn);
    } else {
      void handleSavedSubmissionPdf(currentPreviewData, 'open', btn);
    }
  });

  document.getElementById('preview-download-pdf-btn')?.addEventListener('click', (e) => {
    if (!currentPreviewData) return;
    const btn = e.currentTarget as HTMLButtonElement;
    if (currentPreviewOptions.isFormPreview) {
      void requestUnsavedPdf(currentPreviewData, 'download', btn);
    } else {
      void handleSavedSubmissionPdf(currentPreviewData, 'download', btn);
    }
  });

  initCropEvents();
}

// ==================== 画面1: 一般ユーザー向け閲覧ページ (/) ====================

function initApprovedListDelegation(): void {
  const app = document.getElementById('app');
  if (!app) return;

  app.addEventListener('click', (e) => {
    const rawTarget = e.target;
    if (!(rawTarget instanceof Element)) return;

    const bulkBtn = rawTarget.closest<HTMLButtonElement>('#viewer-bulk-pdf-btn');
    if (bulkBtn) {
      void requestBundlePdf(viewerCategoryFilter, bulkBtn);
      return;
    }

    if (rawTarget.closest('#viewer-retry-btn')) {
      void renderApprovedListPage();
      return;
    }

    const sheetBtn = rawTarget.closest<HTMLButtonElement>('.viewer-sheet-btn');
    const card = rawTarget.closest<HTMLElement>('.viewer-card');
    if (sheetBtn || card) {
      const idxStr = sheetBtn?.getAttribute('data-idx') ?? card?.getAttribute('data-viewer-idx');
      if (idxStr !== null && idxStr !== undefined) {
        const target = latestApprovedFiltered[Number(idxStr)];
        if (target) {
          openSheetPreviewModal(target, `${target.company_name}（A4企業紹介シート）`, {
            isFormPreview: false,
          });
        } else {
          showToast('対象データの取得に失敗しました。画面を再読み込みしてください。', 'error');
        }
      }
    }
  });

  app.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const rawTarget = e.target;
    if (!(rawTarget instanceof Element)) return;
    if (rawTarget.closest('button, a, input, select, textarea')) return;

    const card = rawTarget.closest<HTMLElement>('.viewer-card');
    if (!card) return;
    e.preventDefault();
    const idxStr = card.getAttribute('data-viewer-idx');
    if (idxStr !== null) {
      const target = latestApprovedFiltered[Number(idxStr)];
      if (target) {
        openSheetPreviewModal(target, `${target.company_name}（A4企業紹介シート）`, {
          isFormPreview: false,
        });
      }
    }
  });

  app.addEventListener('change', (e) => {
    const rawTarget = e.target;
    if (!(rawTarget instanceof HTMLSelectElement)) return;
    if (rawTarget.id === 'viewer-cat-select') {
      viewerCategoryFilter = rawTarget.value;
      void renderApprovedListPage();
    }
  });
}

function renderViewerGatePage(): void {
  const app = document.getElementById('app');
  if (!app) return;

  const isConfigured = currentAuth.viewer_passphrase_configured !== false;

  app.innerHTML = `
    <div class="max-w-md mx-auto mt-4 sm:mt-10 bg-white rounded-2xl border border-slate-200 p-5 sm:p-8 shadow-sm">
      <div class="w-12 h-12 rounded-2xl bg-primary-50 text-primary-700 flex items-center justify-center font-bold text-xl mb-4">
        鍵
      </div>
      <h2 class="text-lg sm:text-xl font-bold text-slate-900">企業紹介冊子の閲覧認証</h2>
      <p class="text-xs sm:text-sm text-slate-500 mt-1.5 leading-relaxed">
        説明会で配布された「閲覧用の合言葉」を入力すると、市役所の承認を受けた参加企業一覧を閲覧できます。
      </p>

      ${
        isConfigured
          ? `<form id="viewer-gate-form" autocomplete="off" class="mt-5 space-y-4">
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">閲覧用の合言葉</label>
                <input type="text" id="viewer-passphrase-input" name="passphrase_code" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" required placeholder="合言葉を入力してください" class="w-full px-3.5 py-3 sm:py-2.5 rounded-xl border border-slate-300 text-base sm:text-sm focus:ring-2 focus:ring-primary-500 focus:outline-none" />
                <p class="text-[11px] text-slate-400 mt-1.5">※合言葉が分からない場合は、配布資料をご確認いただくか市役所担当者までご連絡ください。</p>
              </div>
              <button type="submit" class="w-full py-3 sm:py-2.5 rounded-xl bg-primary-700 hover:bg-primary-800 text-white text-sm font-bold shadow-sm cursor-pointer">
                企業一覧を閲覧する
              </button>
            </form>`
          : `<div class="mt-5 rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900 leading-relaxed">
              現在、閲覧用の合言葉がまだ設定されていないため閲覧できません。管理者画面にログインして合言葉を設定してください。
            </div>`
      }
    </div>
  `;

  document.getElementById('viewer-gate-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('viewer-passphrase-input') as HTMLInputElement;
    try {
      await apiFetch(`${API_BASE}/auth/viewer-login`, {
        method: 'POST',
        body: JSON.stringify({ passphrase: input.value }),
      });
      currentAuth.viewer_authenticated = true;
      renderGlobalHeader();
      showToast('認証に成功しました', 'success');
      await renderApprovedListPage();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '認証に失敗しました', 'error');
    }
  });
}

async function renderApprovedListPage(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) return;

  app.innerHTML = `<div class="text-center py-12 text-slate-500">公開企業データを読み込み中...</div>`;

  let allApproved: CompanySubmission[] = [];
  try {
    const res = await apiFetch<{ items: CompanySubmission[] }>(`${API_BASE}/submissions/approved`);
    allApproved = res.items || [];
  } catch (err) {
    console.error('Failed to fetch approved submissions:', err);
    try {
      const authCheck = await apiFetch<AuthState>(`${API_BASE}/auth/me`);
      if (!authCheck.viewer_authenticated && !authCheck.authenticated) {
        currentAuth = authCheck;
        renderGlobalHeader();
        showToast('閲覧認証の有効期限が切れました。再度合言葉を入力してください。', 'info');
        renderViewerGatePage();
        return;
      }
    } catch (checkErr) {
      console.error('Auth re-check failed:', checkErr);
    }
    app.innerHTML = `
      <div class="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
        <p class="text-sm font-bold text-rose-700">公開企業データの読み込みに失敗しました。</p>
        <p class="text-xs text-slate-500">${escapeHtml(err instanceof Error ? err.message : '通信エラーが発生しました')}</p>
        <button type="button" id="viewer-retry-btn" class="px-4 py-2 rounded-xl bg-primary-700 hover:bg-primary-800 text-white text-xs font-bold cursor-pointer">
          再読み込みする
        </button>
      </div>
    `;
    return;
  }

  const filtered =
    viewerCategoryFilter === 'ALL'
      ? allApproved
      : allApproved.filter((r) => r.industry_category === viewerCategoryFilter);
  latestApprovedFiltered = filtered;

  app.innerHTML = `
    <div class="space-y-4 sm:space-y-6">
      <div class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
          <div>
            <h2 class="text-base sm:text-xl font-bold text-slate-900">参加企業一覧（承認済み公開シート）</h2>
            <p class="text-xs sm:text-sm text-slate-500 mt-1">
              市役所の審査・承認が完了した企業のみ掲載しています。カードまたはボタンをクリックするとA4シートが開きます。
            </p>
          </div>
          <div class="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto">
            <select id="viewer-cat-select" class="w-full sm:w-auto px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-primary-500">
              <option value="ALL" ${viewerCategoryFilter === 'ALL' ? 'selected' : ''}>すべての業種（${allApproved.length}社）</option>
              ${JOB_CATEGORIES.map((cat) => {
                const count = allApproved.filter((r) => r.industry_category === cat).length;
                return `<option value="${escapeHtml(cat)}" ${viewerCategoryFilter === cat ? 'selected' : ''}>${escapeHtml(cat)}（${count}社）</option>`;
              }).join('')}
            </select>
            <button type="button" id="viewer-bulk-pdf-btn" class="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-xl bg-primary-700 hover:bg-primary-800 text-white text-sm font-bold shadow-sm cursor-pointer">
              表示中の業種をまとめてPDF出力（${filtered.length}社）
            </button>
          </div>
        </div>
      </div>

      ${
        filtered.length === 0
          ? `<div class="bg-white rounded-2xl border border-slate-200 p-8 sm:p-10 text-center text-sm text-slate-500">
              該当する業種の承認済み企業データはまだありません。
            </div>`
          : `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
              ${filtered
                .map(
                  (item, idx) => `
                <article data-viewer-idx="${idx}" role="button" tabindex="0" class="viewer-card bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-md hover:border-primary-300 transition flex flex-col justify-between cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary-500">
                  <div>
                    <div class="aspect-[4/3] bg-slate-100 relative overflow-hidden border-b border-slate-100">
                      ${
                        item.photo_data_url
                          ? `<img src="${item.photo_data_url}" alt="${escapeHtml(item.company_name)}" class="w-full h-full object-cover" />`
                          : `<div class="w-full h-full flex items-center justify-center text-slate-400 text-xs">No Photo (4:3)</div>`
                      }
                      <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-primary-700/95 text-white text-xs font-bold shadow-sm">
                        ${escapeHtml(item.industry_category || 'その他')}
                      </span>
                    </div>
                    <div class="p-4">
                      <h3 class="text-base font-bold text-slate-900 mb-1.5 line-clamp-1">${escapeHtml(item.company_name)}</h3>
                      <p class="text-xs text-slate-600 line-clamp-3 mb-3 leading-relaxed">${escapeHtml(item.pr_text || '')}</p>
                      <div class="grid grid-cols-2 gap-2 bg-slate-50 rounded-lg p-2.5 text-xs">
                        <div>
                          <span class="text-slate-400 block text-[10px]">高卒総支給見込</span>
                          <span class="font-bold text-slate-800">${item.starting_salary ? Number(String(item.starting_salary).replace(/,/g, '')).toLocaleString() + '円' : '―'}</span>
                        </div>
                        <div>
                          <span class="text-slate-400 block text-[10px]">年間休日数</span>
                          <span class="font-bold text-slate-800">${item.annual_holidays !== null && item.annual_holidays !== undefined ? item.annual_holidays + '日' : '―'}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div class="px-4 pb-4 pt-1 flex gap-2">
                    <button type="button" data-idx="${idx}" class="viewer-sheet-btn flex-1 px-3 py-2.5 sm:py-2 rounded-xl bg-primary-700 hover:bg-primary-800 text-white text-xs font-bold cursor-pointer">
                      A4シート閲覧・PDF保存
                    </button>
                  </div>
                </article>
              `
                )
                .join('')}
            </div>`
      }
    </div>
  `;
}

// ==================== 画面2: 投稿者・管理者ログイン画面 (/login) ====================

function renderLoginPage(): void {
  const app = document.getElementById('app');
  if (!app) return;

  app.innerHTML = `
    <div class="max-w-md mx-auto mt-4 sm:mt-8 bg-white rounded-2xl border border-slate-200 p-5 sm:p-8 shadow-sm">
      <h2 class="text-lg sm:text-xl font-bold text-slate-900">システムログイン</h2>
      <p class="text-xs sm:text-sm text-slate-500 mt-1">
        企業担当者（投稿者）または市役所管理者のログインID・パスワードを入力してください。
      </p>

      <form id="staff-login-form" class="mt-5 space-y-4">
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">ログインID</label>
          <input type="text" id="login-id-input" required autocomplete="username" placeholder="ログインIDを入力" class="w-full px-3.5 py-3 sm:py-2.5 rounded-xl border border-slate-300 text-base sm:text-sm focus:ring-2 focus:ring-primary-500 focus:outline-none" />
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">パスワード</label>
          <input type="password" id="login-pw-input" required autocomplete="current-password" placeholder="パスワードを入力" class="w-full px-3.5 py-3 sm:py-2.5 rounded-xl border border-slate-300 text-base sm:text-sm focus:ring-2 focus:ring-primary-500 focus:outline-none" />
        </div>
        <button type="submit" class="w-full py-3 sm:py-2.5 rounded-xl bg-primary-700 hover:bg-primary-800 text-white text-sm font-bold shadow-sm cursor-pointer">
          ログインする
        </button>
      </form>

      <div class="mt-6 bg-slate-50 rounded-xl p-3.5 border border-slate-200 text-xs text-slate-600 leading-relaxed">
        ログインID・パスワードをお忘れの場合や、アカウントの新規発行が必要な場合は、市役所担当者までご連絡ください。
      </div>

      <div class="mt-4 text-center">
        <a href="/" class="text-xs text-slate-500 hover:text-primary-700 underline">← 一般閲覧ページへ戻る</a>
      </div>
    </div>
  `;

  document.getElementById('staff-login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const loginId = (document.getElementById('login-id-input') as HTMLInputElement).value;
    const password = (document.getElementById('login-pw-input') as HTMLInputElement).value;

    try {
      const res = await apiFetch<{ redirect_to: string }>(`${API_BASE}/auth/login`, {
        method: 'POST',
        body: JSON.stringify({ login_id: loginId, password }),
      });
      window.location.href = res.redirect_to;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ログインに失敗しました', 'error');
    }
  });
}

// ==================== 共通フォームビルダー（投稿者用 / 管理者編集用） ====================

function buildEditorFormHtml(
  initData: CompanySubmission,
  options: { isAdminMode: boolean }
): string {
  const historyRows: Array<[keyof Omit<RecruitmentRecord, 'yearLabel'>, string]> = [
    ['jobOpenings', '求人数'],
    ['applicants', '応募者数※'],
    ['hired', '採用者数※'],
    ['turnover', '離職者数'],
  ];

  return `
    <div class="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6 items-start">
      <form id="submission-editor-form" class="xl:col-span-7 space-y-4 sm:space-y-5">
        <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-bold text-slate-900 border-l-4 border-primary-600 pl-2.5">1. 企業情報・業種・写真（4:3）</h3>
            ${
              !options.isAdminMode
                ? `<button type="button" id="editor-new-reset-btn" class="text-xs text-primary-700 font-medium hover:underline cursor-pointer">新規作成フォームに切替</button>`
                : `<button type="button" id="admin-edit-cancel-btn" class="text-xs text-slate-500 hover:underline cursor-pointer">編集をキャンセル</button>`
            }
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">企業名 <span class="text-rose-600">*</span></label>
              <input type="text" name="company_name" required value="${escapeHtml(initData.company_name)}" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">主な業種・職種カテゴリ <span class="text-rose-600">*</span></label>
              <select name="industry_category" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary-500">
                ${JOB_CATEGORIES.map((cat) => `<option value="${escapeHtml(cat)}" ${initData.industry_category === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">所在地</label>
              <input type="text" name="address" value="${escapeHtml(initData.address)}" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">連絡先・採用窓口 <span class="text-rose-600">*</span></label>
              <input type="text" name="contact" required value="${escapeHtml(initData.contact)}" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
          </div>

          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">企業WebサイトURL</label>
            <input type="url" name="website_url" value="${escapeHtml(initData.website_url || '')}" placeholder="例：https://example.co.jp" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
          </div>

          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">企業情報（設立・事業内容・従業員数など）</label>
            <textarea name="company_info" rows="3" maxlength="200" placeholder="例：設立：1975年 ／ 従業員数：85名&#10;事業内容：自動車・産業用ロボット向け精密部品の製造・販売" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-primary-500">${escapeHtml(initData.company_info || '')}</textarea>
          </div>

          <div class="bg-slate-50 rounded-xl p-3.5 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <span class="text-xs font-bold text-slate-700 block">職場・社員写真（比率 4:3 トリミング）</span>
              <span class="text-[11px] text-slate-500">画像を選択すると切り抜き・ズーム調整が開きます。</span>
            </div>
            <div class="flex items-center gap-2">
              <label class="flex-1 sm:flex-none text-center px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer">
                画像を選択・トリミング
                <input type="file" id="editor-photo-input" accept="image/*" class="hidden" />
              </label>
              <button type="button" id="editor-photo-clear-btn" class="px-3 py-2 rounded-xl text-xs text-rose-600 hover:bg-rose-50 cursor-pointer">削除</button>
            </div>
          </div>
        </section>

        <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4">
          <h3 class="text-sm font-bold text-slate-900 border-l-4 border-primary-600 pl-2.5">2. 会社アピール・仕事内容・求める能力・先輩メッセージ</h3>
          ${TEXT_FIELD_SPECS.map(
            (f) => `
            <div>
              <div class="flex flex-wrap justify-between items-center gap-1 mb-1">
                <label class="text-xs font-bold text-slate-700">
                  ${f.label}
                  ${f.note ? `<span class="font-normal text-slate-400 ml-1">${f.note}</span>` : ''}
                </label>
                <span id="editor-count-wrap-${f.name}" class="text-[11px] text-slate-400">
                  <span id="editor-count-${f.name}">0</span>字 / 目安 ${f.guide}字（上限 ${f.max}字）
                </span>
              </div>
              <textarea name="${f.name}" maxlength="${f.max}" rows="${f.rows}" placeholder="${escapeHtml(f.placeholder)}" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-primary-500">${escapeHtml(initData[f.name] || '')}</textarea>
            </div>
          `
          ).join('')}
        </section>

        <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4">
          <h3 class="text-sm font-bold text-slate-900 border-l-4 border-primary-600 pl-2.5">3. 労働条件・処遇データ</h3>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">高卒新卒者総支給額見込み（円）<span class="block font-normal text-[10px] text-slate-400">※2026年4月採用分【2026年2月末時点】</span></label>
              <input type="number" name="starting_salary" value="${escapeHtml(initData.starting_salary ?? '')}" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1 sm:mb-[19px]">賞与(2024年)</label>
              <input type="text" name="bonus" value="${escapeHtml(initData.bonus ?? '')}" placeholder="例：年2回（計3.5ヶ月分）" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">月平均 残業時間(2024年)（時間）</label>
              <input type="number" step="0.1" min="0" name="overtime_hours" value="${escapeHtml(initData.overtime_hours ?? '')}" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">年間休日数(2024年)（日）</label>
              <input type="number" min="0" max="366" name="annual_holidays" value="${escapeHtml(initData.annual_holidays ?? '')}" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">年平均 有給取得日数(2024年)（日）</label>
              <input type="number" step="0.1" min="0" name="paid_leave_days" value="${escapeHtml(initData.paid_leave_days ?? '')}" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">平均勤続年数(2024年)（年）</label>
              <input type="number" step="0.1" min="0" name="average_tenure" value="${escapeHtml(initData.average_tenure ?? '')}" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
          </div>
        </section>

        <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-bold text-slate-900 border-l-4 border-primary-600 pl-2.5">4. 採用・定着実績</h3>
            <span class="text-[11px] text-slate-400">※高卒程度の人数</span>
          </div>
          <div class="w-full overflow-x-auto -mx-1 px-1">
            <table class="w-full min-w-[440px] text-xs border-collapse border border-slate-200">
              <thead>
                <tr class="bg-slate-50">
                  <th class="border border-slate-200 px-3 py-2 text-left">項目</th>
                  <th class="border border-slate-200 px-3 py-2 text-center">2025年卒</th>
                  <th class="border border-slate-200 px-3 py-2 text-center">2024年卒</th>
                  <th class="border border-slate-200 px-3 py-2 text-center">2023年卒</th>
                </tr>
              </thead>
              <tbody>
                ${historyRows
                  .map(
                    ([key, label]) => `
                  <tr>
                    <th class="border border-slate-200 px-3 py-2 text-left bg-slate-50/50 font-medium whitespace-nowrap">${label}</th>
                    ${[0, 1, 2]
                      .map((yIdx) => {
                        const yr = ['2025', '2024', '2023'][yIdx];
                        const val = initData.recruitment_history?.[yIdx]?.[key] ?? '';
                        return `<td class="border border-slate-200 p-1.5"><input type="number" min="0" name="${key}_${yr}" value="${escapeHtml(val)}" class="w-full px-2 py-2 sm:py-1.5 rounded-lg border border-slate-300 text-center text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" /></td>`;
                      })
                      .join('')}
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>

        <div class="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sticky bottom-2 sm:bottom-3 z-20">
          <button type="button" id="editor-preview-modal-btn" class="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-bold cursor-pointer">
            プレビュー確認
          </button>
          <div class="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
            ${
              options.isAdminMode
                ? `<button type="button" id="admin-save-changes-btn" class="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-primary-800 hover:bg-primary-900 text-white text-xs sm:text-sm font-bold shadow-xs cursor-pointer">
                    管理者として変更内容を保存
                  </button>`
                : `<button type="button" id="contributor-draft-btn" class="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-xs sm:text-sm font-bold cursor-pointer">
                    下書き保存（draft）
                  </button>
                  <button type="button" id="contributor-submit-btn" class="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-primary-700 hover:bg-primary-800 text-white text-xs sm:text-sm font-bold shadow-xs cursor-pointer">
                    管理者へ提出する（pending）
                  </button>`
            }
          </div>
        </div>
      </form>

      <aside class="xl:col-span-5 xl:sticky xl:top-20 space-y-2">
        <div class="flex items-center justify-between px-1">
          <span class="text-xs font-bold text-slate-600">リアルタイム A4紙面イメージ</span>
          <span class="text-[11px] text-slate-400">自動反映（スマホは横スクロール）</span>
        </div>
        <div id="editor-live-preview" class="a4-preview-wrapper bg-slate-200/70 p-2.5 sm:p-3 rounded-2xl border border-slate-300"></div>
      </aside>
    </div>
  `;
}

function bindEditorFormEvents(
  initData: CompanySubmission,
  options: {
    isAdminMode: boolean;
    onReload: () => Promise<void>;
    onResetNew?: () => void;
    onCancelAdminEdit?: () => void;
  }
): void {
  const formEl = document.getElementById('submission-editor-form') as HTMLFormElement | null;
  if (!formEl) return;

  let photoDataUrl = initData.photo_data_url || '';

  const collectData = (): CompanySubmission => {
    const fd = new FormData(formEl);
    const numOrNull = (key: string): number | null => {
      const v = fd.get(key);
      return v !== null && String(v).trim() !== '' ? Number(v) : null;
    };

    return {
      id: initData.id,
      status: initData.status,
      company_name: String(fd.get('company_name') || '').trim(),
      industry_category: String(fd.get('industry_category') || JOB_CATEGORIES[0]),
      address: String(fd.get('address') || '').trim(),
      contact: String(fd.get('contact') || '').trim(),
      website_url: String(fd.get('website_url') || '').trim(),
      company_info: String(fd.get('company_info') || ''),
      photo_data_url: photoDataUrl,
      pr_text: String(fd.get('pr_text') || ''),
      job_description: String(fd.get('job_description') || ''),
      required_skills: String(fd.get('required_skills') || ''),
      senior_message: String(fd.get('senior_message') || ''),
      starting_salary: String(fd.get('starting_salary') || '').trim(),
      bonus: String(fd.get('bonus') || '').trim(),
      overtime_hours: numOrNull('overtime_hours'),
      annual_holidays: numOrNull('annual_holidays'),
      paid_leave_days: numOrNull('paid_leave_days'),
      average_tenure: numOrNull('average_tenure'),
      recruitment_history: [
        {
          yearLabel: '2025年卒',
          jobOpenings: numOrNull('jobOpenings_2025'),
          applicants: numOrNull('applicants_2025'),
          hired: numOrNull('hired_2025'),
          turnover: numOrNull('turnover_2025'),
        },
        {
          yearLabel: '2024年卒',
          jobOpenings: numOrNull('jobOpenings_2024'),
          applicants: numOrNull('applicants_2024'),
          hired: numOrNull('hired_2024'),
          turnover: numOrNull('turnover_2024'),
        },
        {
          yearLabel: '2023年卒',
          jobOpenings: numOrNull('jobOpenings_2023'),
          applicants: numOrNull('applicants_2023'),
          hired: numOrNull('hired_2023'),
          turnover: numOrNull('turnover_2023'),
        },
      ],
    };
  };

  const refreshLivePreview = (): void => {
    const obj = collectData();
    const previewEl = document.getElementById('editor-live-preview');
    if (previewEl) previewEl.innerHTML = renderA4SheetHtml(obj);

    TEXT_FIELD_SPECS.forEach((spec) => {
      const len = (obj[spec.name] || '').length;
      const c = document.getElementById(`editor-count-${spec.name}`);
      const wrap = document.getElementById(`editor-count-wrap-${spec.name}`);
      if (c) c.textContent = String(len);
      if (wrap) {
        wrap.className =
          len > spec.guide
            ? 'text-[11px] font-bold text-amber-600'
            : 'text-[11px] text-slate-400';
      }
    });
  };

  refreshLivePreview();
  formEl.addEventListener('input', refreshLivePreview);
  formEl.addEventListener('change', refreshLivePreview);

  document.getElementById('editor-photo-input')?.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    openImageCropper(file, (cropped) => {
      photoDataUrl = cropped;
      refreshLivePreview();
    });
    input.value = '';
  });

  document.getElementById('editor-photo-clear-btn')?.addEventListener('click', () => {
    photoDataUrl = '';
    refreshLivePreview();
    showToast('写真を削除しました', 'info');
  });

  document.getElementById('editor-preview-modal-btn')?.addEventListener('click', () => {
    openSheetPreviewModal(collectData(), '【送信前確認】A4企業紹介シート プレビュー', {
      isFormPreview: true,
    });
  });

  document.getElementById('editor-new-reset-btn')?.addEventListener('click', () => {
    options.onResetNew?.();
  });

  document.getElementById('admin-edit-cancel-btn')?.addEventListener('click', () => {
    options.onCancelAdminEdit?.();
  });

  const handleContributorSave = async (action: 'draft' | 'submit'): Promise<void> => {
    const payload = collectData();
    if (!payload.company_name) {
      showToast('企業名を入力してください', 'error');
      return;
    }
    try {
      const res = await apiFetch<{ message: string }>(`${API_BASE}/contributor/submissions`, {
        method: 'POST',
        body: JSON.stringify({ ...payload, action }),
      });
      showToast(res.message, 'success');
      editingSubmission = null;
      await options.onReload();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存に失敗しました', 'error');
    }
  };

  document.getElementById('contributor-draft-btn')?.addEventListener('click', () => {
    void handleContributorSave('draft');
  });
  document.getElementById('contributor-submit-btn')?.addEventListener('click', () => {
    void handleContributorSave('submit');
  });

  document.getElementById('admin-save-changes-btn')?.addEventListener('click', async () => {
    const payload = collectData();
    if (!payload.id || !payload.company_name) {
      showToast('企業名を入力してください', 'error');
      return;
    }
    try {
      const res = await apiFetch<{ message: string }>(`${API_BASE}/admin/submissions/${payload.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      showToast(res.message, 'success');
      editingSubmission = null;
      await options.onReload();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新に失敗しました', 'error');
    }
  });
}

// ==================== 画面3: 投稿者専用ページ (/post) ====================

async function renderPostPage(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) return;

  app.innerHTML = `<div class="text-center py-12 text-slate-500">投稿データを読み込み中...</div>`;

  const res = await apiFetch<{ items: CompanySubmission[] }>(`${API_BASE}/contributor/submissions`);
  const mySubmissions = res.items || [];

  const blankSubmission: CompanySubmission = {
    status: 'draft',
    company_name: currentAuth.user?.company_name || '',
    industry_category: JOB_CATEGORIES[0],
    address: '',
    contact: '',
    website_url: '',
    company_info: '',
    photo_data_url: '',
    pr_text: '',
    job_description: '',
    required_skills: '',
    senior_message: '',
    starting_salary: '',
    bonus: '',
    overtime_hours: null,
    annual_holidays: null,
    paid_leave_days: null,
    average_tenure: null,
    recruitment_history: [
      { yearLabel: '2025年卒', jobOpenings: null, applicants: null, hired: null, turnover: null },
      { yearLabel: '2024年卒', jobOpenings: null, applicants: null, hired: null, turnover: null },
      { yearLabel: '2023年卒', jobOpenings: null, applicants: null, hired: null, turnover: null },
    ],
  };

  const targetFormData = editingSubmission || blankSubmission;

  app.innerHTML = `
    <div class="space-y-5 sm:space-y-6">
      <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h2 class="text-base sm:text-lg font-bold text-slate-900">投稿者マイページ（作成履歴・ステータス確認）</h2>
            <p class="text-xs text-slate-500 mt-0.5">
              「下書き」は管理者にはまだ見えません。「管理者へ提出する」を押すと審査待ち（pending）になります。
            </p>
          </div>
          <button type="button" id="post-new-btn" class="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-xl bg-primary-700 hover:bg-primary-800 text-white text-xs font-bold cursor-pointer shrink-0">
            ＋ 新規シート作成
          </button>
        </div>

        ${
          mySubmissions.length === 0
            ? `<div class="bg-slate-50 rounded-xl p-4 text-xs text-slate-500 text-center">まだ作成されたデータはありません。下のフォームから作成してください。</div>`
            : `<div class="w-full overflow-x-auto -mx-1 px-1">
                <table class="w-full min-w-[580px] text-sm text-left border-collapse">
                  <thead>
                    <tr class="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                      <th class="py-2.5 px-3">現在のステータス</th>
                      <th class="py-2.5 px-3">企業名</th>
                      <th class="py-2.5 px-3">業種</th>
                      <th class="py-2.5 px-3">更新日時</th>
                      <th class="py-2.5 px-3 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100">
                    ${mySubmissions
                      .map(
                        (item) => `
                      <tr class="${editingSubmission?.id === item.id ? 'bg-primary-50/60' : ''}">
                        <td class="py-3 px-3 whitespace-nowrap">
                          ${getStatusBadgeHtml(item.status)}
                          ${
                            item.status === 'rejected' && item.reject_reason
                              ? `<div class="text-[11px] text-rose-600 mt-1 font-medium whitespace-normal max-w-[220px]">差し戻し理由: ${escapeHtml(item.reject_reason)}</div>`
                              : ''
                          }
                        </td>
                        <td class="py-3 px-3 font-bold text-slate-900">${escapeHtml(item.company_name)}</td>
                        <td class="py-3 px-3 text-xs text-slate-600 whitespace-nowrap">${escapeHtml(item.industry_category)}</td>
                        <td class="py-3 px-3 text-xs text-slate-500 whitespace-nowrap">${escapeHtml(item.updated_at || '-')}</td>
                        <td class="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                          <button type="button" data-id="${item.id}" class="my-preview-btn px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium cursor-pointer">
                            プレビュー
                          </button>
                          <button type="button" data-id="${item.id}" class="my-edit-btn px-3 py-1.5 rounded-lg bg-primary-700 hover:bg-primary-800 text-white text-xs font-bold cursor-pointer">
                            ${item.status === 'rejected' ? '修正して再提出' : '編集する'}
                          </button>
                        </td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
      </section>

      <div class="bg-primary-50 border border-primary-200 rounded-xl px-4 py-2.5 text-xs font-bold text-primary-900">
        ${
          editingSubmission?.id
            ? `編集中：「${escapeHtml(editingSubmission.company_name)}」（ID: ${editingSubmission.id}）`
            : '新規企業紹介シートの作成モード'
        }
      </div>

      ${buildEditorFormHtml(targetFormData, { isAdminMode: false })}
    </div>
  `;

  document.getElementById('post-new-btn')?.addEventListener('click', () => {
    editingSubmission = null;
    void renderPostPage();
  });

  document.querySelectorAll<HTMLButtonElement>('.my-preview-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-id'));
      const target = mySubmissions.find((s) => s.id === id);
      if (target) {
        openSheetPreviewModal(target, `${target.company_name}（プレビュー）`, {
          isFormPreview: false,
        });
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.my-edit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-id'));
      const target = mySubmissions.find((s) => s.id === id);
      if (target) {
        editingSubmission = JSON.parse(JSON.stringify(target)) as CompanySubmission;
        void renderPostPage();
        window.scrollTo({ top: 320, behavior: 'smooth' });
      }
    });
  });

  bindEditorFormEvents(targetFormData, {
    isAdminMode: false,
    onReload: renderPostPage,
    onResetNew: () => {
      editingSubmission = null;
      void renderPostPage();
    },
  });
}

// ==================== 画面4: 管理者専用ページ (/admin) ====================

async function renderAdminPage(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) return;

  app.innerHTML = `<div class="text-center py-12 text-slate-500">管理者データを読み込み中...</div>`;

  const [subRes, userRes, passRes] = await Promise.all([
    apiFetch<{ items: CompanySubmission[] }>(`${API_BASE}/admin/submissions`),
    apiFetch<{ users: ManagedUser[] }>(`${API_BASE}/admin/users`),
    apiFetch<{ passphrase: string; updated_at: string }>(`${API_BASE}/admin/settings/viewer-passphrase`),
  ]);

  const submissions = subRes.items || [];
  const users = userRes.users || [];
  const viewerPassphrase = passRes.passphrase || '';
  const viewerPassUpdatedAt = passRes.updated_at || '';

  const pendingCount = submissions.filter((s) => s.status === 'pending').length;
  const approvedCount = submissions.filter((s) => s.status === 'approved').length;
  const rejectedCount = submissions.filter((s) => s.status === 'rejected').length;

  const filteredSubs = submissions.filter((s) => {
    const matchStatus = adminStatusFilter === 'ALL' || s.status === adminStatusFilter;
    const matchCat = adminCategoryFilter === 'ALL' || s.industry_category === adminCategoryFilter;
    return matchStatus && matchCat;
  });

  app.innerHTML = `
    <div class="space-y-5 sm:space-y-6">
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4">
        <div class="bg-white rounded-2xl border border-amber-200 p-3.5 sm:p-4 shadow-xs">
          <div class="text-[11px] sm:text-xs text-amber-700 font-bold">承認待ち（pending）</div>
          <div class="text-xl sm:text-2xl font-bold text-amber-600 mt-1">${pendingCount}<span class="text-xs font-normal ml-1">件</span></div>
        </div>
        <div class="bg-white rounded-2xl border border-emerald-200 p-3.5 sm:p-4 shadow-xs">
          <div class="text-[11px] sm:text-xs text-emerald-700 font-bold">承認済み（approved）</div>
          <div class="text-xl sm:text-2xl font-bold text-emerald-600 mt-1">${approvedCount}<span class="text-xs font-normal ml-1">件</span></div>
        </div>
        <div class="bg-white rounded-2xl border border-rose-200 p-3.5 sm:p-4 shadow-xs">
          <div class="text-[11px] sm:text-xs text-rose-700 font-bold">差し戻し中（rejected）</div>
          <div class="text-xl sm:text-2xl font-bold text-rose-600 mt-1">${rejectedCount}<span class="text-xs font-normal ml-1">件</span></div>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-xs">
          <div class="text-[11px] sm:text-xs text-slate-500 font-bold">登録アカウント数</div>
          <div class="text-xl sm:text-2xl font-bold text-slate-800 mt-1">${users.length}<span class="text-xs font-normal ml-1">名</span></div>
        </div>
      </div>

      <div class="flex flex-col sm:flex-row gap-2 border-b border-slate-200 pb-2">
        <button type="button" id="tab-submissions-btn" class="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-xl text-xs sm:text-sm font-bold cursor-pointer ${adminTab === 'submissions' ? 'bg-primary-700 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}">
          提出データの審査・承認管理
        </button>
        <button type="button" id="tab-users-btn" class="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-xl text-xs sm:text-sm font-bold cursor-pointer ${adminTab === 'users' ? 'bg-primary-700 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}">
          アカウント・合言葉管理
        </button>
      </div>

      ${
        adminTab === 'submissions'
          ? `
            ${
              editingSubmission
                ? `<div class="space-y-3">
                    <div class="bg-primary-50 border border-primary-200 rounded-xl px-4 py-3 text-xs font-bold text-primary-900">
                      【管理者編集モード】「${escapeHtml(editingSubmission.company_name)}」の内容を書き換えています
                    </div>
                    ${buildEditorFormHtml(editingSubmission, { isAdminMode: true })}
                  </div>`
                : `<section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4">
                    <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div>
                        <h2 class="text-base font-bold text-slate-900">提出データ審査一覧（下書きは非表示）</h2>
                        <p class="text-xs text-slate-500 mt-0.5">内容のプレビュー確認・直接編集・承認（公開）・拒否（差し戻し）が行えます。</p>
                      </div>
                      <div class="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                        <select id="admin-status-filter" class="w-full sm:w-auto px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-xs font-medium">
                          <option value="pending" ${adminStatusFilter === 'pending' ? 'selected' : ''}>承認待ちのみ（${pendingCount}）</option>
                          <option value="approved" ${adminStatusFilter === 'approved' ? 'selected' : ''}>承認済みのみ（${approvedCount}）</option>
                          <option value="rejected" ${adminStatusFilter === 'rejected' ? 'selected' : ''}>拒否のみ（${rejectedCount}）</option>
                          <option value="ALL" ${adminStatusFilter === 'ALL' ? 'selected' : ''}>すべて表示（${submissions.length}）</option>
                        </select>
                        <select id="admin-cat-filter" class="w-full sm:w-auto px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-xs font-medium">
                          <option value="ALL" ${adminCategoryFilter === 'ALL' ? 'selected' : ''}>すべての業種</option>
                          ${JOB_CATEGORIES.map((cat) => `<option value="${escapeHtml(cat)}" ${adminCategoryFilter === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`).join('')}
                        </select>
                        <button type="button" id="admin-bulk-pdf-btn" class="w-full sm:w-auto px-3.5 py-2.5 sm:py-2 rounded-xl bg-primary-700 hover:bg-primary-800 text-white text-xs font-bold cursor-pointer">
                          選択業種の承認済みPDF一括出力
                        </button>
                      </div>
                    </div>

                    ${
                      filteredSubs.length === 0
                        ? `<div class="bg-slate-50 rounded-xl p-8 text-center text-sm text-slate-500">該当する提出データはありません。</div>`
                        : `<div class="w-full overflow-x-auto -mx-1 px-1">
                            <table class="w-full min-w-[660px] text-sm text-left border-collapse">
                              <thead>
                                <tr class="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                                  <th class="py-2.5 px-3">ステータス</th>
                                  <th class="py-2.5 px-3">企業名（投稿ID）</th>
                                  <th class="py-2.5 px-3">業種</th>
                                  <th class="py-2.5 px-3">更新日時</th>
                                  <th class="py-2.5 px-3 text-right">審査・操作</th>
                                </tr>
                              </thead>
                              <tbody class="divide-y divide-slate-100">
                                ${filteredSubs
                                  .map(
                                    (item) => `
                                  <tr class="hover:bg-slate-50/70">
                                    <td class="py-3 px-3 whitespace-nowrap">${getStatusBadgeHtml(item.status)}</td>
                                    <td class="py-3 px-3">
                                      <div class="font-bold text-slate-900">${escapeHtml(item.company_name)}</div>
                                      <div class="text-[11px] text-slate-400">投稿者ID: ${escapeHtml(item.author_login_id || '-')}</div>
                                    </td>
                                    <td class="py-3 px-3 text-xs text-slate-600 whitespace-nowrap">${escapeHtml(item.industry_category)}</td>
                                    <td class="py-3 px-3 text-xs text-slate-500 whitespace-nowrap">${escapeHtml(item.updated_at || '-')}</td>
                                    <td class="py-3 px-3 text-right whitespace-nowrap">
                                      <div class="inline-flex flex-wrap justify-end gap-1.5">
                                        <button type="button" data-id="${item.id}" class="adm-preview-btn px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium cursor-pointer">
                                          プレビュー
                                        </button>
                                        <button type="button" data-id="${item.id}" class="adm-edit-btn px-2.5 py-1.5 rounded-lg bg-primary-50 hover:bg-primary-100 text-primary-800 text-xs font-bold cursor-pointer">
                                          編集
                                        </button>
                                        ${
                                          item.status !== 'approved'
                                            ? `<button type="button" data-id="${item.id}" class="adm-approve-btn px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer">
                                                承認
                                              </button>`
                                            : ''
                                        }
                                        ${
                                          item.status !== 'rejected'
                                            ? `<button type="button" data-id="${item.id}" class="adm-reject-btn px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer">
                                                拒否
                                              </button>`
                                            : ''
                                        }
                                      </div>
                                    </td>
                                  </tr>
                                `
                                  )
                                  .join('')}
                              </tbody>
                            </table>
                          </div>`
                    }
                  </section>`
            }
          `
          : `
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
              <section class="lg:col-span-12 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-3">
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 class="text-base font-bold text-slate-900 border-l-4 border-primary-600 pl-2.5">一般閲覧用の合言葉（閲覧パスワード）設定</h2>
                    <p class="text-xs text-slate-500 mt-1">高校生など一般閲覧者が公開一覧を開くときに入力する合言葉です。変更すると以前の閲覧認証は無効化されます。</p>
                  </div>
                  <div class="flex items-center gap-2 shrink-0">
                    ${
                      viewerPassphrase
                        ? `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">設定済み</span>`
                        : `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">未設定（閲覧停止中）</span>`
                    }
                    ${
                      viewerPassUpdatedAt
                        ? `<span class="text-[11px] text-slate-400">更新: ${escapeHtml(viewerPassUpdatedAt)}</span>`
                        : ''
                    }
                  </div>
                </div>
                <form id="viewer-passphrase-form" class="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
                  <div class="flex-1">
                    <label class="block text-xs font-bold text-slate-700 mb-1">現在の合言葉（そのまま書き換えて更新できます）</label>
                    <input type="text" id="viewer-passphrase-setting-input" value="${escapeHtml(viewerPassphrase)}" placeholder="例：説明会用の合言葉を入力" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
                  </div>
                  <div class="flex gap-2">
                    <button type="submit" class="flex-1 sm:flex-none px-4 py-2.5 sm:py-2 rounded-xl bg-primary-700 hover:bg-primary-800 text-white text-xs sm:text-sm font-bold whitespace-nowrap cursor-pointer">
                      合言葉を保存
                    </button>
                    <button type="button" id="viewer-passphrase-clear-btn" data-armed="false" class="px-3.5 py-2.5 sm:py-2 rounded-xl bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-700 text-xs sm:text-sm font-medium whitespace-nowrap cursor-pointer">
                      クリア（停止）
                    </button>
                  </div>
                </form>
              </section>

              <section class="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4">
                <h2 class="text-base font-bold text-slate-900 border-l-4 border-primary-600 pl-2.5">投稿者アカウント新規発行</h2>
                <p class="text-xs text-slate-500">企業担当者向けのログインIDと初期パスワードを発行します（パスワードはハッシュ化して保存されます）。</p>
                <form id="admin-create-user-form" class="space-y-3">
                  <div>
                    <label class="block text-xs font-bold text-slate-700 mb-1">企業名（初期値）</label>
                    <input type="text" id="new-user-company" placeholder="例：株式会社○○工業" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-slate-700 mb-1">ログインID <span class="text-rose-600">*</span></label>
                    <input type="text" id="new-user-id" required placeholder="半角英数字のログインID" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-slate-700 mb-1">初期パスワード（4文字以上） <span class="text-rose-600">*</span></label>
                    <input type="text" id="new-user-pw" required placeholder="推測されにくいパスワード" class="w-full px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
                  </div>
                  <button type="submit" class="w-full py-2.5 rounded-xl bg-primary-700 hover:bg-primary-800 text-white text-xs sm:text-sm font-bold cursor-pointer">
                    投稿者アカウントを発行する
                  </button>
                </form>
              </section>

              <section class="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-4">
                <h2 class="text-base font-bold text-slate-900">登録アカウント一覧・ID/パスワード変更・削除</h2>
                <div class="w-full overflow-x-auto -mx-1 px-1">
                  <table class="w-full min-w-[540px] text-sm text-left border-collapse">
                    <thead>
                      <tr class="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                        <th class="py-2.5 px-3">ロール</th>
                        <th class="py-2.5 px-3">ログインID</th>
                        <th class="py-2.5 px-3">所属・企業名</th>
                        <th class="py-2.5 px-3 text-right">アカウント管理</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100">
                      ${users
                        .map(
                          (u) => `
                        <tr>
                          <td class="py-3 px-3 whitespace-nowrap">
                            <span class="px-2 py-0.5 rounded-md text-xs font-bold ${u.role === 'admin' ? 'bg-primary-100 text-primary-900' : 'bg-emerald-100 text-emerald-800'}">
                              ${u.role === 'admin' ? '管理者' : '投稿者'}
                            </span>
                          </td>
                          <td class="py-3 px-3 font-bold text-slate-900 whitespace-nowrap">
                            ${escapeHtml(u.login_id)}
                            ${currentAuth.user?.id === u.id ? '<span class="ml-1 text-[10px] font-medium text-primary-700">(ログイン中)</span>' : ''}
                          </td>
                          <td class="py-3 px-3 text-xs text-slate-600">${escapeHtml(u.company_name || '-')}</td>
                          <td class="py-3 px-3 text-right whitespace-nowrap">
                            <div class="inline-flex items-center gap-1.5">
                              <button type="button" data-uid="${u.id}" data-login="${escapeHtml(u.login_id)}" data-company="${escapeHtml(u.company_name || '')}" data-role="${u.role}" class="adm-edit-user-btn px-3 py-1.5 rounded-lg bg-primary-50 hover:bg-primary-100 text-primary-800 text-xs font-bold cursor-pointer">
                                ID・PW変更
                              </button>
                              ${
                                u.role === 'contributor'
                                  ? `<button type="button" data-uid="${u.id}" data-login="${escapeHtml(u.login_id)}" data-company="${escapeHtml(u.company_name || '')}" class="adm-delete-user-btn px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer">
                                      削除
                                    </button>`
                                  : `<span class="px-2 py-1.5 text-[11px] text-slate-400">削除不可</span>`
                              }
                            </div>
                          </td>
                        </tr>
                      `
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          `
      }
    </div>
  `;

  document.getElementById('tab-submissions-btn')?.addEventListener('click', () => {
    adminTab = 'submissions';
    editingSubmission = null;
    void renderAdminPage();
  });
  document.getElementById('tab-users-btn')?.addEventListener('click', () => {
    adminTab = 'users';
    editingSubmission = null;
    void renderAdminPage();
  });

  if (adminTab === 'submissions') {
    if (editingSubmission) {
      bindEditorFormEvents(editingSubmission, {
        isAdminMode: true,
        onReload: renderAdminPage,
        onCancelAdminEdit: () => {
          editingSubmission = null;
          void renderAdminPage();
        },
      });
    } else {
      document.getElementById('admin-status-filter')?.addEventListener('change', (e) => {
        adminStatusFilter = (e.target as HTMLSelectElement).value as typeof adminStatusFilter;
        void renderAdminPage();
      });

      document.getElementById('admin-cat-filter')?.addEventListener('change', (e) => {
        adminCategoryFilter = (e.target as HTMLSelectElement).value;
        void renderAdminPage();
      });

      document.getElementById('admin-bulk-pdf-btn')?.addEventListener('click', (e) => {
        void requestBundlePdf(adminCategoryFilter, e.currentTarget as HTMLButtonElement);
      });

      document.querySelectorAll<HTMLButtonElement>('.adm-preview-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = Number(btn.getAttribute('data-id'));
          const target = submissions.find((s) => s.id === id);
          if (target) {
            openSheetPreviewModal(target, `${target.company_name}（管理者プレビュー）`, {
              isFormPreview: false,
            });
          }
        });
      });

      document.querySelectorAll<HTMLButtonElement>('.adm-edit-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = Number(btn.getAttribute('data-id'));
          const target = submissions.find((s) => s.id === id);
          if (target) {
            editingSubmission = JSON.parse(JSON.stringify(target)) as CompanySubmission;
            void renderAdminPage();
          }
        });
      });

      document.querySelectorAll<HTMLButtonElement>('.adm-approve-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = Number(btn.getAttribute('data-id'));
          try {
            const res = await apiFetch<{ message: string }>(`${API_BASE}/admin/submissions/${id}/approve`, {
              method: 'POST',
            });
            showToast(res.message, 'success');
            void renderAdminPage();
          } catch (err) {
            showToast(err instanceof Error ? err.message : '承認に失敗しました', 'error');
          }
        });
      });

      document.querySelectorAll<HTMLButtonElement>('.adm-reject-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = Number(btn.getAttribute('data-id'));
          const target = submissions.find((s) => s.id === id);
          if (!target) return;

          const modal = document.getElementById('reject-modal');
          const nameEl = document.getElementById('reject-target-name');
          const reasonInput = document.getElementById('reject-reason-input') as HTMLTextAreaElement;
          const confirmBtn = document.getElementById('reject-confirm-btn');
          const cancelBtn = document.getElementById('reject-cancel-btn');
          if (!modal || !nameEl || !reasonInput || !confirmBtn || !cancelBtn) return;

          nameEl.textContent = `対象企業：${target.company_name}`;
          reasonInput.value = '';
          modal.classList.remove('hidden');

          const cleanup = (): void => {
            modal.classList.add('hidden');
            confirmBtn.onclick = null;
            cancelBtn.onclick = null;
          };

          cancelBtn.onclick = cleanup;
          confirmBtn.onclick = async () => {
            try {
              const res = await apiFetch<{ message: string }>(`${API_BASE}/admin/submissions/${id}/reject`, {
                method: 'POST',
                body: JSON.stringify({ reason: reasonInput.value }),
              });
              cleanup();
              showToast(res.message, 'info');
              void renderAdminPage();
            } catch (err) {
              showToast(err instanceof Error ? err.message : '差し戻しに失敗しました', 'error');
            }
          };
        });
      });
    }
  } else {
    document.getElementById('viewer-passphrase-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const passphrase = (document.getElementById('viewer-passphrase-setting-input') as HTMLInputElement).value.trim();
      if (!passphrase) {
        showToast('合言葉を入力してください（停止する場合は「クリア（停止）」を使用してください）', 'error');
        return;
      }
      try {
        const res = await apiFetch<{ message: string; passphrase: string }>(
          `${API_BASE}/admin/settings/viewer-passphrase`,
          {
            method: 'PUT',
            body: JSON.stringify({ passphrase }),
          }
        );
        currentAuth.viewer_passphrase_configured = Boolean(res.passphrase);
        showToast(res.message, 'success');
        void renderAdminPage();
      } catch (err) {
        showToast(err instanceof Error ? err.message : '合言葉の更新に失敗しました', 'error');
      }
    });

    const clearPassBtn = document.getElementById('viewer-passphrase-clear-btn') as HTMLButtonElement | null;
    clearPassBtn?.addEventListener('click', async () => {
      if (clearPassBtn.getAttribute('data-armed') !== 'true') {
        clearPassBtn.setAttribute('data-armed', 'true');
        clearPassBtn.textContent = 'もう一度押してクリア';
        clearPassBtn.className =
          'px-3.5 py-2.5 sm:py-2 rounded-xl bg-rose-600 text-white text-xs sm:text-sm font-bold whitespace-nowrap cursor-pointer';
        return;
      }
      try {
        const res = await apiFetch<{ message: string }>(
          `${API_BASE}/admin/settings/viewer-passphrase`,
          {
            method: 'PUT',
            body: JSON.stringify({ passphrase: '' }),
          }
        );
        currentAuth.viewer_passphrase_configured = false;
        showToast(res.message, 'info');
        void renderAdminPage();
      } catch (err) {
        showToast(err instanceof Error ? err.message : '合言葉のクリアに失敗しました', 'error');
      }
    });

    document.getElementById('admin-create-user-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const company_name = (document.getElementById('new-user-company') as HTMLInputElement).value;
      const login_id = (document.getElementById('new-user-id') as HTMLInputElement).value;
      const password = (document.getElementById('new-user-pw') as HTMLInputElement).value;

      try {
        const res = await apiFetch<{ message: string }>(`${API_BASE}/admin/users`, {
          method: 'POST',
          body: JSON.stringify({ company_name, login_id, password }),
        });
        showToast(res.message, 'success');
        void renderAdminPage();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'アカウント発行に失敗しました', 'error');
      }
    });

    document.querySelectorAll<HTMLButtonElement>('.adm-edit-user-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = Number(btn.getAttribute('data-uid'));
        const loginId = btn.getAttribute('data-login') || '';
        const companyName = btn.getAttribute('data-company') || '';
        const role = btn.getAttribute('data-role') === 'admin' ? '管理者' : '投稿者（企業）';

        const modal = document.getElementById('edit-user-modal');
        const infoEl = document.getElementById('edit-user-target-info');
        const idInput = document.getElementById('edit-user-login-id') as HTMLInputElement;
        const companyInput = document.getElementById('edit-user-company-name') as HTMLInputElement;
        const pwInput = document.getElementById('edit-user-password') as HTMLInputElement;
        const confirmBtn = document.getElementById('edit-user-confirm-btn');
        const cancelBtn = document.getElementById('edit-user-cancel-btn');
        if (!modal || !infoEl || !idInput || !companyInput || !pwInput || !confirmBtn || !cancelBtn) return;

        infoEl.textContent = `対象ロール：${role} ／ 現在のID：${loginId}`;
        idInput.value = loginId;
        companyInput.value = companyName;
        pwInput.value = '';
        modal.classList.remove('hidden');

        const cleanup = (): void => {
          modal.classList.add('hidden');
          confirmBtn.onclick = null;
          cancelBtn.onclick = null;
        };

        cancelBtn.onclick = cleanup;
        confirmBtn.onclick = async () => {
          try {
            const res = await apiFetch<{
              message: string;
              updated_self: boolean;
              login_id: string;
              company_name: string;
            }>(`${API_BASE}/admin/users/${uid}`, {
              method: 'PUT',
              body: JSON.stringify({
                login_id: idInput.value.trim(),
                company_name: companyInput.value.trim(),
                new_password: pwInput.value.trim(),
              }),
            });
            if (res.updated_self && currentAuth.user) {
              currentAuth.user.login_id = res.login_id;
              currentAuth.user.company_name = res.company_name;
              renderGlobalHeader();
            }
            cleanup();
            showToast(res.message, 'success');
            void renderAdminPage();
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'アカウント更新に失敗しました', 'error');
          }
        };
      });
    });

    document.querySelectorAll<HTMLButtonElement>('.adm-delete-user-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = Number(btn.getAttribute('data-uid'));
        const loginId = btn.getAttribute('data-login') || '';
        const companyName = btn.getAttribute('data-company') || '';

        const modal = document.getElementById('delete-user-modal');
        const infoEl = document.getElementById('delete-user-target-info');
        const confirmBtn = document.getElementById('delete-user-confirm-btn');
        const cancelBtn = document.getElementById('delete-user-cancel-btn');
        if (!modal || !infoEl || !confirmBtn || !cancelBtn) return;

        infoEl.textContent = `企業アカウント「${loginId}」${companyName ? `（${companyName}）` : ''}をデータベースから完全に削除します。このアカウントに紐づく投稿データとPDFファイルもすべて削除されます。よろしいですか？`;
        modal.classList.remove('hidden');

        const cleanup = (): void => {
          modal.classList.add('hidden');
          confirmBtn.onclick = null;
          cancelBtn.onclick = null;
        };

        cancelBtn.onclick = cleanup;
        confirmBtn.onclick = async () => {
          try {
            const res = await apiFetch<{ message: string }>(`${API_BASE}/admin/users/${uid}`, {
              method: 'DELETE',
            });
            cleanup();
            showToast(res.message, 'info');
            void renderAdminPage();
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'アカウント削除に失敗しました', 'error');
          }
        };
      });
    });
  }
}

// ==================== アプリケーション起動・URLルーティング ====================

async function bootstrap(): Promise<void> {
  initGlobalModals();
  initApprovedListDelegation();

  try {
    currentAuth = await apiFetch<AuthState>(`${API_BASE}/auth/me`);
  } catch (e) {
    currentAuth = {
      authenticated: false,
      viewer_authenticated: false,
      role: null,
      user: null,
    };
  }

  renderGlobalHeader();

  const path = window.location.pathname;

  if (path === '/admin') {
    if (!currentAuth.authenticated || currentAuth.role !== 'admin') {
      window.location.href = '/login';
      return;
    }
    await renderAdminPage();
  } else if (path === '/post') {
    if (!currentAuth.authenticated || currentAuth.role !== 'contributor') {
      window.location.href = '/login';
      return;
    }
    await renderPostPage();
  } else if (path === '/login') {
    if (currentAuth.authenticated && currentAuth.role === 'admin') {
      window.location.href = '/admin';
      return;
    }
    if (currentAuth.authenticated && currentAuth.role === 'contributor') {
      window.location.href = '/post';
      return;
    }
    renderLoginPage();
  } else {
    if (!currentAuth.viewer_authenticated && !currentAuth.authenticated) {
      renderViewerGatePage();
      return;
    }
    await renderApprovedListPage();
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', () => void bootstrap());
} else {
  void bootstrap();
}