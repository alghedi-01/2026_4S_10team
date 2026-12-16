/**
 * ============================================================================
 * 市内企業紹介デジタル冊子システム - フロントエンド メインモジュール (src/main.ts)
 * ============================================================================
 * 設計仕様書 Ver.0.40 準拠 + パンフレット記載項目・4:3画像トリミング・
 * 途中保存・市役所管理者編集・業種別一括PDF出力機能 実装版
 *
 * 【index.html 側の構成について】
 * プロジェクト直下の index.html からは、テスト時に貼り付けた <script>...</script>
 * ブロックを削除し、<body> の閉じタグ直前に以下を記述して本ファイルを読み込んでください。
 *   <script type="module" src="/src/main.ts"></script>
 * （※ヘッダー、#app、#print-area、各種モーダル、#toast-container のHTML構造と
 *   Tailwind CSS CDN・印刷用 @media print スタイルは index.html 側に残します）
 * ============================================================================
 */

// ==================== 型定義 (Interfaces & Types) ====================

export type RecordStatus = 'published' | 'pending' | 'draft' | 'unsubmitted';

export type RouteName = 'index' | 'form' | 'admin';

export interface RecruitmentRecord {
  yearLabel: string;
  jobOpenings: number | null;
  applicants: number | null;
  hired: number | null;
  turnover: number | null;
}

export interface CompanyFormData {
  id?: string;
  status?: RecordStatus;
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
}

export interface CompanyRecord extends CompanyFormData {
  id: string;
  filename: string;
  status: RecordStatus;
  updated_at: string;
  is_server_file?: boolean;
}

export interface DraftRecord extends CompanyFormData {
  saved_at: string;
}

export interface ApiResponse {
  status: 'success' | 'error';
  message: string;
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

// ==================== 定数・初期データ定義 ====================

// 仕様書準拠のFlask APIベースURL（環境変数 VITE_API_BASE があればそちらを優先）
// 変更後（.env.production の VITE_API_BASE が優先され、未設定時のフォールバックもクラウドIPにする例）
const API_BASE: string =
  import.meta.env.VITE_API_BASE || 'http://163.43.229.46:5000/api';

const BACKEND_ORIGIN: string = API_BASE.replace(/\/api\/?$/, '');

const STORAGE_KEY_RECORDS = 'city_brochure_records_v1';
const STORAGE_KEY_DRAFT = 'city_brochure_draft_v1';

const JOB_CATEGORIES: readonly string[] = [
  '製造・技術・生産',
  '情報通信・IT・システム',
  '建設・建築・土木',
  '医療・福祉・介護',
  '販売・接客・サービス',
  '事務・企画・営業',
  '物流・運輸・インフラ',
  'その他'
] as const;

const INITIAL_DEMO_RECORDS: CompanyRecord[] = [
  {
    id: 'demo-1',
    filename: '株式会社未来テック製作所.pdf',
    status: 'published',
    updated_at: '2026-10-28 14:20',
    company_name: '株式会社未来テック製作所',
    industry_category: '製造・技術・生産',
    address: '○○市工業団地1-2-3',
    contact: '採用担当：田中（TEL: 0942-00-1111 / https://example.com）',
    photo_data_url: '',
    pr_text:
      '創業50年、自動車やロボット向け精密部品を製造しています。最新鋭の自動化設備と充実した研修制度があり、未経験の高校生でもゼロからプロの技術を身につけられます。',
    job_description:
      'NC旋盤やマシニングセンタを用いた金属部品の加工・品質検査業務。まずは先輩社員とペアになり、図面の読み方や測定器の使い方から丁寧に指導します。',
    required_skills:
      'ものづくりに興味がある方、チームワークを大切にできる方。専門知識や資格は入社後に取得支援制度で取得可能です。',
    senior_message:
      '高校卒業後に入社して3年目です。最初は機械の操作に緊張しましたが、先輩が優しく教えてくれるので安心して成長できました！（2024年卒・製造部）',
    starting_salary: '195000',
    bonus: '年2回（計3.5ヶ月分）',
    overtime_hours: 12.5,
    annual_holidays: 118,
    paid_leave_days: 13.2,
    average_tenure: 14.8,
    recruitment_history: [
      { yearLabel: '2025年卒', jobOpenings: 5, applicants: 7, hired: 5, turnover: 0 },
      { yearLabel: '2024年卒', jobOpenings: 4, applicants: 6, hired: 4, turnover: 0 },
      { yearLabel: '2023年卒', jobOpenings: 4, applicants: 5, hired: 4, turnover: 1 }
    ]
  },
  {
    id: 'demo-2',
    filename: 'さくら総合福祉会.pdf',
    status: 'published',
    updated_at: '2026-10-29 10:05',
    company_name: '社会福祉法人 さくら総合福祉会',
    industry_category: '医療・福祉・介護',
    address: '○○市中央町4-5-6',
    contact: '人事課：佐藤（TEL: 0942-00-2222 / recruit@example.org）',
    photo_data_url: '',
    pr_text:
      '地域に根ざした特別養護老人ホーム・デイサービスを運営。ICT見守り機器や介護リフトを積極導入し、スタッフの身体的負担を減らしながら笑顔あふれるケアを実現しています。',
    job_description:
      '施設ご利用者様の食事・入浴・レクリエーション等の生活サポート。季節のイベント企画や地域交流の運営も若手スタッフが中心となって活躍しています。',
    required_skills:
      '人の役に立つ仕事がしたい方、明るくコミュニケーションをとれる方。介護福祉士の資格取得費用は法人が全額補助します。',
    senior_message:
      '利用者様からの「ありがとう」が毎日のやりがいです。希望休が取りやすく、同期も多いのでプライベートも充実しています！（2024年卒・介護職）',
    starting_salary: '188000',
    bonus: '年2回（計4.0ヶ月分）',
    overtime_hours: 4.0,
    annual_holidays: 115,
    paid_leave_days: 14.0,
    average_tenure: 11.2,
    recruitment_history: [
      { yearLabel: '2025年卒', jobOpenings: 6, applicants: 8, hired: 6, turnover: 0 },
      { yearLabel: '2024年卒', jobOpenings: 5, applicants: 6, hired: 5, turnover: 0 },
      { yearLabel: '2023年卒', jobOpenings: 5, applicants: 5, hired: 5, turnover: 1 }
    ]
  },
  {
    id: 'demo-3',
    filename: '筑後クラウドシステムズ株式会社.pdf',
    status: 'pending',
    updated_at: '2026-10-30 09:15',
    company_name: '筑後クラウドシステムズ株式会社',
    industry_category: '情報通信・IT・システム',
    address: '○○市駅前通2-8-10',
    contact: '採用窓口：鈴木（TEL: 0942-00-3333）',
    photo_data_url: '',
    pr_text:
      '地元自治体や企業のDXを支援するIT企業です。プログラミング未経験からでも入社後3ヶ月間の集中トレーニングでWebアプリ開発の基礎を習得できます。',
    job_description:
      'Webシステムのプログラミング、動作テスト、導入後のヘルプデスクサポート業務。チーム開発が中心なので一人で抱え込むことはありません。',
    required_skills:
      'パソコン操作や新しい技術に興味がある方。情報処理系の学科出身でなくても歓迎します。',
    senior_message:
      '普通科出身でIT知識ゼロでしたが、研修で基礎から学べました。自分が作った画面がお客様に喜ばれる瞬間が最高です！（2025年卒・開発部）',
    starting_salary: '202000',
    bonus: '年2回（計3.0ヶ月分）',
    overtime_hours: 10.0,
    annual_holidays: 124,
    paid_leave_days: 15.5,
    average_tenure: 9.4,
    recruitment_history: [
      { yearLabel: '2025年卒', jobOpenings: 3, applicants: 6, hired: 3, turnover: 0 },
      { yearLabel: '2024年卒', jobOpenings: 2, applicants: 4, hired: 2, turnover: 0 },
      { yearLabel: '2023年卒', jobOpenings: 2, applicants: 3, hired: 2, turnover: 0 }
    ]
  },
  {
    id: 'demo-4',
    filename: 'グリーン建設株式会社.pdf',
    status: 'unsubmitted',
    updated_at: '-',
    company_name: 'グリーン建設株式会社',
    industry_category: '建設・建築・土木',
    address: '○○市南町7-1',
    contact: '総務部：高橋（TEL: 0942-00-4444）',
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
      { yearLabel: '2023年卒', jobOpenings: null, applicants: null, hired: null, turnover: null }
    ]
  }
];

// ==================== アプリケーション状態 ====================

let isBackendOnline = false;
let adminEditingRecord: CompanyRecord | null = null;
let currentPreviewData: CompanyFormData | null = null;
let selectedCategoryFilter = 'ALL';
let adminCategoryFilter = 'ALL';

// ==================== ローカルストレージ操作 ====================

function loadRecords(): CompanyRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_RECORDS);
    if (raw) {
      return JSON.parse(raw) as CompanyRecord[];
    }
  } catch (e) {
    console.error('Failed to load records:', e);
  }
  saveRecords(INITIAL_DEMO_RECORDS);
  return JSON.parse(JSON.stringify(INITIAL_DEMO_RECORDS)) as CompanyRecord[];
}

function saveRecords(records: CompanyRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_RECORDS, JSON.stringify(records));
  } catch (e) {
    showToast('ブラウザ保存容量の上限に近づいています。画像サイズを小さくしてください。', 'error');
  }
}

function loadDraft(): DraftRecord | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_DRAFT);
    return raw ? (JSON.parse(raw) as DraftRecord) : null;
  } catch (e) {
    return null;
  }
}

function saveDraft(data: CompanyFormData): boolean {
  try {
    const draft: DraftRecord = {
      ...data,
      saved_at: getNowString()
    };
    localStorage.setItem(STORAGE_KEY_DRAFT, JSON.stringify(draft));
    return true;
  } catch (e) {
    showToast('下書きの保存に失敗しました（画像容量が大きい可能性があります）', 'error');
    return false;
  }
}

function clearDraft(): void {
  localStorage.removeItem(STORAGE_KEY_DRAFT);
}

function getNowString(): string {
  const d = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return '';
  return String(str).replace(/[&<>"']/g, (m) => {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    };
    return map[m] || m;
  });
}

// ==================== UIユーティリティ（トースト・確認モーダル） ====================

function showToast(message: string, type: 'success' | 'error' | 'info' = 'info'): void {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  const styles: Record<string, string> = {
    success: 'bg-emerald-600 text-white',
    error: 'bg-rose-600 text-white',
    info: 'bg-slate-800 text-white'
  };
  toast.className = `${styles[type]} px-4 py-3 rounded-xl shadow-lg text-sm font-medium pointer-events-auto transition-all duration-200 flex items-center justify-between gap-3`;
  toast.innerHTML = `<span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 250);
  }, 3200);
}

function showConfirmDialog(title: string, message: string): Promise<boolean> {
  return new Promise((resolve) => {
    const modal = document.getElementById('confirm-modal');
    const titleEl = document.getElementById('confirm-title');
    const msgEl = document.getElementById('confirm-message');
    const okBtn = document.getElementById('confirm-ok-btn');
    const cancelBtn = document.getElementById('confirm-cancel-btn');

    if (!modal || !titleEl || !msgEl || !okBtn || !cancelBtn) {
      resolve(false);
      return;
    }

    titleEl.textContent = title;
    msgEl.textContent = message;
    modal.classList.remove('hidden');

    const cleanup = (result: boolean): void => {
      modal.classList.add('hidden');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      resolve(result);
    };

    const onOk = (): void => cleanup(true);
    const onCancel = (): void => cleanup(false);

    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
  });
}

function updateConnectionBadge(online: boolean): void {
  isBackendOnline = online;
  const badge = document.getElementById('connection-badge');
  if (!badge) return;

  if (online) {
    badge.className =
      'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200';
    badge.innerHTML = '<span class="w-2 h-2 rounded-full bg-emerald-500"></span>Flask API接続中';
  } else {
    badge.className =
      'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200';
    badge.innerHTML = '<span class="w-2 h-2 rounded-full bg-amber-500"></span>ローカルデモ動作中';
  }
}

// ==================== API通信モジュール（仕様書準拠＋自動フォールバック） ====================

/**
 * 公開済みPDF一覧を取得する (GET /api/public-pdfs)
 */
export async function fetchPublicPdfs(): Promise<CompanyRecord[]> {
  try {
    const res = await fetch(`${API_BASE}/public-pdfs`);
    if (!res.ok) throw new Error('API Error');
    const data: unknown = await res.json();
    updateConnectionBadge(true);

    const files: string[] = Array.isArray(data)
      ? (data as string[])
      : ((data as { files?: string[] }).files ?? []);
    const localRecords = loadRecords();

    return files.map((file) => {
      const cleanName = file.replace(/_紹介シート\.pdf$/i, '').replace(/\.pdf$/i, '');
      const matched = localRecords.find((r) => r.filename === file || r.company_name === cleanName);
      if (matched) {
        return {
          ...matched,
          filename: file,
          status: 'published',
          is_server_file: true
        };
      }

      return {
        id: file,
        filename: file,
        status: 'published',
        updated_at: '-',
        is_server_file: true,
        company_name: cleanName,
        industry_category: 'その他',
        address: '',
        contact: '',
        photo_data_url: '',
        pr_text: 'サーバー上の公開済みPDFファイルです（右下の「サーバー生成PDFを開く」から実物を確認できます）。',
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
          { yearLabel: '2023年卒', jobOpenings: null, applicants: null, hired: null, turnover: null }
        ]
      };
    });
  } catch (e) {
    updateConnectionBadge(false);
    return loadRecords().filter((r) => r.status === 'published');
  }
}

/**
 * 承認待ちPDF一覧を取得する (GET /api/admin/pending)
 */
export async function fetchPendingRequests(): Promise<CompanyRecord[]> {
  try {
    const res = await fetch(`${API_BASE}/admin/pending`);
    if (!res.ok) throw new Error('API Error');
    const data = (await res.json()) as { items?: Array<{ filename: string; company_name: string }> };
    updateConnectionBadge(true);

    const items = data.items ?? [];
    const localRecords = loadRecords();

    return items.map((item) => {
      const matched = localRecords.find(
        (r) => r.filename === item.filename || r.company_name === item.company_name
      );
      if (matched) {
        return {
          ...matched,
          filename: item.filename,
          status: 'pending',
          is_server_file: true
        };
      }
      return {
        id: item.filename,
        filename: item.filename,
        status: 'pending',
        updated_at: '-',
        is_server_file: true,
        company_name: item.company_name,
        industry_category: 'その他',
        address: '',
        contact: '',
        photo_data_url: '',
        pr_text: 'サーバー上の承認待ちPDFファイルです。',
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
          { yearLabel: '2023年卒', jobOpenings: null, applicants: null, hired: null, turnover: null }
        ]
      };
    });
  } catch (e) {
    updateConnectionBadge(false);
    return loadRecords().filter((r) => r.status === 'pending');
  }
}

/**
 * 企業入力データを送信する (POST /api/submit)
 * ※現在の app.py が期待する catchphrase / description を自動生成して互換性を維持
 */
export async function submitCompanyData(
  formData: CompanyFormData,
  isAdminOverride = false
): Promise<ApiResponse> {
  const combinedDescription = [
    formData.pr_text ? `【企業PR】${formData.pr_text}` : '',
    formData.job_description ? `【仕事内容】${formData.job_description}` : '',
    formData.required_skills ? `【求める能力】${formData.required_skills}` : '',
    formData.senior_message ? `【先輩メッセージ】${formData.senior_message}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  const payloadForBackend = {
    ...formData,
    catchphrase: formData.industry_category || '市内企業紹介',
    description: combinedDescription || '企業紹介データ'
  };

  try {
    const res = await fetch(`${API_BASE}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadForBackend)
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as Partial<ApiResponse>;
      throw new Error(errJson.message || '送信エラーが発生しました');
    }
    const result = (await res.json()) as ApiResponse;
    updateConnectionBadge(true);
    upsertLocalRecord(formData, isAdminOverride ? (formData.status || 'published') : 'pending');
    return result;
  } catch (e) {
    updateConnectionBadge(false);
    const nextStatus: RecordStatus = isAdminOverride ? (formData.status || 'published') : 'pending';
    upsertLocalRecord(formData, nextStatus);
    return {
      status: 'success',
      message: isAdminOverride
        ? '市役所管理者として企業情報を更新しました'
        : '市役所へのアップロード申請が完了しました（検閲後に公開されます）'
    };
  }
}

function upsertLocalRecord(formData: CompanyFormData, status: RecordStatus): void {
  const records = loadRecords();
  // app.py の命名規則（{company_name}_紹介シート.pdf）に合わせる
  const filename = `${formData.company_name}_紹介シート.pdf`;
  const existingIdx = records.findIndex(
    (r) => (formData.id && r.id === formData.id) || r.company_name === formData.company_name
  );
  const updatedRecord: CompanyRecord = {
    ...formData,
    id: formData.id || `comp-${Date.now()}`,
    filename,
    status,
    updated_at: getNowString()
  };

  if (existingIdx >= 0) {
    records[existingIdx] = updatedRecord;
  } else {
    records.unshift(updatedRecord);
  }
  saveRecords(records);
}

/**
 * 承認待ちPDFを公開する (POST /api/admin/approve)
 */
export async function approveRequest(filename: string): Promise<void> {
  try {
    const res = await fetch(`${API_BASE}/admin/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename })
    });
    if (!res.ok) throw new Error('API Error');
  } catch (e) {
    // ローカル更新へフォールバック
  }
  const records = loadRecords();
  const target = records.find((r) => r.filename === filename);
  if (target) {
    target.status = 'published';
    target.updated_at = getNowString();
    saveRecords(records);
  }
}

/**
 * 承認待ちPDFを却下・削除する (POST /api/admin/reject)
 */
export async function rejectRequest(filename: string): Promise<void> {
  try {
    const res = await fetch(`${API_BASE}/admin/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename })
    });
    if (!res.ok) throw new Error('API Error');
  } catch (e) {
    // ローカル更新へフォールバック
  }
  const records = loadRecords().filter((r) => r.filename !== filename);
  saveRecords(records);
}

// ==================== 共通A4企業紹介シート HTMLビルダー ====================

function renderA4SheetHtml(data: CompanyFormData): string {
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
    { yearLabel: '2023年卒', jobOpenings: null, applicants: null, hired: null, turnover: null }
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
    ['turnover', '離職者数']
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

// ==================== プレビューモーダル＆一括PDF印刷制御 ====================

function openSheetPreviewModal(data: CompanyFormData, titleText = 'A4企業紹介シート プレビュー'): void {
  currentPreviewData = data;
  const modal = document.getElementById('preview-modal');
  const titleEl = document.getElementById('preview-modal-title');
  const bodyEl = document.getElementById('preview-modal-body');
  if (!modal || !titleEl || !bodyEl) return;

  const rec = data as Partial<CompanyRecord>;
  const serverPdfUrl =
    isBackendOnline && rec.filename
      ? rec.status === 'pending'
        ? `${BACKEND_ORIGIN}/admin/view/${encodeURIComponent(rec.filename)}`
        : `${BACKEND_ORIGIN}/view/${encodeURIComponent(rec.filename)}`
      : '';

  titleEl.textContent = titleText;
  bodyEl.innerHTML = `
    <div class="w-full max-w-[560px] space-y-3">
      ${
        serverPdfUrl
          ? `<div class="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-center justify-between gap-2">
              <span class="text-xs text-emerald-900 font-medium">Flaskサーバー側で生成された本物のPDFを確認できます</span>
              <a href="${serverPdfUrl}" target="_blank" rel="noopener" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shrink-0">
                サーバー生成PDFを開く ↗
              </a>
            </div>`
          : ''
      }
      ${renderA4SheetHtml(data)}
    </div>
  `;
  modal.classList.remove('hidden');
}

function printRecordsAsPdf(recordsList: CompanyFormData[]): void {
  if (!recordsList || recordsList.length === 0) {
    showToast('出力対象の企業データがありません', 'error');
    return;
  }
  const printArea = document.getElementById('print-area');
  if (!printArea) return;

  printArea.innerHTML = recordsList
    .map(
      (rec) => `
    <div class="print-page">
      ${renderA4SheetHtml(rec)}
    </div>
  `
    )
    .join('');

  showToast(
    `${recordsList.length}社分のA4冊子データを出力します。印刷ダイアログで「PDFに保存」を選択してください。`,
    'info'
  );
  setTimeout(() => {
    window.print();
  }, 250);
}

function initPreviewModalEvents(): void {
  document.getElementById('preview-close-btn')?.addEventListener('click', () => {
    document.getElementById('preview-modal')?.classList.add('hidden');
  });

  document.getElementById('preview-print-single-btn')?.addEventListener('click', () => {
    if (currentPreviewData) {
      printRecordsAsPdf([currentPreviewData]);
    }
  });
}

// ==================== 4:3 画像トリミング処理 ====================

let cropState: CropState = {
  img: null,
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  isDragging: false,
  startX: 0,
  startY: 0,
  onComplete: null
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
      const targetH = 300; // 4:3 固定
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
        onComplete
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

  // 三分割ガイドグリッド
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

  const getPos = (e: MouseEvent | TouchEvent): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    return {
      x: (clientX - rect.left) * (canvas.width / rect.width),
      y: (clientY - rect.top) * (canvas.height / rect.height)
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
    outCanvas.height = 480; // 4:3 高画質出力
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
      const croppedDataUrl = outCanvas.toDataURL('image/jpeg', 0.85);
      cropState.onComplete?.(croppedDataUrl);
    }
    closeCropModal();
    showToast('写真を 4:3 比率でトリミングしました', 'success');
  });
}

// ==================== 1. 高校生向け閲覧画面 (renderIndexPage) ====================

export async function renderIndexPage(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) return;

  app.innerHTML = `<div class="text-center py-12 text-slate-500">企業データを読み込み中...</div>`;

  const allPublished = await fetchPublicPdfs();
  const filtered =
    selectedCategoryFilter === 'ALL'
      ? allPublished
      : allPublished.filter((item) => item.industry_category === selectedCategoryFilter);

  app.innerHTML = `
    <div class="space-y-6">
      <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 class="text-lg sm:text-xl font-bold text-slate-900">参加企業一覧（承認済み公開シート）</h2>
            <p class="text-xs sm:text-sm text-slate-500 mt-1">
              希望する業種（職種カテゴリ）で絞り込み、個別の企業紹介シート閲覧や、業種別まとめPDFの一括出力が可能です。
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <select id="index-category-select" class="px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500">
              <option value="ALL" ${selectedCategoryFilter === 'ALL' ? 'selected' : ''}>すべての業種（${allPublished.length}社）</option>
              ${JOB_CATEGORIES.map((cat) => {
                const count = allPublished.filter((r) => r.industry_category === cat).length;
                return `<option value="${escapeHtml(cat)}" ${selectedCategoryFilter === cat ? 'selected' : ''}>${escapeHtml(cat)}（${count}社）</option>`;
              }).join('')}
            </select>
            <button type="button" id="index-bulk-pdf-btn" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold shadow-xs transition cursor-pointer">
              表示中の業種をまとめてPDF出力（${filtered.length}社）
            </button>
          </div>
        </div>
      </div>

      ${
        filtered.length === 0
          ? `<div class="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">
              該当する業種の企業紹介シートはまだ公開されていません。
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
                      <p class="text-xs text-slate-600 line-clamp-3 mb-3 leading-relaxed">${escapeHtml(item.pr_text || '企業PR情報をご覧ください。')}</p>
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
                    <button type="button" data-preview-idx="${idx}" class="view-sheet-btn flex-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer">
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

  document.getElementById('index-category-select')?.addEventListener('change', (e) => {
    selectedCategoryFilter = (e.target as HTMLSelectElement).value;
    void renderIndexPage();
  });

  document.getElementById('index-bulk-pdf-btn')?.addEventListener('click', () => {
    printRecordsAsPdf(filtered);
  });

  document.querySelectorAll<HTMLButtonElement>('.view-sheet-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-preview-idx'));
      const target = filtered[idx];
      if (target) {
        openSheetPreviewModal(target, `${target.company_name}（A4企業紹介シート）`);
      }
    });
  });
}

// ==================== 2. 企業向け入力フォーム画面 (renderFormPage) ====================

export function renderFormPage(): void {
  const app = document.getElementById('app');
  if (!app) return;

  const isAdminEdit = Boolean(adminEditingRecord);
  const savedDraft = !isAdminEdit ? loadDraft() : null;

  const initData: CompanyFormData = adminEditingRecord
    ? adminEditingRecord
    : {
        id: '',
        company_name: '',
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
          { yearLabel: '2023年卒', jobOpenings: null, applicants: null, hired: null, turnover: null }
        ]
      };

  let currentPhotoDataUrl = initData.photo_data_url || '';

  const textFields: Array<{
    name: 'pr_text' | 'job_description' | 'required_skills' | 'senior_message';
    label: string;
    max: number;
    rows: number;
    placeholder: string;
  }> = [
    {
      name: 'pr_text',
      label: '企業PR',
      max: 160,
      rows: 3,
      placeholder: '会社の強み、事業の特徴、職場の雰囲気などを記入してください。'
    },
    {
      name: 'job_description',
      label: '仕事内容',
      max: 160,
      rows: 3,
      placeholder: '高卒新入社員が担当する具体的な業務内容や研修の流れを記入してください。'
    },
    {
      name: 'required_skills',
      label: '求める能力',
      max: 120,
      rows: 2,
      placeholder: 'どのような意欲や姿勢を持った高校生に来てほしいかを記入してください。'
    },
    {
      name: 'senior_message',
      label: '先輩社員からのメッセージ',
      max: 140,
      rows: 2,
      placeholder: '若手社員からのリアルなメッセージや職場の魅力を記入してください。'
    }
  ];

  const historyRows: Array<[keyof Omit<RecruitmentRecord, 'yearLabel'>, string]> = [
    ['jobOpenings', '求人数'],
    ['applicants', '応募者数※'],
    ['hired', '採用者数※'],
    ['turnover', '離職者数']
  ];

  app.innerHTML = `
    <div class="space-y-4">
      <div class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <h2 class="text-lg font-bold text-slate-900">
              ${isAdminEdit ? '【市役所管理者編集】企業概要の書き換え' : '企業紹介シート 入力・申請フォーム'}
            </h2>
            ${isAdminEdit ? '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-100 text-indigo-700">管理者モード</span>' : ''}
          </div>
          <p class="text-xs text-slate-500 mt-1">
            入力内容は右側のA4紙面プレビューにリアルタイムで反映されます。途中保存や送信前プレビュー確認が可能です。
          </p>
        </div>
        <button type="button" id="form-back-btn" class="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer">
          ← ${isAdminEdit ? '管理者画面へ戻る' : 'トップ一覧へ戻る'}
        </button>
      </div>

      ${
        savedDraft
          ? `<div id="draft-banner" class="bg-blue-50 border border-blue-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div class="text-xs sm:text-sm text-blue-900">
                <span class="font-bold">途中保存されたデータがあります</span>
                <span class="text-blue-700 ml-1">（保存日時: ${escapeHtml(savedDraft.saved_at || '不明')} / 企業名: ${escapeHtml(savedDraft.company_name || '未入力')}）</span>
              </div>
              <div class="flex items-center gap-2">
                <button type="button" id="restore-draft-btn" class="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer">
                  続きから復元する
                </button>
                <button type="button" id="discard-draft-btn" class="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 text-xs cursor-pointer">
                  破棄
                </button>
              </div>
            </div>`
          : ''
      }

      <div class="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form id="company-form" class="xl:col-span-7 space-y-5">
          <section class="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <h3 class="text-sm font-bold text-slate-900 border-l-4 border-blue-600 pl-2.5">1. 企業基本情報・業種・写真（4:3）</h3>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">企業名 <span class="text-rose-600">*</span></label>
                <input type="text" name="company_name" required value="${escapeHtml(initData.company_name)}" placeholder="例：株式会社○○製作所" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">主な業種・職種カテゴリ <span class="text-rose-600">*</span></label>
                <select name="industry_category" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none">
                  ${JOB_CATEGORIES.map((cat) => `<option value="${escapeHtml(cat)}" ${initData.industry_category === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`).join('')}
                </select>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">所在地</label>
                <input type="text" name="address" value="${escapeHtml(initData.address)}" placeholder="例：○○市中央町1-2-3" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">連絡先・採用窓口・URL <span class="text-rose-600">*</span></label>
                <input type="text" name="contact" required value="${escapeHtml(initData.contact)}" placeholder="例：採用担当（TEL: 0942-00-0000）" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none" />
              </div>
            </div>

            <div class="bg-slate-50 rounded-xl p-3.5 border border-slate-200">
              <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div>
                  <span class="text-xs font-bold text-slate-700 block">職場・社員写真（比率 4:3 自動トリミング）</span>
                  <span class="text-[11px] text-slate-500">画像を選択すると切り抜き位置・ズームの調整画面が開きます。</span>
                </div>
                <div class="flex items-center gap-2">
                  <label class="px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer shadow-2xs">
                    画像を選択・トリミング
                    <input type="file" id="photo-file-input" accept="image/*" class="hidden" />
                  </label>
                  <button type="button" id="photo-clear-btn" class="px-2.5 py-2 rounded-xl text-xs text-rose-600 hover:bg-rose-50 cursor-pointer">
                    削除
                  </button>
                </div>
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
                  <span class="text-[11px] text-slate-400"><span id="count-${f.name}">0</span> / ${f.max}文字</span>
                </div>
                <textarea name="${f.name}" maxlength="${f.max}" rows="${f.rows}" placeholder="${f.placeholder}" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none">${escapeHtml(initData[f.name] || '')}</textarea>
              </div>
            `
              )
              .join('')}
          </section>

          <section class="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <h3 class="text-sm font-bold text-slate-900 border-l-4 border-blue-600 pl-2.5">3. 労働条件・処遇データ（2026年4月見込み / 2024年実績）</h3>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">高卒新卒者総支給額見込み（円）</label>
                <input type="number" name="starting_salary" value="${escapeHtml(initData.starting_salary ?? '')}" placeholder="例：195000" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">賞与（2024年）</label>
                <input type="text" name="bonus" value="${escapeHtml(initData.bonus ?? '')}" placeholder="例：年2回（計3.5ヶ月分）" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">月平均残業時間（時間）</label>
                <input type="number" step="0.1" min="0" name="overtime_hours" value="${escapeHtml(initData.overtime_hours ?? '')}" placeholder="例：10.5" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">年間休日数（日）</label>
                <input type="number" min="0" max="366" name="annual_holidays" value="${escapeHtml(initData.annual_holidays ?? '')}" placeholder="例：120" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">年平均有給取得日数（日）</label>
                <input type="number" step="0.1" min="0" name="paid_leave_days" value="${escapeHtml(initData.paid_leave_days ?? '')}" placeholder="例：12.5" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">平均勤続年数（年）</label>
                <input type="number" step="0.1" min="0" name="average_tenure" value="${escapeHtml(initData.average_tenure ?? '')}" placeholder="例：14.2" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
              </div>
            </div>
          </section>

          <section class="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
            <div class="flex items-center justify-between">
              <h3 class="text-sm font-bold text-slate-900 border-l-4 border-blue-600 pl-2.5">4. 採用・定着実績（高卒程度の人数）</h3>
              <span class="text-xs text-slate-400">単位：人</span>
            </div>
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
                          return `
                          <td class="border border-slate-200 p-1.5">
                            <input type="number" min="0" name="${key}_${yr}" value="${escapeHtml(val)}" class="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-center text-sm" />
                          </td>
                        `;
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
            <div class="flex flex-wrap items-center gap-2">
              ${
                !isAdminEdit
                  ? `<button type="button" id="save-draft-btn" class="px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-xs sm:text-sm font-bold cursor-pointer">
                      入力内容を途中保存
                    </button>`
                  : ''
              }
              <button type="button" id="pre-submit-preview-btn" class="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-bold cursor-pointer">
                送信前プレビューで確認
              </button>
            </div>
            <button type="submit" class="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer">
              ${isAdminEdit ? '変更内容を保存して更新する' : '市役所にアップロード申請をする'}
            </button>
          </div>
        </form>

        <aside class="xl:col-span-5 xl:sticky xl:top-20 space-y-2">
          <div class="flex items-center justify-between px-1">
            <span class="text-xs font-bold text-slate-600">リアルタイム A4紙面イメージ</span>
            <span class="text-[11px] text-slate-400">入力に合わせて自動更新</span>
          </div>
          <div id="live-preview-container" class="bg-slate-200/70 p-3 rounded-2xl border border-slate-300"></div>
        </aside>
      </div>
    </div>
  `;

  const formEl = document.getElementById('company-form') as HTMLFormElement;

  function collectCurrentFormObject(): CompanyFormData {
    const fd = new FormData(formEl);
    const numOrNull = (key: string): number | null => {
      const v = fd.get(key);
      return v !== null && String(v).trim() !== '' ? Number(v) : null;
    };

    return {
      id: initData.id || '',
      status: initData.status || 'pending',
      company_name: String(fd.get('company_name') || '').trim(),
      industry_category: String(fd.get('industry_category') || JOB_CATEGORIES[0]),
      address: String(fd.get('address') || '').trim(),
      contact: String(fd.get('contact') || '').trim(),
      photo_data_url: currentPhotoDataUrl,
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
          turnover: numOrNull('turnover_2025')
        },
        {
          yearLabel: '2024年卒',
          jobOpenings: numOrNull('jobOpenings_2024'),
          applicants: numOrNull('applicants_2024'),
          hired: numOrNull('hired_2024'),
          turnover: numOrNull('turnover_2024')
        },
        {
          yearLabel: '2023年卒',
          jobOpenings: numOrNull('jobOpenings_2023'),
          applicants: numOrNull('applicants_2023'),
          hired: numOrNull('hired_2023'),
          turnover: numOrNull('turnover_2023')
        }
      ]
    };
  }

  function updateLivePreviewAndCounters(): void {
    const currentObj = collectCurrentFormObject();
    const previewContainer = document.getElementById('live-preview-container');
    if (previewContainer) {
      previewContainer.innerHTML = renderA4SheetHtml(currentObj);
    }

    (['pr_text', 'job_description', 'required_skills', 'senior_message'] as const).forEach((name) => {
      const counterEl = document.getElementById(`count-${name}`);
      if (counterEl) {
        counterEl.textContent = String((currentObj[name] || '').length);
      }
    });
  }

  updateLivePreviewAndCounters();
  formEl.addEventListener('input', updateLivePreviewAndCounters);
  formEl.addEventListener('change', updateLivePreviewAndCounters);

  document.getElementById('form-back-btn')?.addEventListener('click', () => {
    if (isAdminEdit) {
      adminEditingRecord = null;
      navigateTo('admin');
    } else {
      navigateTo('index');
    }
  });

  if (savedDraft) {
    document.getElementById('restore-draft-btn')?.addEventListener('click', () => {
      const setField = (name: string, val: string): void => {
        const el = formEl.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
        if (el) el.value = val;
      };

      setField('company_name', savedDraft.company_name || '');
      setField('industry_category', savedDraft.industry_category || JOB_CATEGORIES[0]);
      setField('address', savedDraft.address || '');
      setField('contact', savedDraft.contact || '');
      setField('pr_text', savedDraft.pr_text || '');
      setField('job_description', savedDraft.job_description || '');
      setField('required_skills', savedDraft.required_skills || '');
      setField('senior_message', savedDraft.senior_message || '');
      setField('starting_salary', savedDraft.starting_salary ?? '');
      setField('bonus', savedDraft.bonus ?? '');
      setField('overtime_hours', savedDraft.overtime_hours !== null ? String(savedDraft.overtime_hours) : '');
      setField('annual_holidays', savedDraft.annual_holidays !== null ? String(savedDraft.annual_holidays) : '');
      setField('paid_leave_days', savedDraft.paid_leave_days !== null ? String(savedDraft.paid_leave_days) : '');
      setField('average_tenure', savedDraft.average_tenure !== null ? String(savedDraft.average_tenure) : '');
      currentPhotoDataUrl = savedDraft.photo_data_url || '';

      (savedDraft.recruitment_history || []).forEach((h, idx) => {
        const yr = ['2025', '2024', '2023'][idx];
        if (!yr) return;
        (['jobOpenings', 'applicants', 'hired', 'turnover'] as const).forEach((k) => {
          const val = h[k];
          setField(`${k}_${yr}`, val !== null && val !== undefined ? String(val) : '');
        });
      });

      updateLivePreviewAndCounters();
      document.getElementById('draft-banner')?.remove();
      showToast('途中保存データを復元しました', 'success');
    });

    document.getElementById('discard-draft-btn')?.addEventListener('click', () => {
      clearDraft();
      document.getElementById('draft-banner')?.remove();
      showToast('下書きデータを破棄しました', 'info');
    });
  }

  document.getElementById('photo-file-input')?.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    openImageCropper(file, (croppedUrl) => {
      currentPhotoDataUrl = croppedUrl;
      updateLivePreviewAndCounters();
    });
    input.value = '';
  });

  document.getElementById('photo-clear-btn')?.addEventListener('click', () => {
    currentPhotoDataUrl = '';
    updateLivePreviewAndCounters();
    showToast('写真を削除しました', 'info');
  });

  document.getElementById('save-draft-btn')?.addEventListener('click', () => {
    const data = collectCurrentFormObject();
    if (saveDraft(data)) {
      if (data.company_name) {
        upsertLocalRecord(data, 'draft');
      }
      showToast('入力内容をブラウザに途中保存しました', 'success');
    }
  });

  document.getElementById('pre-submit-preview-btn')?.addEventListener('click', () => {
    const data = collectCurrentFormObject();
    openSheetPreviewModal(data, '【送信前確認】A4企業紹介シート プレビュー');
  });

  formEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = collectCurrentFormObject();
    if (!payload.company_name) {
      showToast('企業名を入力してください', 'error');
      return;
    }
    try {
      const res = await submitCompanyData(payload, isAdminEdit);
      if (!isAdminEdit) {
        clearDraft();
      }
      showToast(res.message || '申請が完了しました', 'success');
      if (isAdminEdit) {
        adminEditingRecord = null;
        navigateTo('admin');
      } else {
        navigateTo('index');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '送信に失敗しました';
      showToast(msg, 'error');
    }
  });
}

// ==================== 3. 市役所管理者画面 (renderAdminPage) ====================

export async function renderAdminPage(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) return;

  app.innerHTML = `<div class="text-center py-12 text-slate-500">管理データを読み込み中...</div>`;

  const serverPendingList = await fetchPendingRequests();
  const localRecords = loadRecords();

  // Flask接続中はサーバー上の承認待ちリストを正とし、ローカルのその他ステータスと統合
  const pendingList: CompanyRecord[] = isBackendOnline
    ? serverPendingList
    : localRecords.filter((r) => r.status === 'pending');

  const nonPendingRecords = localRecords.filter((r) => r.status !== 'pending');
  const allRecords: CompanyRecord[] = [...pendingList, ...nonPendingRecords];

  const filteredAll =
    adminCategoryFilter === 'ALL'
      ? allRecords
      : allRecords.filter((r) => r.industry_category === adminCategoryFilter);

  const statusBadge = (st: RecordStatus): string => {
    switch (st) {
      case 'published':
        return '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">公開中</span>';
      case 'pending':
        return '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800">承認待ち</span>';
      case 'draft':
        return '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800">下書き保存中</span>';
      default:
        return '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-600">未提出</span>';
    }
  };

  app.innerHTML = `
    <div class="space-y-6">
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div class="text-xs text-slate-500">全参加企業数</div>
          <div class="text-2xl font-bold text-slate-900 mt-1">${allRecords.length}<span class="text-xs font-normal ml-1">社</span></div>
        </div>
        <div class="bg-white rounded-2xl border border-amber-200 p-4 shadow-xs">
          <div class="text-xs text-amber-700 font-bold">承認待ち（要検閲）</div>
          <div class="text-2xl font-bold text-amber-600 mt-1">${pendingList.length}<span class="text-xs font-normal ml-1">社</span></div>
        </div>
        <div class="bg-white rounded-2xl border border-emerald-200 p-4 shadow-xs">
          <div class="text-xs text-emerald-700 font-bold">承認・公開済み</div>
          <div class="text-2xl font-bold text-emerald-600 mt-1">${allRecords.filter((r) => r.status === 'published').length}<span class="text-xs font-normal ml-1">社</span></div>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div class="text-xs text-slate-500">未提出・下書き中</div>
          <div class="text-2xl font-bold text-slate-700 mt-1">${allRecords.filter((r) => r.status === 'unsubmitted' || r.status === 'draft').length}<span class="text-xs font-normal ml-1">社</span></div>
        </div>
      </div>

      <section class="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
        <h2 class="text-base font-bold text-slate-900 mb-3 flex items-center gap-2">
          <span class="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
          承認待ち申請一覧（検閲・公開処理）
        </h2>
        ${
          pendingList.length === 0
            ? `<p class="text-sm text-slate-500 py-4 text-center bg-slate-50 rounded-xl">現在、承認待ちの申請はありません。</p>`
            : `<div class="overflow-x-auto">
                <table class="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr class="border-b border-slate-200 text-xs text-slate-500">
                      <th class="py-2.5 px-3">企業名</th>
                      <th class="py-2.5 px-3">業種カテゴリ</th>
                      <th class="py-2.5 px-3">申請日時</th>
                      <th class="py-2.5 px-3 text-right">検閲・操作</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100">
                    ${pendingList
                      .map(
                        (item) => `
                      <tr>
                        <td class="py-3 px-3 font-bold text-slate-900">${escapeHtml(item.company_name)}</td>
                        <td class="py-3 px-3 text-xs"><span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">${escapeHtml(item.industry_category || 'その他')}</span></td>
                        <td class="py-3 px-3 text-xs text-slate-500">${escapeHtml(item.updated_at || '-')}</td>
                        <td class="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                          <button type="button" data-id="${escapeHtml(item.id)}" class="admin-preview-btn px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer">
                            PDFプレビュー
                          </button>
                          <button type="button" data-id="${escapeHtml(item.id)}" class="admin-edit-btn px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold cursor-pointer">
                            内容編集
                          </button>
                          <button type="button" data-file="${escapeHtml(item.filename)}" class="approve-btn px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer">
                            承認して公開
                          </button>
                          <button type="button" data-file="${escapeHtml(item.filename)}" class="reject-btn px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer">
                            却下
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

      <section class="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 class="text-base font-bold text-slate-900">参加企業ごとの編集・提出状況一覧</h2>
            <p class="text-xs text-slate-500 mt-0.5">変更依頼があった企業の「内容編集（市役所側書き換え）」や、高校別の「職種ごと一括PDF出力」が行えます。</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <select id="admin-category-select" class="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-medium text-slate-700">
              <option value="ALL" ${adminCategoryFilter === 'ALL' ? 'selected' : ''}>すべての業種（${allRecords.length}社）</option>
              ${JOB_CATEGORIES.map((cat) => `<option value="${escapeHtml(cat)}" ${adminCategoryFilter === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`).join('')}
            </select>
            <button type="button" id="admin-bulk-pdf-btn" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold shadow-xs cursor-pointer">
              選択業種の公開シートを一括PDF出力
            </button>
          </div>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-sm text-left border-collapse">
            <thead>
              <tr class="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                <th class="py-2.5 px-3">ステータス</th>
                <th class="py-2.5 px-3">企業名</th>
                <th class="py-2.5 px-3">業種カテゴリ</th>
                <th class="py-2.5 px-3">最終更新</th>
                <th class="py-2.5 px-3 text-right">管理操作</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${filteredAll
                .map(
                  (item) => `
                <tr class="hover:bg-slate-50/70">
                  <td class="py-3 px-3 whitespace-nowrap">${statusBadge(item.status)}</td>
                  <td class="py-3 px-3 font-bold text-slate-900">${escapeHtml(item.company_name)}</td>
                  <td class="py-3 px-3 text-xs text-slate-600">${escapeHtml(item.industry_category || '未設定')}</td>
                  <td class="py-3 px-3 text-xs text-slate-500">${escapeHtml(item.updated_at || '-')}</td>
                  <td class="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                    <button type="button" data-id="${escapeHtml(item.id)}" class="admin-preview-btn px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium cursor-pointer">
                      シート確認
                    </button>
                    <button type="button" data-id="${escapeHtml(item.id)}" class="admin-edit-btn px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer">
                      内容を編集（書き換え）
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
  `;

  document.getElementById('admin-category-select')?.addEventListener('change', (e) => {
    adminCategoryFilter = (e.target as HTMLSelectElement).value;
    void renderAdminPage();
  });

  document.getElementById('admin-bulk-pdf-btn')?.addEventListener('click', () => {
    const targetPublished = filteredAll.filter((r) => r.status === 'published');
    if (targetPublished.length === 0) {
      showToast('選択された業種に公開済みの企業シートがありません', 'error');
      return;
    }
    printRecordsAsPdf(targetPublished);
  });

  document.querySelectorAll<HTMLButtonElement>('.admin-preview-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const target = allRecords.find((r) => r.id === id);
      if (target) {
        openSheetPreviewModal(target, `${target.company_name}（管理者プレビュー）`);
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.admin-edit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const target = allRecords.find((r) => r.id === id);
      if (target) {
        adminEditingRecord = JSON.parse(JSON.stringify(target)) as CompanyRecord;
        navigateTo('form');
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.approve-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const filename = btn.getAttribute('data-file');
      if (!filename) return;
      await approveRequest(filename);
      showToast('承認して一般公開しました', 'success');
      void renderAdminPage();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.reject-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const filename = btn.getAttribute('data-file');
      if (!filename) return;
      const ok = await showConfirmDialog(
        '申請の却下確認',
        `「${filename}」の申請を却下（削除）してもよろしいですか？`
      );
      if (!ok) return;
      await rejectRequest(filename);
      showToast('申請を却下しました', 'info');
      void renderAdminPage();
    });
  });
}

// ==================== ルーティング制御（iFrame・実環境両対応） ====================

function updateActiveNav(route: RouteName): void {
  document.querySelectorAll<HTMLElement>('.nav-link').forEach((el) => {
    el.classList.remove('bg-white', 'text-blue-600', 'shadow-xs', 'font-bold');
    el.classList.add('text-slate-600', 'hover:text-slate-900');
  });

  const activeId = route === 'form' ? 'nav-form' : route === 'admin' ? 'nav-admin' : 'nav-index';
  const activeEl = document.getElementById(activeId);
  if (activeEl) {
    activeEl.classList.remove('text-slate-600', 'hover:text-slate-900');
    activeEl.classList.add('bg-white', 'text-blue-600', 'shadow-xs', 'font-bold');
  }
}

export function navigateTo(route: RouteName, updateHash = true): void {
  if (route !== 'form') {
    adminEditingRecord = null;
  }
  updateActiveNav(route);

  if (updateHash) {
    try {
      const targetHash = route === 'form' ? '#form' : route === 'admin' ? '#admin' : '';
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, '', targetHash || window.location.pathname + window.location.search);
      }
    } catch (e) {
      // サンドボックス環境等でhistory操作が制限されている場合は無視して続行
    }
  }

  if (route === 'form') {
    renderFormPage();
  } else if (route === 'admin') {
    void renderAdminPage();
  } else {
    void renderIndexPage();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export function router(): void {
  const hash = window.location.hash;
  const route: RouteName = hash === '#form' ? 'form' : hash === '#admin' ? 'admin' : 'index';
  navigateTo(route, false);
}

// ==================== アプリケーション初期化 ====================

function bootstrap(): void {
  initPreviewModalEvents();
  initCropEvents();

  document.querySelectorAll<HTMLButtonElement>('.nav-link').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const rawRoute = btn.getAttribute('data-route');
      const route: RouteName = rawRoute === 'form' || rawRoute === 'admin' ? rawRoute : 'index';
      navigateTo(route, true);
    });
  });

  window.addEventListener('hashchange', router);
  router();
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}