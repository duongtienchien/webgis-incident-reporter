// Bộ lọc theo loại sự cố và theo khoảng thời gian (truy vấn phía server) + danh sách sự cố
import { state, hasActiveFilters, emitStateEvent } from './state.js';
import { focusReportById } from './map-core.js';
import {
  escapeHtml,
  formatDateTime,
  getCategoryMeta,
  showToast,
  toDateInputValue,
} from './utils.js';

let el = {};
let activePreset = 'all';

export function renderCategoryChips(onFilterChange) {
  if (!el.categoryGrid) return;
  el.categoryGrid.innerHTML = '';

  state.categories.forEach((cat) => {
    const meta = getCategoryMeta(cat.value, state.categories);
    const isSelected = state.filters.categories.includes(cat.value);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cat-chip${isSelected ? ' selected' : ''}`;
    btn.dataset.category = cat.value;
    btn.setAttribute('aria-pressed', String(isSelected));
    btn.innerHTML = `
      <span class="cat-dot" style="background:${meta.color}"></span>
      <span>${escapeHtml(cat.label)}</span>
    `;

    btn.addEventListener('click', () => {
      const idx = state.filters.categories.indexOf(cat.value);
      if (idx >= 0) {
        state.filters.categories.splice(idx, 1);
      } else {
        state.filters.categories.push(cat.value);
      }
      syncFilterVisuals();
      onFilterChange();
    });

    el.categoryGrid.appendChild(btn);
  });
}

function syncFilterVisuals() {
  // Cập nhật trạng thái chọn trên các chip loại sự cố
  el.categoryGrid?.querySelectorAll('.cat-chip').forEach((chip) => {
    const selected = state.filters.categories.includes(chip.dataset.category);
    chip.classList.toggle('selected', selected);
    chip.setAttribute('aria-pressed', String(selected));
  });

  // Cập nhật nút preset thời gian
  el.presetBtns?.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === activePreset);
  });

  // Cập nhật badge nhỏ trên tab "Bộ lọc"
  const filterTabBtn = document.querySelector('.tab-btn[data-tab="filter"]');
  if (filterTabBtn) {
    filterTabBtn.classList.toggle('has-badge', hasActiveFilters());
  }

  // Cập nhật dòng tóm tắt bộ lọc
  if (el.summaryText) {
    const parts = [];
    if (state.filters.categories.length > 0) {
      parts.push(`${state.filters.categories.length} loại`);
    }
    if (state.filters.from || state.filters.to) {
      parts.push('khoảng thời gian');
    }
    el.summaryText.textContent = parts.length
      ? `Đang lọc theo: ${parts.join(' · ')}`
      : 'Đang hiển thị tất cả sự cố';
  }
}

/**
 * Hiển thị danh sách các sự cố hiện có sau khi lọc
 */
export function renderFilteredReportList(geojson) {
  const features = geojson?.features || [];
  const totalBadge = document.getElementById('header-count-pill');
  if (totalBadge) {
    totalBadge.textContent = `${features.length} sự cố`;
  }

  if (el.listTitle) {
    el.listTitle.textContent = `Danh sách sự cố (${features.length})`;
  }

  if (!el.listContainer) return;

  if (!features.length) {
    el.listContainer.innerHTML =
      '<div class="empty-state">Không có sự cố nào phù hợp với bộ lọc hiện tại.</div>';
    return;
  }

  // Hiển thị tối đa 60 mục mới nhất trong danh sách cuộn để DOM luôn mượt
  const shown = features.slice(0, 60);
  el.listContainer.innerHTML = shown
    .map((f) => {
      const p = f.properties || {};
      const meta = getCategoryMeta(p.category, state.categories);
      return `
        <div class="result-item" data-report-id="${escapeHtml(p.id)}">
          <div class="result-item-top">
            <span class="result-title">${escapeHtml(p.title)}</span>
          </div>
          <div class="result-sub">
            <span class="cat-dot" style="background:${meta.color}"></span>
            <span>${escapeHtml(meta.label)}</span>
            ${p.ward ? `<span>· ${escapeHtml(p.ward)}</span>` : ''}
            <span>· ${escapeHtml(formatDateTime(p.created_at))}</span>
          </div>
        </div>
      `;
    })
    .join('');

  if (features.length > shown.length) {
    const note = document.createElement('div');
    note.className = 'helper-text';
    note.style.textAlign = 'center';
    note.style.padding = '6px 0';
    note.textContent = `Đang hiển thị ${shown.length}/${features.length} sự cố mới nhất trong danh sách (tất cả đều hiện trên bản đồ).`;
    el.listContainer.appendChild(note);
  }

  el.listContainer.querySelectorAll('.result-item').forEach((item) => {
    item.addEventListener('click', () => {
      focusReportById(item.dataset.reportId, { zoom: 15 });
    });
  });
}

export function initFiltersUI({ onFilterChange }) {
  el = {
    categoryGrid: document.getElementById('filter-category-grid'),
    selectAllCatsBtn: document.getElementById('btn-clear-cat-selection'),
    fromInput: document.getElementById('filter-from-date'),
    toInput: document.getElementById('filter-to-date'),
    presetBtns: document.querySelectorAll('.preset-btn'),
    resetBtn: document.getElementById('btn-reset-filters'),
    summaryText: document.getElementById('filter-active-summary'),
    listTitle: document.getElementById('filtered-list-title'),
    listContainer: document.getElementById('filtered-report-list'),
  };

  renderCategoryChips(onFilterChange);
  syncFilterVisuals();

  el.selectAllCatsBtn?.addEventListener('click', () => {
    state.filters.categories = [];
    syncFilterVisuals();
    onFilterChange();
  });

  const handleDateChange = () => {
    const fromVal = el.fromInput.value;
    const toVal = el.toInput.value;

    if (fromVal && toVal && fromVal > toVal) {
      showToast('Ngày bắt đầu không thể lớn hơn ngày kết thúc', 'warning');
      return;
    }

    activePreset = !fromVal && !toVal ? 'all' : 'custom';
    state.filters.from = fromVal;
    state.filters.to = toVal;
    syncFilterVisuals();
    onFilterChange();
  };

  el.fromInput?.addEventListener('change', handleDateChange);
  el.toInput?.addEventListener('change', handleDateChange);

  el.presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.preset;
      activePreset = preset;

      if (preset === 'all') {
        state.filters.from = '';
        state.filters.to = '';
      } else {
        const days = Number(preset);
        const now = new Date();
        const fromDate = new Date(now);
        fromDate.setDate(now.getDate() - days);
        state.filters.from = toDateInputValue(fromDate);
        state.filters.to = toDateInputValue(now);
      }

      if (el.fromInput) el.fromInput.value = state.filters.from;
      if (el.toInput) el.toInput.value = state.filters.to;
      syncFilterVisuals();
      onFilterChange();
    });
  });

  el.resetBtn?.addEventListener('click', () => {
    state.filters.categories = [];
    state.filters.from = '';
    state.filters.to = '';
    activePreset = 'all';
    if (el.fromInput) el.fromInput.value = '';
    if (el.toInput) el.toInput.value = '';
    syncFilterVisuals();
    emitStateEvent('filters:reset');
    onFilterChange();
    showToast('Đã đặt lại toàn bộ bộ lọc', 'info', 2200);
  });
}
