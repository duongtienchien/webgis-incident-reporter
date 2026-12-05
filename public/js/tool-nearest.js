// Nút "Sự cố gần tôi": lấy vị trí bằng Geolocation API, gọi API /api/reports/nearest, vẽ đường nối tới các điểm gần nhất
import { state, HANOI_CENTER, setInteractionMode } from './state.js';
import { fetchNearestReports } from './api.js';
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
const polylinesById = new Map();

function updateNearestBadge() {
  const tabBtn = document.querySelector('.tab-btn[data-tab="nearest"]');
  tabBtn?.classList.toggle('has-badge', state.activeAnalysis === 'nearest');
}

function emphasizeLine(reportId, active) {
  const line = polylinesById.get(String(reportId));
  if (!line) return;
  line.setStyle(
    active
      ? { color: '#dc2626', weight: 4.5, dashArray: null, opacity: 1 }
      : { color: '#0284c7', weight: 2.8, dashArray: '7 6', opacity: 0.85 }
  );
  if (active) line.bringToFront();
}

function renderNearestResults(geojson) {
  if (!el.resultBox) return;

  if (!state.nearestState.origin || !geojson) {
    el.resultBox.innerHTML = `
      <div class="empty-state">
        Bấm <strong>"Sự cố gần tôi (GPS)"</strong> để lấy vị trí hiện tại bằng Geolocation API và vẽ đường nối tới các sự cố gần nhất.
      </div>
    `;
    el.clearBtn?.setAttribute('disabled', 'disabled');
    return;
  }

  el.clearBtn?.removeAttribute('disabled');
  const features = geojson.features || [];
  const { lat, lng } = state.nearestState.origin;
  const sourceLabel =
    state.nearestState.originSource === 'gps'
      ? 'GPS thiết bị'
      : state.nearestState.originSource === 'demo'
        ? 'Tâm Hà Nội (Hồ Hoàn Kiếm)'
        : 'Điểm chọn trên bản đồ';

  const closestDist = features[0]?.properties?.distance_m;

  const listHtml = features.length
    ? features
        .map((f, idx) => {
          const p = f.properties || {};
          const meta = getCategoryMeta(p.category, state.categories);
          return `
            <div class="result-item" data-report-id="${escapeHtml(p.id)}">
              <div class="result-item-top">
                <span class="result-title">#${idx + 1} · ${escapeHtml(p.title)}</span>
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
    : '<div class="empty-state">Không tìm thấy sự cố nào phù hợp với bộ lọc hiện tại.</div>';

  el.resultBox.innerHTML = `
    <div class="stats-grid">
      <div class="stat-box">
        <div class="stat-value">${features.length}</div>
        <div class="stat-label">Sự cố gần nhất</div>
      </div>
      <div class="stat-box">
        <div class="stat-value">${closestDist !== undefined ? escapeHtml(formatDistance(closestDist)) : '—'}</div>
        <div class="stat-label">Gần nhất (#1)</div>
      </div>
    </div>
    <p class="helper-text" style="margin-bottom:8px;">
      Vị trí gốc (${escapeHtml(sourceLabel)}): <code>${lat.toFixed(5)}, ${lng.toFixed(5)}</code>
    </p>
    <div class="result-list">${listHtml}</div>
  `;

  el.resultBox.querySelectorAll('.result-item').forEach((item) => {
    const id = item.dataset.reportId;
    item.addEventListener('mouseenter', () => emphasizeLine(id, true));
    item.addEventListener('mouseleave', () => emphasizeLine(id, false));
    item.addEventListener('click', () => {
      emphasizeLine(id, true);
      focusReportById(id, { zoom: 15 });
    });
  });
}

export async function runNearestQuery(lat, lng, { source = 'gps', fit = true } = {}) {
  const map = getMap();
  const { analysisLayer } = getLayers();
  if (!map || !analysisLayer) return;

  if (typeof clearOtherToolsFn === 'function') {
    clearOtherToolsFn('nearest');
  }

  state.activeAnalysis = 'nearest';
  state.nearestState.origin = { lat: Number(lat), lng: Number(lng) };
  state.nearestState.originSource = source;
  updateNearestBadge();

  try {
    const geojson = await fetchNearestReports({
      lat: state.nearestState.origin.lat,
      lng: state.nearestState.origin.lng,
      k: state.nearestState.k,
      filters: state.filters,
    });

    state.nearestState.result = geojson;
    clearAnalysisVisuals({ keepDrawn: false });
    polylinesById.clear();

    const originLatLng = [state.nearestState.origin.lat, state.nearestState.origin.lng];
    const boundsPoints = [originLatLng];

    // Vẽ đường nối từ vị trí người dùng tới từng sự cố gần nhất kèm nhãn khoảng cách
    (geojson.features || []).forEach((f, idx) => {
      const coords = f.geometry?.coordinates;
      if (!coords || coords.length < 2) return;
      // GeoJSON lưu [lng, lat] -> Leaflet dùng [lat, lng]
      const targetLatLng = [coords[1], coords[0]];
      boundsPoints.push(targetLatLng);

      const line = L.polyline([originLatLng, targetLatLng], {
        color: '#0284c7',
        weight: 2.8,
        dashArray: '7 6',
        opacity: 0.85,
      }).addTo(analysisLayer);

      const distLabel = formatDistance(f.properties?.distance_m);
      if (distLabel) {
        line.bindTooltip(`#${idx + 1}: ${distLabel}`, {
          permanent: true,
          direction: 'center',
          className: 'distance-line-tooltip',
        });
      }

      const id = f.properties?.id;
      if (id !== undefined && id !== null) {
        polylinesById.set(String(id), line);
      }
    });

    // Vẽ marker vị trí hiện tại (cho phép kéo để thử nghiệm vị trí khác)
    const originMarker = L.marker(originLatLng, {
      draggable: true,
      icon: L.divIcon({
        className: 'user-location-wrapper',
        html: '<div class="user-location-pin"><div class="user-location-pulse"></div><div class="user-location-core"></div></div>',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      }),
      zIndexOffset: 900,
    }).addTo(analysisLayer);

    originMarker.bindTooltip('Vị trí của bạn (kéo để đổi điểm)', {
      direction: 'top',
      offset: [0, -10],
    });

    originMarker.on('dragend', () => {
      const pos = originMarker.getLatLng();
      runNearestQuery(pos.lat, pos.lng, { source: 'map', fit: false });
    });

    renderReportsLayer(state.reportsGeoJson, { dimmed: true });
    renderHighlightedReports(geojson, { showRank: true, accentColor: '#0284c7' });
    renderNearestResults(geojson);

    if (fit && boundsPoints.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [50, 50], maxZoom: 15 });
    } else if (fit) {
      map.setView(originLatLng, 14);
    }
  } catch (err) {
    showToast(err.message || 'Lỗi tìm sự cố gần nhất', 'error');
  }
}

export async function refreshNearestIfActive() {
  if (state.activeAnalysis === 'nearest' && state.nearestState.origin) {
    await runNearestQuery(state.nearestState.origin.lat, state.nearestState.origin.lng, {
      source: state.nearestState.originSource || 'map',
      fit: false,
    });
  }
}

export function clearNearestTool({ restoreReports = true } = {}) {
  const wasActive = state.activeAnalysis === 'nearest';
  state.nearestState.origin = null;
  state.nearestState.result = null;
  polylinesById.clear();

  if (wasActive) {
    state.activeAnalysis = null;
    clearAnalysisVisuals();
    if (restoreReports) {
      renderReportsLayer(state.reportsGeoJson, { dimmed: false });
    }
  }
  if (state.interactionMode === 'nearest-pick') {
    setInteractionMode('idle');
  }
  updateNearestBadge();
  renderNearestResults(null);
}

export function triggerGeolocationNearest() {
  if (!navigator.geolocation) {
    showToast('Trình duyệt không hỗ trợ Geolocation API. Hãy chọn vị trí trên bản đồ.', 'warning', 4500);
    return;
  }

  if (el.gpsBtn) {
    el.gpsBtn.disabled = true;
    el.gpsBtn.textContent = 'Đang lấy vị trí GPS...';
  }

  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      if (el.gpsBtn) {
        el.gpsBtn.disabled = false;
        el.gpsBtn.textContent = 'Sự cố gần tôi (GPS)';
      }
      setInteractionMode('idle');
      runNearestQuery(coords.latitude, coords.longitude, { source: 'gps', fit: true });
      showToast('Đã xác định vị trí của bạn và tìm các sự cố gần nhất!', 'success');
    },
    (err) => {
      if (el.gpsBtn) {
        el.gpsBtn.disabled = false;
        el.gpsBtn.textContent = 'Sự cố gần tôi (GPS)';
      }
      const msg =
        err.code === 1
          ? 'Bạn đã từ chối quyền định vị. Có thể dùng "Chọn vị trí trên bản đồ" hoặc "Demo từ Hồ Gươm".'
          : 'Không thể lấy vị trí GPS lúc này. Hãy thử "Chọn vị trí trên bản đồ" hoặc "Demo từ Hồ Gươm".';
      showToast(msg, 'warning', 5000);
    },
    { enableHighAccuracy: true, timeout: 8000 }
  );
}

export function initNearestTool({ clearOtherTools }) {
  clearOtherToolsFn = clearOtherTools;
  el = {
    kBtns: document.querySelectorAll('.nearest-k-btn'),
    gpsBtn: document.getElementById('btn-nearest-gps'),
    pickBtn: document.getElementById('btn-nearest-pick'),
    demoBtn: document.getElementById('btn-nearest-demo'),
    clearBtn: document.getElementById('btn-nearest-clear'),
    resultBox: document.getElementById('nearest-results'),
  };

  const syncKBtns = () => {
    el.kBtns.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.k) === state.nearestState.k);
    });
  };

  syncKBtns();
  renderNearestResults(null);

  el.kBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.nearestState.k = Number(btn.dataset.k);
      syncKBtns();
      if (state.activeAnalysis === 'nearest' && state.nearestState.origin) {
        runNearestQuery(state.nearestState.origin.lat, state.nearestState.origin.lng, {
          source: state.nearestState.originSource || 'map',
          fit: true,
        });
      }
    });
  });

  el.gpsBtn?.addEventListener('click', triggerGeolocationNearest);

  el.pickBtn?.addEventListener('click', () => {
    setInteractionMode('nearest-pick', 'Click lên bản đồ để chọn vị trí và tìm các sự cố gần nhất');
  });

  el.demoBtn?.addEventListener('click', () => {
    setInteractionMode('idle');
    runNearestQuery(HANOI_CENTER.lat, HANOI_CENTER.lng, { source: 'demo', fit: true });
    showToast('Đang tìm sự cố gần Hồ Hoàn Kiếm (vị trí demo)', 'info', 2600);
  });

  el.clearBtn?.addEventListener('click', () => {
    clearNearestTool({ restoreReports: true });
    showToast('Đã xoá kết quả tìm gần nhất', 'info', 2000);
  });
}
