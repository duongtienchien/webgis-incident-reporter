// Điểm khởi chạy & điều phối toàn bộ giao diện Tương tác và Công cụ phân tích (Sơn)
import { state, onStateEvent, setInteractionMode } from './state.js';
import { fetchCategories, fetchReports } from './api.js';
import { initMap, getLayers, renderReportsLayer } from './map-core.js';
import {
  initReportForm,
  openReportModal,
  closeReportModal,
  isReportModalOpen,
  setReportCoordinates,
  populateCategorySelect,
} from './report-form.js';
import { initFiltersUI, renderCategoryChips, renderFilteredReportList } from './filters-ui.js';
import {
  initRadiusTool,
  runRadiusQuery,
  refreshRadiusIfActive,
  clearRadiusTool,
} from './tool-radius.js';
import {
  initNearestTool,
  runNearestQuery,
  refreshNearestIfActive,
  clearNearestTool,
} from './tool-nearest.js';
import {
  initDrawTool,
  refreshDrawIfActive,
  clearDrawTool,
  stopActiveDrawer,
} from './tool-draw.js';
import { showToast } from './utils.js';
import { initChoropleth, refreshChoropleth, isChoroplethVisible } from './tool-choropleth.js';

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.dataset.panel === tabName);
  });
}

function clearOtherTools(exceptTool) {
  if (exceptTool !== 'radius') clearRadiusTool({ restoreReports: false });
  if (exceptTool !== 'nearest') clearNearestTool({ restoreReports: false });
  if (exceptTool !== 'draw') clearDrawTool({ restoreReports: false });
}

async function reloadReports({ syncActiveAnalysis = true } = {}) {
  try {
    const geojson = await fetchReports({ filters: state.filters });
    state.reportsGeoJson = geojson;

    const dimmed = Boolean(state.activeAnalysis);
    renderReportsLayer(geojson, { dimmed });
    renderFilteredReportList(geojson);
    await refreshChoropleth();

    if (syncActiveAnalysis) {
      if (state.activeAnalysis === 'radius') await refreshRadiusIfActive();
      else if (state.activeAnalysis === 'nearest') await refreshNearestIfActive();
      else if (state.activeAnalysis === 'draw') await refreshDrawIfActive();
    }
  } catch (err) {
    console.error('Lỗi tải danh sách sự cố:', err);
    showToast(err.message || 'Không thể tải dữ liệu sự cố từ máy chủ', 'error');
  }
}

function setupModeBanner() {
  const banner = document.getElementById('mode-banner');
  const bannerTextEl = document.getElementById('mode-banner-text');
  const cancelBtn = document.getElementById('mode-banner-cancel');
  const mapEl = document.getElementById('map');
  const newReportBtn = document.getElementById('btn-new-report');

  const cancelCurrentMode = () => {
    stopActiveDrawer();
    if (isReportModalOpen()) {
      closeReportModal({ resetMode: false });
    }
    setInteractionMode('idle');
  };

  cancelBtn?.addEventListener('click', cancelCurrentMode);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.interactionMode !== 'idle' || isReportModalOpen()) {
        cancelCurrentMode();
      }
    }
  });

  onStateEvent('mode:change', ({ mode, bannerText }) => {
    const isInteractivePick = mode !== 'idle';
    if (banner && bannerTextEl) {
      bannerTextEl.textContent = bannerText || '';
      banner.classList.toggle('visible', Boolean(isInteractivePick && bannerText));
    }
    mapEl?.classList.toggle(
      'cursor-crosshair',
      mode === 'report' || mode === 'radius-pick' || mode === 'nearest-pick'
    );
    newReportBtn?.classList.toggle('btn-active-mode', mode === 'report');
  });
}

function setupSidebarMobileToggle() {
  const sidebar = document.getElementById('sidebar');
  const toggleBtn = document.getElementById('mobile-sidebar-toggle');
  toggleBtn?.addEventListener('click', () => {
    sidebar?.classList.toggle('mobile-open');
  });
}

async function bootstrap() {
  const { map } = initMap();
  setupModeBanner();
  setupSidebarMobileToggle();
  initChoropleth({ isReportModalOpen });

  // Điều hướng các tab công cụ ở sidebar
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Tải danh mục loại sự cố động từ GET /api/categories (fallback sang DEFAULT_CATEGORIES nếu lỗi)
  try {
    const cats = await fetchCategories();
    if (Array.isArray(cats) && cats.length > 0) {
      state.categories = cats;
    }
  } catch (err) {
    console.warn('Dùng danh sách loại sự cố mặc định do không gọi được /api/categories:', err.message);
  }

  // Khởi tạo Form nhập sự cố & Bộ lọc
  initReportForm({
    onReportCreated: async () => {
      await reloadReports({ syncActiveAnalysis: true });
    },
  });

  const handleFilterChange = () => reloadReports({ syncActiveAnalysis: true });
  initFiltersUI({ onFilterChange: handleFilterChange });
  renderCategoryChips(handleFilterChange);
  populateCategorySelect();

  // Khởi tạo 3 công cụ phân tích không gian
  initRadiusTool({ clearOtherTools });
  initNearestTool({ clearOtherTools });
  initDrawTool({
    clearOtherTools,
    onOpenDrawTab: () => switchTab('draw'),
  });

  // Nút tải lại tất cả dữ liệu ở thanh trên cùng
  document.getElementById('btn-refresh-all')?.addEventListener('click', async () => {
    await reloadReports({ syncActiveAnalysis: true });
    showToast('Đã cập nhật dữ liệu mới nhất', 'info', 1800);
  });

  // Xử lý click trên bản đồ theo đúng chế độ tương tác (không xung đột giữa các công cụ)
  map.on('click', (e) => {
    const { lat, lng } = e.latlng;

    if (state.interactionMode === 'drawing') {
      // Đang dùng Leaflet.draw để vẽ/sửa vùng -> tuyệt đối không mở form hay công cụ khác
      return;
    }

    if (state.interactionMode === 'radius-pick') {
      setInteractionMode('idle');
      runRadiusQuery(lat, lng, { fit: true });
      return;
    }

    if (state.interactionMode === 'nearest-pick') {
      setInteractionMode('idle');
      runNearestQuery(lat, lng, { source: 'map', fit: true });
      return;
    }

    if (state.interactionMode === 'report') {
      openReportModal({ lat, lng });
      setInteractionMode('idle');
      return;
    }

    // Nếu form báo cáo đang mở -> cập nhật vị trí ghim theo điểm click mới
    if (isReportModalOpen()) {
      setReportCoordinates(lat, lng);
      return;
    }

    // Ở trạng thái mặc định (idle): click bản đồ mở Form báo cáo sự cố tại điểm đó
    // (thay thế hoàn toàn prompt() ở bản demo ban đầu)
    if (isChoroplethVisible()) return;
    openReportModal({ lat, lng });
  });

  // Expose nhẹ các đối tượng lõi trên window.WebGIS để Hiếu dễ ghép thêm lớp Choropleth / Cluster / Heatmap
  window.WebGIS = {
    map,
    state,
    layers: getLayers(),
    reloadReports,
  };

  // Tải danh sách sự cố ban đầu
  await reloadReports({ syncActiveAnalysis: false });
}

document.addEventListener('DOMContentLoaded', bootstrap);
