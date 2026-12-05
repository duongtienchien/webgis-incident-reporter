// Công cụ bán kính: chọn 1km / 2km / 5km, vẽ vòng tròn, gọi API kèm radius, hiển thị số điểm trong vòng
import { state, setInteractionMode } from './state.js';
import { fetchReports } from './api.js';
import {
  getMap,
  getLayers,
  renderReportsLayer,
  renderHighlightedReports,
  clearAnalysisVisuals,
  focusReportById,
} from './map-core.js';
import { escapeHtml, formatDistance, getCategoryMeta, showToast } from './utils.js';

let el = {};
let clearOtherToolsFn = null;

function buildCategoryBreakdownHtml(features) {
  if (!features.length) return '';
  const counts = {};
  features.forEach((f) => {
    const c = f.properties?.category || 'khac';
    counts[c] = (counts[c] || 0) + 1;
  });

  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([cat, count]) => {
      const meta = getCategoryMeta(cat, state.categories);
      return `
        <span class="breakdown-pill" style="background:${meta.bg};color:${meta.text}">
          <span class="cat-dot" style="background:${meta.color}"></span>
          ${escapeHtml(meta.label)}: ${count}
        </span>
      `;
    })
    .join('');
}

function renderRadiusResults(geojson) {
  if (!el.resultBox) return;

  if (!state.radiusState.center || !geojson) {
    el.resultBox.innerHTML = `
      <div class="empty-state">
        Chọn bán kính (1 km / 2 km / 5 km), sau đó bấm <strong>"Chọn tâm trên bản đồ"</strong> hoặc <strong>"Vị trí hiện tại"</strong> để quét sự cố trong vòng tròn.
      </div>
    `;
    el.clearBtn?.setAttribute('disabled', 'disabled');
    return;
  }

  el.clearBtn?.removeAttribute('disabled');
  const features = geojson.features || [];
  const count = geojson.summary?.count ?? features.length;
  const radiusKm = (state.radiusState.radius / 1000).toFixed(state.radiusState.radius % 1000 === 0 ? 0 : 1);
  const { lat, lng } = state.radiusState.center;

  const listHtml = features.length
    ? features
        .map((f) => {
          const p = f.properties || {};
          const meta = getCategoryMeta(p.category, state.categories);
          return `
            <div class="result-item" data-report-id="${escapeHtml(p.id)}">
              <div class="result-item-top">
                <span class="result-title">${escapeHtml(p.title)}</span>
                <span class="result-distance">${escapeHtml(formatDistance(p.distance_m))}</span>
              </div>
              <div class="result-sub">
                <span class="cat-dot" style="background:${meta.color}"></span>
                <span>${escapeHtml(meta.label)}</span>
                ${p.ward ? `<span>· ${escapeHtml(p.ward)}</span>` : ''}
              </div>
            </div>
          `;
        })
        .join('')
    : '<div class="empty-state">Không có sự cố nào nằm trong vòng tròn này.</div>';

  el.resultBox.innerHTML = `
    <div class="stats-grid">
      <div class="stat-box">
        <div class="stat-value">${count}</div>
        <div class="stat-label">Sự cố trong vòng</div>
      </div>
      <div class="stat-box">
        <div class="stat-value">${escapeHtml(radiusKm)} km</div>
        <div class="stat-label">Bán kính quét</div>
      </div>
    </div>
    <p class="helper-text" style="margin-bottom:8px;">
      Tâm vòng: <code>${lat.toFixed(5)}, ${lng.toFixed(5)}</code> (kéo ghim tâm để dời vùng quét)
    </p>
    ${features.length ? `<div class="breakdown-bar">${buildCategoryBreakdownHtml(features)}</div>` : ''}
    <div class="result-list">${listHtml}</div>
  `;

  el.resultBox.querySelectorAll('.result-item').forEach((item) => {
    item.addEventListener('click', () => {
      focusReportById(item.dataset.reportId, { zoom: 15 });
    });
  });
}

function updateRadiusBadge() {
  const tabBtn = document.querySelector('.tab-btn[data-tab="radius"]');
  tabBtn?.classList.toggle('has-badge', state.activeAnalysis === 'radius');
}

export async function runRadiusQuery(lat, lng, { fit = true } = {}) {
  const map = getMap();
  const { analysisLayer } = getLayers();
  if (!map || !analysisLayer) return;

  if (typeof clearOtherToolsFn === 'function') {
    clearOtherToolsFn('radius');
  }

  state.activeAnalysis = 'radius';
  state.radiusState.center = { lat: Number(lat), lng: Number(lng) };
  updateRadiusBadge();

  // Vẽ vòng tròn bán kính + marker tâm có thể kéo để chỉnh nhanh
  clearAnalysisVisuals({ keepDrawn: false });

  const circle = L.circle([lat, lng], {
    radius: state.radiusState.radius,
    color: '#2563eb',
    weight: 2.5,
    dashArray: '6 4',
    fillColor: '#3b82f6',
    fillOpacity: 0.14,
  }).addTo(analysisLayer);

  const centerMarker = L.marker([lat, lng], {
    draggable: true,
    icon: L.divIcon({
      className: 'user-location-wrapper',
      html: '<div class="user-location-pin"><div class="user-location-pulse"></div><div class="user-location-core"></div></div>',
      iconSize: [22, 22],
      iconAnchor: [11, 11],
    }),
    zIndexOffset: 700,
  }).addTo(analysisLayer);

  centerMarker.bindTooltip(
    `Tâm bán kính ${state.radiusState.radius / 1000} km (kéo để đổi vị trí)`,
    { direction: 'top', offset: [0, -10] }
  );

  centerMarker.on('dragend', () => {
    const pos = centerMarker.getLatLng();
    runRadiusQuery(pos.lat, pos.lng, { fit: false });
  });

  if (fit) {
    map.fitBounds(circle.getBounds(), { padding: [36, 36], maxZoom: 15 });
  }

  try {
    const geojson = await fetchReports({
      filters: state.filters,
      radiusQuery: {
        lat: state.radiusState.center.lat,
        lng: state.radiusState.center.lng,
        radius: state.radiusState.radius,
      },
    });

    state.radiusState.result = geojson;
    // Làm mờ các điểm ngoài vòng, tô sáng nổi bật các điểm nằm trong vòng
    renderReportsLayer(state.reportsGeoJson, { dimmed: true });
    renderHighlightedReports(geojson, { accentColor: '#2563eb' });
    renderRadiusResults(geojson);
  } catch (err) {
    showToast(err.message || 'Lỗi truy vấn bán kính', 'error');
  }
}

export async function refreshRadiusIfActive() {
  if (state.activeAnalysis === 'radius' && state.radiusState.center) {
    await runRadiusQuery(state.radiusState.center.lat, state.radiusState.center.lng, { fit: false });
  }
}

export function clearRadiusTool({ restoreReports = true } = {}) {
  const wasActive = state.activeAnalysis === 'radius';
  state.radiusState.center = null;
  state.radiusState.result = null;
  if (wasActive) {
    state.activeAnalysis = null;
    clearAnalysisVisuals();
    if (restoreReports) {
      renderReportsLayer(state.reportsGeoJson, { dimmed: false });
    }
  }
  if (state.interactionMode === 'radius-pick') {
    setInteractionMode('idle');
  }
  updateRadiusBadge();
  renderRadiusResults(null);
}

export function initRadiusTool({ clearOtherTools }) {
  clearOtherToolsFn = clearOtherTools;
  el = {
    radiusBtns: document.querySelectorAll('.radius-option-btn'),
    pickBtn: document.getElementById('btn-radius-pick'),
    gpsBtn: document.getElementById('btn-radius-gps'),
    clearBtn: document.getElementById('btn-radius-clear'),
    resultBox: document.getElementById('radius-results'),
  };

  const syncRadiusButtons = () => {
    el.radiusBtns.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.radius) === state.radiusState.radius);
    });
  };

  syncRadiusButtons();
  renderRadiusResults(null);

  el.radiusBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.radiusState.radius = Number(btn.dataset.radius);
      syncRadiusButtons();

      // Nếu đã đặt tâm vòng tròn thì cập nhật vòng & gọi lại API ngay
      if (state.activeAnalysis === 'radius' && state.radiusState.center) {
        runRadiusQuery(state.radiusState.center.lat, state.radiusState.center.lng, { fit: true });
      } else if (state.interactionMode === 'radius-pick') {
        setInteractionMode(
          'radius-pick',
          `Click lên bản đồ để đặt tâm vòng bán kính ${state.radiusState.radius / 1000} km`
        );
      }
    });
  });

  el.pickBtn?.addEventListener('click', () => {
    setInteractionMode(
      'radius-pick',
      `Click lên bản đồ để đặt tâm vòng bán kính ${state.radiusState.radius / 1000} km`
    );
  });

  el.gpsBtn?.addEventListener('click', () => {
    if (!navigator.geolocation) {
      showToast('Trình duyệt không hỗ trợ Geolocation API', 'warning');
      return;
    }
    el.gpsBtn.disabled = true;
    el.gpsBtn.textContent = 'Đang định vị...';
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        el.gpsBtn.disabled = false;
        el.gpsBtn.textContent = 'Vị trí hiện tại';
        setInteractionMode('idle');
        runRadiusQuery(coords.latitude, coords.longitude, { fit: true });
      },
      () => {
        el.gpsBtn.disabled = false;
        el.gpsBtn.textContent = 'Vị trí hiện tại';
        showToast('Không lấy được GPS. Hãy bấm "Chọn tâm trên bản đồ".', 'warning');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });

  el.clearBtn?.addEventListener('click', () => {
    clearRadiusTool({ restoreReports: true });
    showToast('Đã xoá vòng tròn bán kính', 'info', 2000);
  });
}
