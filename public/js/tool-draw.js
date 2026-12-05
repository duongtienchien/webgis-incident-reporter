// Vẽ vùng tự do (plugin Leaflet.draw): vẽ đa giác / hình chữ nhật, gửi lên POST /api/reports/within và tô sáng các điểm bên trong
import { state, setInteractionMode } from './state.js';
import { fetchReportsWithin } from './api.js';
import {
  getMap,
  getLayers,
  renderReportsLayer,
  renderHighlightedReports,
  clearAnalysisVisuals,
  focusReportById,
} from './map-core.js';
import { escapeHtml, formatDateTime, getCategoryMeta, showToast } from './utils.js';

let el = {};
let clearOtherToolsFn = null;
let drawControl = null;
let activeDrawer = null;

const POLYGON_SHAPE_OPTIONS = {
  color: '#d97706',
  weight: 2.8,
  fillColor: '#f59e0b',
  fillOpacity: 0.18,
};

function updateDrawBadge() {
  const tabBtn = document.querySelector('.tab-btn[data-tab="draw"]');
  tabBtn?.classList.toggle('has-badge', state.activeAnalysis === 'draw');
}

function renderDrawResults(geojson) {
  if (!el.resultBox) return;

  if (!state.drawState.feature || !geojson) {
    el.resultBox.innerHTML = `
      <div class="empty-state">
        Bấm <strong>"Vẽ đa giác"</strong> hoặc dùng thanh công cụ vẽ bên trái bản đồ để khoanh một khu vực. Hệ thống sẽ gửi đa giác GeoJSON lên PostGIS và tô sáng các sự cố bên trong.
      </div>
    `;
    el.clearBtn?.setAttribute('disabled', 'disabled');
    return;
  }

  el.clearBtn?.removeAttribute('disabled');
  const features = geojson.features || [];
  const count = geojson.summary?.count ?? features.length;
  const areaKm2 = geojson.summary?.area_km2 ?? 0;
  const density = areaKm2 > 0 ? (count / areaKm2).toFixed(2) : '0';

  const listHtml = features.length
    ? features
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
        .join('')
    : '<div class="empty-state">Không có sự cố nào nằm trong vùng bạn vừa vẽ.</div>';

  el.resultBox.innerHTML = `
    <div class="stats-grid cols-3">
      <div class="stat-box">
        <div class="stat-value">${count}</div>
        <div class="stat-label">Sự cố</div>
      </div>
      <div class="stat-box">
        <div class="stat-value">${Number(areaKm2).toFixed(2)}</div>
        <div class="stat-label">Diện tích (km²)</div>
      </div>
      <div class="stat-box">
        <div class="stat-value">${escapeHtml(density)}</div>
        <div class="stat-label">Mật độ (/km²)</div>
      </div>
    </div>
    <p class="helper-text" style="margin-bottom:8px;">
      Các điểm bên trong đa giác đã được tô sáng. Bạn có thể bấm nút sửa trên thanh Leaflet.draw để chỉnh lại đỉnh vùng.
    </p>
    <div class="result-list">${listHtml}</div>
  `;

  el.resultBox.querySelectorAll('.result-item').forEach((item) => {
    item.addEventListener('click', () => {
      focusReportById(item.dataset.reportId, { zoom: 15 });
    });
  });
}

async function runWithinQuery(geojsonFeature) {
  state.activeAnalysis = 'draw';
  state.drawState.feature = geojsonFeature;
  updateDrawBadge();

  try {
    const result = await fetchReportsWithin({
      geojsonFeature,
      filters: state.filters,
    });
    state.drawState.result = result;

    renderReportsLayer(state.reportsGeoJson, { dimmed: true });
    renderHighlightedReports(result, { accentColor: '#f59e0b' });
    renderDrawResults(result);
    showToast(`Tìm thấy ${result.summary?.count ?? result.features.length} sự cố trong vùng đã vẽ`, 'success');
  } catch (err) {
    // Ví dụ đa giác tự cắt (400 từ ST_IsValid ở backend)
    clearDrawTool({ restoreReports: true });
    showToast(err.message || 'Đa giác không hợp lệ, vui lòng vẽ lại', 'error', 4500);
  }
}

export async function refreshDrawIfActive() {
  if (state.activeAnalysis === 'draw' && state.drawState.feature) {
    await runWithinQuery(state.drawState.feature);
  }
}

export function stopActiveDrawer() {
  if (activeDrawer) {
    try {
      activeDrawer.disable();
    } catch {
      // bỏ qua nếu drawer đã tắt
    }
    activeDrawer = null;
  }
}

export function clearDrawTool({ restoreReports = true } = {}) {
  stopActiveDrawer();
  const { drawnItemsLayer } = getLayers();
  const wasActive = state.activeAnalysis === 'draw';

  state.drawState.feature = null;
  state.drawState.result = null;
  drawnItemsLayer?.clearLayers();

  if (wasActive) {
    state.activeAnalysis = null;
    clearAnalysisVisuals();
    if (restoreReports) {
      renderReportsLayer(state.reportsGeoJson, { dimmed: false });
    }
  }
  if (state.interactionMode === 'drawing') {
    setInteractionMode('idle');
  }
  updateDrawBadge();
  renderDrawResults(null);
}

function startDrawing(shapeType) {
  const map = getMap();
  if (!map || !window.L?.Draw) {
    showToast('Plugin Leaflet.draw chưa tải xong', 'error');
    return;
  }

  stopActiveDrawer();

  if (shapeType === 'rectangle') {
    activeDrawer = new L.Draw.Rectangle(map, {
      shapeOptions: POLYGON_SHAPE_OPTIONS,
      showArea: false,
    });
  } else {
    activeDrawer = new L.Draw.Polygon(map, {
      allowIntersection: false,
      drawError: {
        color: '#dc2626',
        message: '<strong>Lỗi:</strong> Các cạnh đa giác không được cắt nhau!',
      },
      shapeOptions: POLYGON_SHAPE_OPTIONS,
      showArea: false,
    });
  }

  activeDrawer.enable();
}

export function initDrawTool({ clearOtherTools, onOpenDrawTab }) {
  clearOtherToolsFn = clearOtherTools;
  const map = getMap();
  const { drawnItemsLayer } = getLayers();

  el = {
    polygonBtn: document.getElementById('btn-draw-polygon'),
    rectBtn: document.getElementById('btn-draw-rectangle'),
    clearBtn: document.getElementById('btn-draw-clear'),
    resultBox: document.getElementById('draw-results'),
  };

  renderDrawResults(null);

  if (!map || !drawnItemsLayer || !window.L?.Control?.Draw) {
    console.warn('Leaflet.draw chưa sẵn sàng.');
    return;
  }

  // Việt hoá tooltip mặc định của Leaflet.draw
  L.drawLocal.draw.toolbar.buttons.polygon = 'Vẽ đa giác lọc sự cố';
  L.drawLocal.draw.toolbar.buttons.rectangle = 'Vẽ hình chữ nhật lọc sự cố';
  L.drawLocal.draw.handlers.polygon.tooltip.start = 'Click để bắt đầu vẽ đa giác.';
  L.drawLocal.draw.handlers.polygon.tooltip.cont = 'Click để thêm đỉnh tiếp theo.';
  L.drawLocal.draw.handlers.polygon.tooltip.end = 'Click lại điểm đầu (hoặc double-click) để hoàn thành.';
  L.drawLocal.draw.handlers.rectangle.tooltip.start = 'Nhấn giữ và kéo để vẽ hình chữ nhật.';
  L.drawLocal.edit.toolbar.buttons.edit = 'Chỉnh sửa vùng đã vẽ';
  L.drawLocal.edit.toolbar.buttons.remove = 'Xoá vùng đã vẽ';

  drawControl = new L.Control.Draw({
    position: 'topleft',
    draw: {
      polygon: {
        allowIntersection: false,
        showArea: false,
        drawError: {
          color: '#dc2626',
          message: '<strong>Lỗi:</strong> Các cạnh đa giác không được tự cắt nhau!',
        },
        shapeOptions: POLYGON_SHAPE_OPTIONS,
      },
      rectangle: {
        showArea: false,
        shapeOptions: POLYGON_SHAPE_OPTIONS,
      },
      polyline: false,
      circle: false,
      circlemarker: false,
      marker: false,
    },
    edit: {
      featureGroup: drawnItemsLayer,
      edit: true,
      remove: true,
    },
  });
  map.addControl(drawControl);

  // Khi bắt đầu vẽ / sửa / xoá -> khóa click bản đồ mở form báo cáo
  map.on(L.Draw.Event.DRAWSTART, (e) => {
    const label =
      e.layerType === 'rectangle'
        ? 'Nhấn giữ và kéo trên bản đồ để vẽ hình chữ nhật lọc sự cố'
        : 'Click để vẽ các đỉnh đa giác, click lại điểm đầu để hoàn thành';
    setInteractionMode('drawing', label);
  });

  map.on(L.Draw.Event.DRAWSTOP, () => {
    activeDrawer = null;
    if (state.interactionMode === 'drawing') {
      setInteractionMode('idle');
    }
  });

  map.on(L.Draw.Event.EDITSTART, () => {
    setInteractionMode('drawing', 'Kéo các đỉnh để chỉnh sửa vùng, sau đó bấm Save');
  });

  map.on(L.Draw.Event.EDITSTOP, () => {
    if (state.interactionMode === 'drawing') {
      setInteractionMode('idle');
    }
  });

  map.on(L.Draw.Event.DELETESTART, () => {
    setInteractionMode('drawing', 'Click vào vùng vẽ để xoá, sau đó bấm Save');
  });

  map.on(L.Draw.Event.DELETESTOP, () => {
    if (state.interactionMode === 'drawing') {
      setInteractionMode('idle');
    }
  });

  // Sự kiện vẽ xong một đa giác / hình chữ nhật
  map.on(L.Draw.Event.CREATED, async (e) => {
    if (typeof clearOtherToolsFn === 'function') {
      clearOtherToolsFn('draw');
    }
    if (typeof onOpenDrawTab === 'function') {
      onOpenDrawTab();
    }

    // Mỗi lần chỉ giữ 1 vùng phân tích để kết quả rõ ràng
    drawnItemsLayer.clearLayers();
    clearAnalysisVisuals({ keepDrawn: true });
    drawnItemsLayer.addLayer(e.layer);

    const geojsonFeature = e.layer.toGeoJSON();
    await runWithinQuery(geojsonFeature);
  });

  // Khi người dùng chỉnh sửa đỉnh đa giác xong -> tự động truy vấn lại POST /api/reports/within
  map.on(L.Draw.Event.EDITED, async (e) => {
    let editedLayer = null;
    e.layers.eachLayer((layer) => {
      editedLayer = layer;
    });
    if (editedLayer) {
      await runWithinQuery(editedLayer.toGeoJSON());
    }
  });

  // Khi người dùng xoá vùng bằng nút Delete trên thanh Leaflet.draw
  map.on(L.Draw.Event.DELETED, () => {
    if (drawnItemsLayer.getLayers().length === 0) {
      clearDrawTool({ restoreReports: true });
      showToast('Đã xoá vùng vẽ', 'info', 2000);
    }
  });

  el.polygonBtn?.addEventListener('click', () => startDrawing('polygon'));
  el.rectBtn?.addEventListener('click', () => startDrawing('rectangle'));
  el.clearBtn?.addEventListener('click', () => {
    clearDrawTool({ restoreReports: true });
    showToast('Đã xoá vùng vẽ', 'info', 2000);
  });
}
