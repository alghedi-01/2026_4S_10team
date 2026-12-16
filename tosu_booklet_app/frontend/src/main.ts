/**
 * ============================================================================
 * 市内企業紹介デジタル冊子システム - 本番実装版フロントエンド (src/main.ts)
 * ============================================================================
 * 【URL構成と権限】
 * - /      : 一般ユーザー向け閲覧ページ（合言葉ログイン後、approvedデータのみ表示）
 * - /login : 投稿者（contributor）・管理者（admin）用ログイン画面
 * - /post  : 投稿者専用ページ（作成・編集・下書き保存・提出・ステータス確認）
 * - /admin : 管理者専用ページ（審査・編集・承認/拒否・アカウント新規発行・PW強制リセット）
 * ============================================================================
 */

// ==================== 型定義 ====================

export type UserRole = 'admin' | 'contributor';

export type SubmissionStatus = 'draft' | 'pending' | 'approved' | 'rejected';

export interface AuthState {
  authenticated: boolean;
  viewer_authenticated: boolean;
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
  role: null,
  user: null,
};

let currentPreviewData: CompanySubmission | null = null;
let viewerCategoryFilter = 'ALL';
let adminStatusFilter: 'ALL' | 'pending' | 'approved' | 'rejected' = 'pending';
let adminCategoryFilter = 'ALL';
let adminTab: 'submissions' | 'users' = 'submissions';
let editingSubmission: CompanySubmission | null = null;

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
        ? 'bg-indigo-100 text-indigo-800'
        : 'bg-emerald-100 text-emerald-800';
    const dashboardPath = currentAuth.role === 'admin' ? '/admin' : '/post';
    const dashboardLabel = currentAuth.role === 'admin' ? '管理者画面へ' : '投稿者マイページへ';

    rightControls = `
      <div class="flex flex-wrap items-center gap-2 sm:gap-3">
        <a href="/" class="px-3 py-1.5 rounded-lg text-xs font-medium ${path === '/' ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-600 hover:bg-slate-100'}">
          公開一覧（/）
        </a>
        <a href="${dashboardPath}" class="px-3 py-1.5 rounded-lg text-xs font-medium ${path === dashboardPath ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-600 hover:bg-slate-100'}">
          ${dashboardLabel}
        </a>
        <div class="flex items-center gap-1.5 pl-2 border-l border-slate-200">
          <span class="px-2 py-0.5 rounded-md text-[11px] font-bold ${roleBadgeColor}">${roleLabel}</span>
          <span class="text-xs font-bold text-slate-700">${escapeHtml(currentAuth.user.login_id)}</span>
        </div>
        <button type="button" id="header-logout-btn" class="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer">
          ログアウト
        </button>
      </div>
    `;
  } else if (currentAuth.viewer_authenticated) {
    rightControls = `
      <div class="flex flex-wrap items-center gap-2">
        <span class="px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
          一般閲覧認証済み
        </span>
        <a href="/login" class="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white">
          企業・市役所ログイン
        </a>
        <button type="button" id="header-logout-btn" class="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer">
          閲覧終了
        </button>
      </div>
    `;
  } else {
    rightControls = `
      <div class="flex items-center gap-2">
        <a href="/" class="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100">一般閲覧</a>
      </div>
    `;
  }

  header.innerHTML = `
    <div class="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
      <a href="/" class="flex items-center gap-2.5">
        <div class="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-lg shadow-xs">
          企
        </div>
        <div>
          <h1 class="text-base sm:text-lg font-bold text-slate-900 leading-tight">市内企業紹介デジタル冊子</h1>
          <p class="text-xs text-slate-500">高校生向け市内企業説明会 ポータル</p>
        </div>
      </a>
      ${rightControls}
    </div>
  `;

  document.getElementById('header-logout-btn')?.addEventListener('click', async () => {
    await apiFetch(`${API_BASE}/auth/logout`, { method: 'POST' });
    window.location.href = path === '/' ? '/' : '/login';
  });
}

// ==================== 共通A4企業紹介シート HTMLビルダー ====================

function renderA4SheetHtml(data: CompanySubmission): string {
  const fmtNum = (val: number | null | undefined, unit: string): string =>
    val !== null && val !== undefined && String(val) !== '' ? `${escapeHtml(val)}${unit}` : '―';

  const fmtSalary = (val: string | undefined): string => {
    if (!val) return '―';
    const n = Number(val);
    return Number.isFinite(n) ? `${n.toLocaleString()}円` : escapeHtml(val);
  };

  const hist = data.recruitment_history || [
    { yearLabel: '2025年卒', jobOpenings: null, applicants: null, hired: null, turnover: null },
    { yearLabel: '2024年卒', jobOpenings: null, applicants: null, hired: null, turnover: null },
    { yearLabel: '2023年卒', jobOpenings: null, applicants: null, hired: null, turnover: null },
  ];

  const photoHtml = data.photo_data_url
    ? `<img src="${data.photo_data_url}" alt="企業写真" class="w-full h-full object-cover" />`
    : `<div class="w-full h-full bg-slate-100 flex flex-col items-center justify-center text-slate-400 text-[10px] p-2 text-center">
         <span>職場・社員写真</span>
         <span>(アスペクト比 4:3)</span>
       </div>`;

  const historyRows: Array<[keyof Omit<RecruitmentRecord, 'yearLabel'>, string]> = [
    ['jobOpenings', '求人数'],
    ['applicants', '応募者数※'],
    ['hired', '採用者数※'],
    ['turnover', '離職者数'],
  ];

  return `
    <div class="a4-sheet border border-slate-300 p-4 sm:p-5 text-[11px] leading-snug shadow-sm">
      <div>
        <div class="flex items-center justify-between border-b-2 border-blue-700 pb-1.5 mb-2.5">
          <div class="text-[10px] text-slate-500 font-medium">○○市役所 高校生向け企業紹介ガイド</div>
          <span class="px-2.5 py-0.5 rounded-full bg-blue-700 text-white font-bold text-[10px] tracking-wide">
            業種：${escapeHtml(data.industry_category || '未選択')}
          </span>
        </div>

        <div class="grid grid-cols-12 gap-3 mb-3 items-stretch">
          <div class="col-span-8 flex flex-col justify-between bg-slate-50 border border-slate-200 rounded-lg p-2.5">
            <div>
              <div class="text-[9px] font-bold text-blue-700 mb-0.5">企業情報</div>
              <h2 class="text-base sm:text-lg font-bold text-slate-900 leading-tight mb-1.5">
                ${escapeHtml(data.company_name || '（企業名未入力）')}
              </h2>
            </div>
            <div class="space-y-0.5 text-[10px] text-slate-700 border-t border-slate-200 pt-1.5">
              <div><span class="font-bold text-slate-500">所在地：</span>${escapeHtml(data.address || '―')}</div>
              <div><span class="font-bold text-slate-500">連絡先：</span>${escapeHtml(data.contact || '―')}</div>
            </div>
          </div>
          <div class="col-span-4 aspect-[4/3] rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
            ${photoHtml}
          </div>
        </div>

        <div class="space-y-2 mb-3">
          <div class="border border-slate-300 rounded-md overflow-hidden">
            <div class="bg-blue-50 text-blue-900 font-bold px-2.5 py-1 text-[10px] border-b border-slate-200">企業PR</div>
            <div class="p-2 min-h-[42px] whitespace-pre-wrap text-slate-800">${escapeHtml(data.pr_text || '―')}</div>
          </div>
          <div class="border border-slate-300 rounded-md overflow-hidden">
            <div class="bg-blue-50 text-blue-900 font-bold px-2.5 py-1 text-[10px] border-b border-slate-200">仕事内容</div>
            <div class="p-2 min-h-[42px] whitespace-pre-wrap text-slate-800">${escapeHtml(data.job_description || '―')}</div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div class="border border-slate-300 rounded-md overflow-hidden">
              <div class="bg-blue-50 text-blue-900 font-bold px-2.5 py-1 text-[10px] border-b border-slate-200">求める能力</div>
              <div class="p-2 min-h-[46px] whitespace-pre-wrap text-slate-800">${escapeHtml(data.required_skills || '―')}</div>
            </div>
            <div class="border border-slate-300 rounded-md overflow-hidden">
              <div class="bg-blue-50 text-blue-900 font-bold px-2.5 py-1 text-[10px] border-b border-slate-200">先輩社員からのメッセージ</div>
              <div class="p-2 min-h-[46px] whitespace-pre-wrap text-slate-800">${escapeHtml(data.senior_message || '―')}</div>
            </div>
          </div>
        </div>
      </div>

      <div>
        <div class="mb-2.5">
          <div class="text-[10px] font-bold text-slate-700 mb-1">
            労働条件・処遇データ <span class="font-normal text-[9px] text-slate-500">※2026年4月採用見込み / 2024年実績</span>
          </div>
          <table class="w-full border-collapse border border-slate-300 text-[10px]">
            <tbody>
              <tr>
                <th class="bg-slate-100 border border-slate-300 px-2 py-1 text-left w-1/4">高卒新卒者総支給額見込み</th>
                <td class="border border-slate-300 px-2 py-1 font-bold text-slate-900 w-1/4">${fmtSalary(data.starting_salary)}</td>
                <th class="bg-slate-100 border border-slate-300 px-2 py-1 text-left w-1/4">賞与（2024年）</th>
                <td class="border border-slate-300 px-2 py-1 w-1/4">${escapeHtml(data.bonus || '―')}</td>
              </tr>
              <tr>
                <th class="bg-slate-100 border border-slate-300 px-2 py-1 text-left">月平均残業時間</th>
                <td class="border border-slate-300 px-2 py-1">${fmtNum(data.overtime_hours, ' 時間')}</td>
                <th class="bg-slate-100 border border-slate-300 px-2 py-1 text-left">年間休日数</th>
                <td class="border border-slate-300 px-2 py-1">${fmtNum(data.annual_holidays, ' 日')}</td>
              </tr>
              <tr>
                <th class="bg-slate-100 border border-slate-300 px-2 py-1 text-left">年平均有給取得日数</th>
                <td class="border border-slate-300 px-2 py-1">${fmtNum(data.paid_leave_days, ' 日')}</td>
                <th class="bg-slate-100 border border-slate-300 px-2 py-1 text-left">平均勤続年数</th>
                <td class="border border-slate-300 px-2 py-1">${fmtNum(data.average_tenure, ' 年')}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div>
          <div class="flex items-center justify-between mb-1">
            <span class="text-[10px] font-bold text-slate-700">採用・定着実績</span>
            <span class="text-[9px] text-slate-500">※高卒程度の人数</span>
          </div>
          <table class="w-full border-collapse border border-slate-300 text-center text-[10px]">
            <thead>
              <tr class="bg-slate-100">
                <th class="border border-slate-300 px-2 py-1 text-left w-1/4">項目</th>
                <th class="border border-slate-300 px-2 py-1 w-1/4">2025年卒</th>
                <th class="border border-slate-300 px-2 py-1 w-1/4">2024年卒</th>
                <th class="border border-slate-300 px-2 py-1 w-1/4">2023年卒</th>
              </tr>
            </thead>
            <tbody>
              ${historyRows
                .map(
                  ([key, label]) => `
                <tr>
                  <th class="bg-slate-50 border border-slate-300 px-2 py-1 text-left font-medium">${label}</th>
                  <td class="border border-slate-300 px-2 py-1">${fmtNum(hist[0]?.[key], ' 人')}</td>
                  <td class="border border-slate-300 px-2 py-1">${fmtNum(hist[1]?.[key], ' 人')}</td>
                  <td class="border border-slate-300 px-2 py-1">${fmtNum(hist[2]?.[key], ' 人')}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

// ==================== モーダル制御（プレビュー・印刷・4:3トリミング） ====================

function openSheetPreviewModal(data: CompanySubmission, titleText: string): void {
  currentPreviewData = data;
  const modal = document.getElementById('preview-modal');
  const titleEl = document.getElementById('preview-modal-title');
  const bodyEl = document.getElementById('preview-modal-body');
  if (!modal || !titleEl || !bodyEl) return;

  const pdfUrl =
    data.pdf_filename && data.status === 'approved'
      ? `/view/${encodeURIComponent(data.pdf_filename)}`
      : data.pdf_filename && data.status === 'pending' && currentAuth.role === 'admin'
      ? `/admin/view/${encodeURIComponent(data.pdf_filename)}`
      : '';

  titleEl.textContent = titleText;
  bodyEl.innerHTML = `
    <div class="w-full max-w-[560px] space-y-3">
      ${
        pdfUrl
          ? `<div class="bg-blue-50 border border-blue-200 rounded-xl p-3 flex items-center justify-between gap-2">
              <span class="text-xs text-blue-900 font-medium">サーバー生成されたReportLab版PDFファイル</span>
              <a href="${pdfUrl}" target="_blank" rel="noopener" class="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shrink-0">
                サーバーPDFを開く ↗
              </a>
            </div>`
          : ''
      }
      ${renderA4SheetHtml(data)}
    </div>
  `;
  modal.classList.remove('hidden');
}

function printRecordsAsPdf(recordsList: CompanySubmission[]): void {
  if (!recordsList || recordsList.length === 0) {
    showToast('出力対象の企業データがありません', 'error');
    return;
  }
  const printArea = document.getElementById('print-area');
  if (!printArea) return;

  printArea.innerHTML = recordsList
    .map((rec) => `<div class="print-page">${renderA4SheetHtml(rec)}</div>`)
    .join('');

  showToast(`${recordsList.length}社分のA4冊子データを出力します。印刷先で「PDFに保存」を選択してください。`, 'info');
  setTimeout(() => window.print(), 250);
}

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
      const targetH = 300; // 4:3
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

function initGlobalModals(): void {
  document.getElementById('preview-close-btn')?.addEventListener('click', () => {
    document.getElementById('preview-modal')?.classList.add('hidden');
  });

  document.getElementById('preview-print-single-btn')?.addEventListener('click', () => {
    if (currentPreviewData) printRecordsAsPdf([currentPreviewData]);
  });

  const canvas = document.getElementById('crop-canvas') as HTMLCanvasElement | null;
  const zoomInput = document.getElementById('crop-zoom') as HTMLInputElement | null;
  if (canvas && zoomInput) {
    const getPos = (e: MouseEvent | TouchEvent): { x: number; y: number } => {
      const rect = canvas.getBoundingClientRect();
      const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
      const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
      return {
        x: (clientX - rect.left) * (canvas.width / rect.width),
        y: (clientY - rect.top) * (canvas.height / rect.height),
      };
    };

    const startDrag = (e: MouseEvent | TouchEvent): void => {
      e.preventDefault();
      const pos = getPos(e);
      cropState.isDragging = true;
      cropState.startX = pos.x - cropState.offsetX;
      cropState.startY = pos.y - cropState.offsetY;
    };

    const moveDrag = (e: MouseEvent | TouchEvent): void => {
      if (!cropState.isDragging) return;
      e.preventDefault();
      const pos = getPos(e);
      cropState.offsetX = pos.x - cropState.startX;
      cropState.offsetY = pos.y - cropState.startY;
      drawCropCanvas();
    };

    const endDrag = (): void => {
      cropState.isDragging = false;
    };

    canvas.addEventListener('mousedown', startDrag);
    window.addEventListener('mousemove', moveDrag);
    window.addEventListener('mouseup', endDrag);
    canvas.addEventListener('touchstart', startDrag, { passive: false });
    canvas.addEventListener('touchmove', moveDrag, { passive: false });
    canvas.addEventListener('touchend', endDrag);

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
}

// ==================== 画面1: 一般ユーザー向け閲覧ページ (/) ====================

function renderViewerGatePage(): void {
  const app = document.getElementById('app');
  if (!app) return;

  app.innerHTML = `
    <div class="max-w-md mx-auto mt-10 bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm">
      <div class="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-xl mb-4">
        鍵
      </div>
      <h2 class="text-xl font-bold text-slate-900">企業紹介冊子の閲覧認証</h2>
      <p class="text-xs sm:text-sm text-slate-500 mt-1.5 leading-relaxed">
        説明会で配布された「閲覧用パスワード（合言葉）」を入力すると、市役所の承認を受けた参加企業一覧を閲覧できます。
      </p>

      <form id="viewer-gate-form" class="mt-5 space-y-4">
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">閲覧用パスワード（合言葉）</label>
          <input type="password" id="viewer-passphrase-input" required placeholder="合言葉を入力してください" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none" />
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold shadow-xs cursor-pointer">
          企業一覧を閲覧する
        </button>
      </form>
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

  const res = await apiFetch<{ items: CompanySubmission[] }>(`${API_BASE}/submissions/approved`);
  const allApproved = res.items || [];
  const filtered =
    viewerCategoryFilter === 'ALL'
      ? allApproved
      : allApproved.filter((r) => r.industry_category === viewerCategoryFilter);

  app.innerHTML = `
    <div class="space-y-6">
      <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 class="text-lg sm:text-xl font-bold text-slate-900">参加企業一覧（承認済み公開シート）</h2>
            <p class="text-xs sm:text-sm text-slate-500 mt-1">
              市役所の審査・承認が完了した企業のみ掲載しています。業種別にまとめてPDF出力も可能です。
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <select id="viewer-cat-select" class="px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-700">
              <option value="ALL" ${viewerCategoryFilter === 'ALL' ? 'selected' : ''}>すべての業種（${allApproved.length}社）</option>
              ${JOB_CATEGORIES.map((cat) => {
                const count = allApproved.filter((r) => r.industry_category === cat).length;
                return `<option value="${escapeHtml(cat)}" ${viewerCategoryFilter === cat ? 'selected' : ''}>${escapeHtml(cat)}（${count}社）</option>`;
              }).join('')}
            </select>
            <button type="button" id="viewer-bulk-pdf-btn" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold shadow-xs cursor-pointer">
              表示中の業種をまとめてPDF出力（${filtered.length}社）
            </button>
          </div>
        </div>
      </div>

      ${
        filtered.length === 0
          ? `<div class="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">
              該当する業種の承認済み企業データはまだありません。
            </div>`
          : `<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              ${filtered
                .map(
                  (item, idx) => `
                <article class="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs hover:shadow-md transition flex flex-col justify-between">
                  <div>
                    <div class="aspect-[4/3] bg-slate-100 relative overflow-hidden border-b border-slate-100">
                      ${
                        item.photo_data_url
                          ? `<img src="${item.photo_data_url}" alt="${escapeHtml(item.company_name)}" class="w-full h-full object-cover" />`
                          : `<div class="w-full h-full flex items-center justify-center text-slate-400 text-xs">No Photo (4:3)</div>`
                      }
                      <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-blue-600/95 text-white text-xs font-bold shadow-xs">
                        ${escapeHtml(item.industry_category || 'その他')}
                      </span>
                    </div>
                    <div class="p-4">
                      <h3 class="text-base font-bold text-slate-900 mb-1.5 line-clamp-1">${escapeHtml(item.company_name)}</h3>
                      <p class="text-xs text-slate-600 line-clamp-3 mb-3 leading-relaxed">${escapeHtml(item.pr_text || '')}</p>
                      <div class="grid grid-cols-2 gap-2 bg-slate-50 rounded-lg p-2.5 text-xs">
                        <div>
                          <span class="text-slate-400 block text-[10px]">高卒総支給見込</span>
                          <span class="font-bold text-slate-800">${item.starting_salary ? Number(item.starting_salary).toLocaleString() + '円' : '―'}</span>
                        </div>
                        <div>
                          <span class="text-slate-400 block text-[10px]">年間休日数</span>
                          <span class="font-bold text-slate-800">${item.annual_holidays ? item.annual_holidays + '日' : '―'}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div class="px-4 pb-4 pt-1 flex gap-2">
                    <button type="button" data-idx="${idx}" class="viewer-sheet-btn flex-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer">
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

  document.getElementById('viewer-cat-select')?.addEventListener('change', (e) => {
    viewerCategoryFilter = (e.target as HTMLSelectElement).value;
    void renderApprovedListPage();
  });

  document.getElementById('viewer-bulk-pdf-btn')?.addEventListener('click', () => {
    printRecordsAsPdf(filtered);
  });

  document.querySelectorAll<HTMLButtonElement>('.viewer-sheet-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-idx'));
      const target = filtered[idx];
      if (target) openSheetPreviewModal(target, `${target.company_name}（A4企業紹介シート）`);
    });
  });
}

// ==================== 画面2: 投稿者・管理者ログイン画面 (/login) ====================

function renderLoginPage(): void {
  const app = document.getElementById('app');
  if (!app) return;

  app.innerHTML = `
    <div class="max-w-md mx-auto mt-8 bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm">
      <h2 class="text-xl font-bold text-slate-900">システムログイン</h2>
      <p class="text-xs sm:text-sm text-slate-500 mt-1">
        企業担当者（投稿者）または市役所管理者のログインID・パスワードを入力してください。
      </p>

      <form id="staff-login-form" class="mt-5 space-y-4">
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">ログインID</label>
          <input type="text" id="login-id-input" required autocomplete="username" placeholder="例：company01 または admin" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none" />
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1">パスワード</label>
          <input type="password" id="login-pw-input" required autocomplete="current-password" placeholder="パスワードを入力" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none" />
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold shadow-xs cursor-pointer">
          ログインする
        </button>
      </form>

     

      <div class="mt-4 text-center">
        <a href="/" class="text-xs text-slate-500 hover:text-blue-600 underline">← 一般閲覧ページへ戻る</a>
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
  const textFields: Array<{
    name: 'pr_text' | 'job_description' | 'required_skills' | 'senior_message';
    label: string;
    max: number;
    rows: number;
    placeholder: string;
  }> = [
    { name: 'pr_text', label: '企業PR', max: 160, rows: 3, placeholder: '会社の強みや事業の特徴を記入' },
    { name: 'job_description', label: '仕事内容', max: 160, rows: 3, placeholder: '具体的な業務内容や研修の流れを記入' },
    { name: 'required_skills', label: '求める能力', max: 120, rows: 2, placeholder: '求める人物像・意欲を記入' },
    { name: 'senior_message', label: '先輩社員からのメッセージ', max: 140, rows: 2, placeholder: '若手社員からのメッセージを記入' },
  ];

  const historyRows: Array<[keyof Omit<RecruitmentRecord, 'yearLabel'>, string]> = [
    ['jobOpenings', '求人数'],
    ['applicants', '応募者数※'],
    ['hired', '採用者数※'],
    ['turnover', '離職者数'],
  ];

  return `
    <div class="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <form id="submission-editor-form" class="xl:col-span-7 space-y-5">
        <section class="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-bold text-slate-900 border-l-4 border-blue-600 pl-2.5">1. 企業基本情報・業種・写真（4:3）</h3>
            ${
              !options.isAdminMode
                ? `<button type="button" id="editor-new-reset-btn" class="text-xs text-blue-600 hover:underline cursor-pointer">新規作成フォームに切替</button>`
                : `<button type="button" id="admin-edit-cancel-btn" class="text-xs text-slate-500 hover:underline cursor-pointer">編集をキャンセル</button>`
            }
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">企業名 <span class="text-rose-600">*</span></label>
              <input type="text" name="company_name" required value="${escapeHtml(initData.company_name)}" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">主な業種・職種カテゴリ <span class="text-rose-600">*</span></label>
              <select name="industry_category" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white">
                ${JOB_CATEGORIES.map((cat) => `<option value="${escapeHtml(cat)}" ${initData.industry_category === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">所在地</label>
              <input type="text" name="address" value="${escapeHtml(initData.address)}" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">連絡先・採用窓口・URL <span class="text-rose-600">*</span></label>
              <input type="text" name="contact" required value="${escapeHtml(initData.contact)}" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
          </div>

          <div class="bg-slate-50 rounded-xl p-3.5 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span class="text-xs font-bold text-slate-700 block">職場・社員写真（比率 4:3 トリミング）</span>
              <span class="text-[11px] text-slate-500">画像を選択すると切り抜き・ズーム調整が開きます。</span>
            </div>
            <div class="flex items-center gap-2">
              <label class="px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer">
                画像を選択・トリミング
                <input type="file" id="editor-photo-input" accept="image/*" class="hidden" />
              </label>
              <button type="button" id="editor-photo-clear-btn" class="px-2.5 py-2 rounded-xl text-xs text-rose-600 hover:bg-rose-50 cursor-pointer">削除</button>
            </div>
          </div>
        </section>

        <section class="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <h3 class="text-sm font-bold text-slate-900 border-l-4 border-blue-600 pl-2.5">2. 企業PR・仕事内容・メッセージ</h3>
          ${textFields
            .map(
              (f) => `
            <div>
              <div class="flex justify-between items-center mb-1">
                <label class="text-xs font-bold text-slate-700">${f.label}</label>
                <span class="text-[11px] text-slate-400"><span id="editor-count-${f.name}">0</span> / ${f.max}文字</span>
              </div>
              <textarea name="${f.name}" maxlength="${f.max}" rows="${f.rows}" placeholder="${f.placeholder}" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm">${escapeHtml(initData[f.name] || '')}</textarea>
            </div>
          `
            )
            .join('')}
        </section>

        <section class="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <h3 class="text-sm font-bold text-slate-900 border-l-4 border-blue-600 pl-2.5">3. 労働条件・処遇データ</h3>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">高卒新卒者総支給額見込み（円）</label>
              <input type="number" name="starting_salary" value="${escapeHtml(initData.starting_salary ?? '')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">賞与（2024年）</label>
              <input type="text" name="bonus" value="${escapeHtml(initData.bonus ?? '')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">月平均残業時間（時間）</label>
              <input type="number" step="0.1" min="0" name="overtime_hours" value="${escapeHtml(initData.overtime_hours ?? '')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">年間休日数（日）</label>
              <input type="number" min="0" max="366" name="annual_holidays" value="${escapeHtml(initData.annual_holidays ?? '')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">年平均有給取得日数（日）</label>
              <input type="number" step="0.1" min="0" name="paid_leave_days" value="${escapeHtml(initData.paid_leave_days ?? '')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">平均勤続年数（年）</label>
              <input type="number" step="0.1" min="0" name="average_tenure" value="${escapeHtml(initData.average_tenure ?? '')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
          </div>
        </section>

        <section class="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
          <h3 class="text-sm font-bold text-slate-900 border-l-4 border-blue-600 pl-2.5">4. 採用・定着実績（高卒程度）</h3>
          <div class="overflow-x-auto">
            <table class="w-full text-xs border-collapse border border-slate-200">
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
                    <th class="border border-slate-200 px-3 py-2 text-left bg-slate-50/50 font-medium">${label}</th>
                    ${[0, 1, 2]
                      .map((yIdx) => {
                        const yr = ['2025', '2024', '2023'][yIdx];
                        const val = initData.recruitment_history?.[yIdx]?.[key] ?? '';
                        return `<td class="border border-slate-200 p-1.5"><input type="number" min="0" name="${key}_${yr}" value="${escapeHtml(val)}" class="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-center text-sm" /></td>`;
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

        <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3 sticky bottom-3 z-20">
          <button type="button" id="editor-preview-modal-btn" class="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-bold cursor-pointer">
            プレビュー確認
          </button>
          <div class="flex flex-wrap items-center gap-2">
            ${
              options.isAdminMode
                ? `<button type="button" id="admin-save-changes-btn" class="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold shadow-xs cursor-pointer">
                    管理者として変更内容を保存
                  </button>`
                : `<button type="button" id="contributor-draft-btn" class="px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-xs sm:text-sm font-bold cursor-pointer">
                    下書き保存（draft）
                  </button>
                  <button type="button" id="contributor-submit-btn" class="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold shadow-xs cursor-pointer">
                    管理者へ提出する（pending）
                  </button>`
            }
          </div>
        </div>
      </form>

      <aside class="xl:col-span-5 xl:sticky xl:top-20 space-y-2">
        <div class="flex items-center justify-between px-1">
          <span class="text-xs font-bold text-slate-600">リアルタイム A4紙面イメージ</span>
          <span class="text-[11px] text-slate-400">自動反映</span>
        </div>
        <div id="editor-live-preview" class="bg-slate-200/70 p-3 rounded-2xl border border-slate-300"></div>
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

    (['pr_text', 'job_description', 'required_skills', 'senior_message'] as const).forEach((k) => {
      const c = document.getElementById(`editor-count-${k}`);
      if (c) c.textContent = String((obj[k] || '').length);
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
    openSheetPreviewModal(collectData(), '【送信前確認】A4企業紹介シート プレビュー');
  });

  document.getElementById('editor-new-reset-btn')?.addEventListener('click', () => {
    options.onResetNew?.();
  });

  document.getElementById('admin-edit-cancel-btn')?.addEventListener('click', () => {
    options.onCancelAdminEdit?.();
  });

  // 投稿者：下書き保存 / 提出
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

  // 管理者：内容編集保存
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
    <div class="space-y-6">
      <section class="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-lg font-bold text-slate-900">投稿者マイページ（作成履歴・ステータス確認）</h2>
            <p class="text-xs text-slate-500 mt-0.5">
              「下書き」は管理者にはまだ見えません。「管理者へ提出する」を押すと審査待ち（pending）になります。
            </p>
          </div>
          <button type="button" id="post-new-btn" class="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer">
            ＋ 新規シート作成
          </button>
        </div>

        ${
          mySubmissions.length === 0
            ? `<div class="bg-slate-50 rounded-xl p-4 text-xs text-slate-500 text-center">まだ作成されたデータはありません。下のフォームから作成してください。</div>`
            : `<div class="overflow-x-auto">
                <table class="w-full text-sm text-left border-collapse">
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
                      <tr class="${editingSubmission?.id === item.id ? 'bg-blue-50/50' : ''}">
                        <td class="py-3 px-3 whitespace-nowrap">
                          ${getStatusBadgeHtml(item.status)}
                          ${
                            item.status === 'rejected' && item.reject_reason
                              ? `<div class="text-[11px] text-rose-600 mt-1 font-medium">差し戻し理由: ${escapeHtml(item.reject_reason)}</div>`
                              : ''
                          }
                        </td>
                        <td class="py-3 px-3 font-bold text-slate-900">${escapeHtml(item.company_name)}</td>
                        <td class="py-3 px-3 text-xs text-slate-600">${escapeHtml(item.industry_category)}</td>
                        <td class="py-3 px-3 text-xs text-slate-500">${escapeHtml(item.updated_at || '-')}</td>
                        <td class="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                          <button type="button" data-id="${item.id}" class="my-preview-btn px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium cursor-pointer">
                            プレビュー
                          </button>
                          <button type="button" data-id="${item.id}" class="my-edit-btn px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer">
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

      <div class="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 text-xs font-bold text-blue-900">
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
      if (target) openSheetPreviewModal(target, `${target.company_name}（プレビュー）`);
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

  const [subRes, userRes] = await Promise.all([
    apiFetch<{ items: CompanySubmission[] }>(`${API_BASE}/admin/submissions`),
    apiFetch<{ users: ManagedUser[] }>(`${API_BASE}/admin/users`),
  ]);

  const submissions = subRes.items || [];
  const users = userRes.users || [];

  const pendingCount = submissions.filter((s) => s.status === 'pending').length;
  const approvedCount = submissions.filter((s) => s.status === 'approved').length;
  const rejectedCount = submissions.filter((s) => s.status === 'rejected').length;

  const filteredSubs = submissions.filter((s) => {
    const matchStatus = adminStatusFilter === 'ALL' || s.status === adminStatusFilter;
    const matchCat = adminCategoryFilter === 'ALL' || s.industry_category === adminCategoryFilter;
    return matchStatus && matchCat;
  });

  app.innerHTML = `
    <div class="space-y-6">
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div class="bg-white rounded-2xl border border-amber-200 p-4 shadow-xs">
          <div class="text-xs text-amber-700 font-bold">承認待ち（pending）</div>
          <div class="text-2xl font-bold text-amber-600 mt-1">${pendingCount}<span class="text-xs font-normal ml-1">件</span></div>
        </div>
        <div class="bg-white rounded-2xl border border-emerald-200 p-4 shadow-xs">
          <div class="text-xs text-emerald-700 font-bold">承認済み（approved）</div>
          <div class="text-2xl font-bold text-emerald-600 mt-1">${approvedCount}<span class="text-xs font-normal ml-1">件</span></div>
        </div>
        <div class="bg-white rounded-2xl border border-rose-200 p-4 shadow-xs">
          <div class="text-xs text-rose-700 font-bold">差し戻し中（rejected）</div>
          <div class="text-2xl font-bold text-rose-600 mt-1">${rejectedCount}<span class="text-xs font-normal ml-1">件</span></div>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div class="text-xs text-slate-500 font-bold">登録アカウント数</div>
          <div class="text-2xl font-bold text-slate-800 mt-1">${users.length}<span class="text-xs font-normal ml-1">名</span></div>
        </div>
      </div>

      <div class="flex gap-2 border-b border-slate-200 pb-2">
        <button type="button" id="tab-submissions-btn" class="px-4 py-2 rounded-xl text-xs sm:text-sm font-bold cursor-pointer ${adminTab === 'submissions' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 border border-slate-200'}">
          提出データの審査・承認管理
        </button>
        <button type="button" id="tab-users-btn" class="px-4 py-2 rounded-xl text-xs sm:text-sm font-bold cursor-pointer ${adminTab === 'users' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 border border-slate-200'}">
          投稿者アカウント発行・パスワード管理
        </button>
      </div>

      ${
        adminTab === 'submissions'
          ? `
            ${
              editingSubmission
                ? `<div class="space-y-3">
                    <div class="bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-3 text-xs font-bold text-indigo-900">
                      【管理者編集モード】「${escapeHtml(editingSubmission.company_name)}」の内容を書き換えています
                    </div>
                    ${buildEditorFormHtml(editingSubmission, { isAdminMode: true })}
                  </div>`
                : `<section class="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                    <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div>
                        <h2 class="text-base font-bold text-slate-900">提出データ審査一覧（下書きは非表示）</h2>
                        <p class="text-xs text-slate-500 mt-0.5">内容のプレビュー確認・直接編集・承認（公開）・拒否（差し戻し）が行えます。</p>
                      </div>
                      <div class="flex flex-wrap items-center gap-2">
                        <select id="admin-status-filter" class="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium">
                          <option value="pending" ${adminStatusFilter === 'pending' ? 'selected' : ''}>承認待ちのみ（${pendingCount}）</option>
                          <option value="approved" ${adminStatusFilter === 'approved' ? 'selected' : ''}>承認済みのみ（${approvedCount}）</option>
                          <option value="rejected" ${adminStatusFilter === 'rejected' ? 'selected' : ''}>拒否のみ（${rejectedCount}）</option>
                          <option value="ALL" ${adminStatusFilter === 'ALL' ? 'selected' : ''}>すべて表示（${submissions.length}）</option>
                        </select>
                        <select id="admin-cat-filter" class="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium">
                          <option value="ALL" ${adminCategoryFilter === 'ALL' ? 'selected' : ''}>すべての業種</option>
                          ${JOB_CATEGORIES.map((cat) => `<option value="${escapeHtml(cat)}" ${adminCategoryFilter === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`).join('')}
                        </select>
                        <button type="button" id="admin-bulk-pdf-btn" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer">
                          選択業種の承認済みPDF一括出力
                        </button>
                      </div>
                    </div>

                    ${
                      filteredSubs.length === 0
                        ? `<div class="bg-slate-50 rounded-xl p-8 text-center text-sm text-slate-500">該当する提出データはありません。</div>`
                        : `<div class="overflow-x-auto">
                            <table class="w-full text-sm text-left border-collapse">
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
                                    <td class="py-3 px-3 text-xs text-slate-600">${escapeHtml(item.industry_category)}</td>
                                    <td class="py-3 px-3 text-xs text-slate-500">${escapeHtml(item.updated_at || '-')}</td>
                                    <td class="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                                      <button type="button" data-id="${item.id}" class="adm-preview-btn px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium cursor-pointer">
                                        プレビュー
                                      </button>
                                      <button type="button" data-id="${item.id}" class="adm-edit-btn px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold cursor-pointer">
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
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <section class="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                <h2 class="text-base font-bold text-slate-900 border-l-4 border-indigo-600 pl-2.5">投稿者アカウント新規発行</h2>
                <p class="text-xs text-slate-500">企業担当者向けのログインIDと初期パスワードを発行します（パスワードはハッシュ化して保存されます）。</p>
                <form id="admin-create-user-form" class="space-y-3">
                  <div>
                    <label class="block text-xs font-bold text-slate-700 mb-1">企業名（初期値）</label>
                    <input type="text" id="new-user-company" placeholder="例：株式会社○○工業" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-slate-700 mb-1">ログインID <span class="text-rose-600">*</span></label>
                    <input type="text" id="new-user-id" required placeholder="例：company02" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-slate-700 mb-1">初期パスワード（4文字以上） <span class="text-rose-600">*</span></label>
                    <input type="text" id="new-user-pw" required placeholder="例：init2026" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                  </div>
                  <button type="submit" class="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold cursor-pointer">
                    投稿者アカウントを発行する
                  </button>
                </form>
              </section>

              <section class="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                <h2 class="text-base font-bold text-slate-900">登録アカウント一覧・パスワード強制リセット</h2>
                <div class="overflow-x-auto">
                  <table class="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr class="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                        <th class="py-2.5 px-3">ロール</th>
                        <th class="py-2.5 px-3">ログインID</th>
                        <th class="py-2.5 px-3">所属・企業名</th>
                        <th class="py-2.5 px-3 text-right">パスワード管理</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100">
                      ${users
                        .map(
                          (u) => `
                        <tr>
                          <td class="py-3 px-3">
                            <span class="px-2 py-0.5 rounded-md text-xs font-bold ${u.role === 'admin' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'}">
                              ${u.role === 'admin' ? '管理者' : '投稿者'}
                            </span>
                          </td>
                          <td class="py-3 px-3 font-bold text-slate-900">${escapeHtml(u.login_id)}</td>
                          <td class="py-3 px-3 text-xs text-slate-600">${escapeHtml(u.company_name || '-')}</td>
                          <td class="py-3 px-3 text-right">
                            <button type="button" data-uid="${u.id}" data-login="${escapeHtml(u.login_id)}" class="adm-reset-pw-btn px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer">
                              PW強制リセット
                            </button>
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

  // タブ切り替え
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

      document.getElementById('admin-bulk-pdf-btn')?.addEventListener('click', () => {
        const targets = submissions.filter(
          (s) =>
            s.status === 'approved' &&
            (adminCategoryFilter === 'ALL' || s.industry_category === adminCategoryFilter)
        );
        printRecordsAsPdf(targets);
      });

      document.querySelectorAll<HTMLButtonElement>('.adm-preview-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = Number(btn.getAttribute('data-id'));
          const target = submissions.find((s) => s.id === id);
          if (target) openSheetPreviewModal(target, `${target.company_name}（管理者プレビュー）`);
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

      // 拒否（差し戻し）モーダル連携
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
    // アカウント新規発行フォーム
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

    // パスワード強制リセットモーダル連携
    document.querySelectorAll<HTMLButtonElement>('.adm-reset-pw-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = Number(btn.getAttribute('data-uid'));
        const loginId = btn.getAttribute('data-login') || '';

        const modal = document.getElementById('reset-pw-modal');
        const infoEl = document.getElementById('reset-pw-target-info');
        const pwInput = document.getElementById('reset-pw-input') as HTMLInputElement;
        const confirmBtn = document.getElementById('reset-pw-confirm-btn');
        const cancelBtn = document.getElementById('reset-pw-cancel-btn');
        if (!modal || !infoEl || !pwInput || !confirmBtn || !cancelBtn) return;

        infoEl.textContent = `対象ログインID：${loginId}`;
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
            const res = await apiFetch<{ message: string }>(`${API_BASE}/admin/users/${uid}/reset-password`, {
              method: 'POST',
              body: JSON.stringify({ new_password: pwInput.value }),
            });
            cleanup();
            showToast(res.message, 'success');
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'リセットに失敗しました', 'error');
          }
        };
      });
    });
  }
}

// ==================== アプリケーション起動・URLルーティング ====================

async function bootstrap(): Promise<void> {
  initGlobalModals();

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
    // '/' 一般ユーザー向け閲覧ページ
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