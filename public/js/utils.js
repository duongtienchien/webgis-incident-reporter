// Tiện ích dùng chung: chống XSS, định dạng khoảng cách / thời gian, danh mục, thông báo toast

export const DEFAULT_CATEGORIES = [
  { value: 'ngap_nuoc', label: 'Ngập nước' },
  { value: 'tac_duong', label: 'Tắc đường' },
  { value: 'hong_den', label: 'Hỏng đèn' },
  { value: 'o_ga', label: 'Ổ gà / hư mặt đường' },
  { value: 'rac_thai', label: 'Rác thải' },
  { value: 'khac', label: 'Khác' },
];

export const CATEGORY_STYLE = {
  ngap_nuoc: { label: 'Ngập nước', color: '#0284c7', bg: '#e0f2fe', text: '#0369a1' },
  tac_duong: { label: 'Tắc đường', color: '#dc2626', bg: '#fee2e2', text: '#b91c1c' },
  hong_den:  { label: 'Hỏng đèn', color: '#d97706', bg: '#fef3c7', text: '#b45309' },
  o_ga:      { label: 'Ổ gà / hư mặt đường', color: '#7c3aed', bg: '#ede9fe', text: '#6d28d9' },
  rac_thai:  { label: 'Rác thải', color: '#16a34a', bg: '#dcfce7', text: '#15803d' },
  khac:      { label: 'Khác', color: '#475569', bg: '#f1f5f9', text: '#334155' },
};

export function getCategoryMeta(category, categoriesList = DEFAULT_CATEGORIES) {
  const style = CATEGORY_STYLE[category] || CATEGORY_STYLE.khac;
  const fromApi = categoriesList.find((c) => c.value === category);
  return {
    ...style,
    label: fromApi ? fromApi.label : style.label,
  };
}

/**
 * Chống XSS: thoát mọi ký tự HTML đặc biệt trước khi đưa chuỗi người dùng vào DOM / Popup Leaflet.
 */
export function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);
}

/**
 * Định dạng khoảng cách (mét) dễ đọc: 340 m hoặc 1.45 km
 */
export function formatDistance(meters) {
  if (meters === null || meters === undefined || Number.isNaN(Number(meters))) return '';
  const m = Number(meters);
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(2)} km`;
}

/**
 * Định dạng thời gian ISO sang định dạng Việt Nam dễ đọc
 */
export function formatDateTime(isoString) {
  if (!isoString) return 'Không rõ thời gian';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return String(isoString);
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

/**
 * Chuyển YYYY-MM-DD (từ <input type="date">) sang đầu ngày hoặc cuối ngày theo múi giờ máy người dùng
 * để lọc phía server (created_at >= from AND created_at <= to) bao trọn cả ngày kết thúc.
 */
export function dateInputToIsoBoundary(dateStr, boundary = 'start') {
  if (!dateStr) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return null;
  const dt = boundary === 'end'
    ? new Date(y, m - 1, d, 23, 59, 59, 999)
    : new Date(y, m - 1, d, 0, 0, 0, 0);
  return dt.toISOString();
}

/**
 * Định dạng Date thành YYYY-MM-DD theo giờ địa phương (cho input[type=date])
 */
export function toDateInputValue(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Hiển thị thông báo toast không chặn giao diện (thay cho alert())
 */
export function showToast(message, type = 'info', duration = 3500) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', 'status');

  const iconMap = {
    success: '✓',
    error: '✕',
    warning: '!',
    info: 'i',
  };

  toast.innerHTML = `
    <span class="toast-icon" aria-hidden="true">${iconMap[type] || 'i'}</span>
    <span class="toast-message">${escapeHtml(message)}</span>
  `;

  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('toast-show'));

  const dismiss = () => {
    toast.classList.remove('toast-show');
    setTimeout(() => toast.remove(), 220);
  };

  const timer = setTimeout(dismiss, duration);
  toast.addEventListener('click', () => {
    clearTimeout(timer);
    dismiss();
  });
}
