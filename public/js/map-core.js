// Khởi tạo bản đồ Leaflet, quản lý lớp điểm sự cố, lớp highlight phân tích & popup
import { state, HANOI_CENTER } from './state.js';
import { escapeHtml, formatDateTime, formatDistance, getCategoryMeta } from './utils.js';

let mapInstance = null;
let reportsLayer = null;
let analysisLayer = null;
let highlightLayer = null;
let drawnItemsLayer = null;

// Lưu map id -> Leaflet layer để mở nhanh popup khi click danh sách ở sidebar
const reportMarkersById = new Map();
const highlightMarkersById = new Map();

export function initMap() {
  mapInstance = L.map('map', {
    zoomControl: false,
  }).setView([HANOI_CENTER.lat, HANOI_CENTER.lng], 13);

  // Nút zoom ở góc trên bên phải cho thoáng khu vực Leaflet.draw (góc trên trái)
  L.control.zoom({ position: 'topright' }).addTo(mapInstance);
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(mapInstance);

  // Lớp bản đồ nền mặc định (Hiếu có thể mở rộng thêm bộ chuyển lớp OSM / Esri / Vệ tinh tại đây)
  const baseLayer = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    {
      maxZoom: 19,
      attribution: 'Tiles &copy; Esri',
    }
  ).addTo(mapInstance);

  // Thứ tự lớp từ dưới lên trên:
  // 1. Vùng phân tích (vòng tròn bán kính, đa giác vẽ, đường nối nearest)
  // 2. Lớp tất cả sự cố theo bộ lọc hiện tại
  // 3. Lớp điểm được tô sáng trong kết quả phân tích (radius / nearest / within)
  drawnItemsLayer = new L.FeatureGroup().addTo(mapInstance);
  analysisLayer = L.layerGroup().addTo(mapInstance);
  reportsLayer = L.layerGroup().addTo(mapInstance);
  highlightLayer = L.layerGroup().addTo(mapInstance);

  // Hiển thị tọa độ con trỏ chuột theo chuẩn GIS
  const coordsEl = document.getElementById('map-coords');
  mapInstance.on('mousemove', (e) => {
    if (coordsEl) {
      coordsEl.textContent = `Lat: ${e.latlng.lat.toFixed(5)} · Lng: ${e.latlng.lng.toFixed(5)}`;
    }
  });

  return {
    map: mapInstance,
    baseLayer,
    reportsLayer,
    analysisLayer,
    highlightLayer,
    drawnItemsLayer,
  };
}

export function getMap() {
  return mapInstance;
}

export function getLayers() {
  return {
    reportsLayer,
    analysisLayer,
    highlightLayer,
    drawnItemsLayer,
  };
}

/**
 * Tạo nội dung HTML an toàn (đã thoát XSS) cho Popup một sự cố
 */
export function buildReportPopupHtml(feature, extra = {}) {
  const p = feature.properties || {};
  const [lng, lat] = feature.geometry?.coordinates || [];
  const meta = getCategoryMeta(p.category, state.categories);
  const rankBadge = extra.rank
    ? `<span class="popup-rank">#${escapeHtml(extra.rank)}</span>`
    : '';
  const distHtml =
    p.distance_m !== undefined && p.distance_m !== null
      ? `<div class="popup-meta-row"><strong>Khoảng cách:</strong> <span>${escapeHtml(formatDistance(p.distance_m))}</span></div>`
      : '';
  const wardHtml = p.ward
    ? `<div class="popup-meta-row"><strong>Khu vực:</strong> <span>${escapeHtml(p.ward)}</span></div>`
    : '';
  const coordsHtml =
    lat !== undefined && lng !== undefined
      ? `<div class="popup-meta-row popup-coords"><strong>Toạ độ:</strong> <span>${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}</span></div>`
      : '';

  return `
    <div class="incident-popup">
      <div class="popup-header">
        ${rankBadge}
        <span class="category-badge" style="background:${meta.bg};color:${meta.text};border-color:${meta.color}33">
          <span class="cat-dot" style="background:${meta.color}"></span>
          ${escapeHtml(meta.label)}
        </span>
      </div>
      <h4 class="popup-title">${escapeHtml(p.title || 'Không có tiêu đề')}</h4>
      <p class="popup-desc">${escapeHtml(p.description || 'Không có mô tả chi tiết.')}</p>
      <div class="popup-meta">
        ${distHtml}
        ${wardHtml}
        <div class="popup-meta-row"><strong>Thời gian:</strong> <span>${escapeHtml(formatDateTime(p.created_at))}</span></div>
        ${coordsHtml}
      </div>
    </div>
  `;
}

/**
 * Vẽ lại toàn bộ các điểm sự cố (GeoJSON FeatureCollection).
 * Khi dimmed = true (đang có kết quả phân tích tô sáng), làm mờ nhẹ các điểm nền để nổi bật điểm kết quả.
 */
export function renderReportsLayer(geojson, { dimmed = false } = {}) {
  if (!reportsLayer) return;
  reportsLayer.clearLayers();
  reportMarkersById.clear();

  const features = geojson?.features || [];
  if (!features.length) return;

  L.geoJSON(geojson, {
    pointToLayer: (feature, latlng) => {
      const meta = getCategoryMeta(feature.properties?.category, state.categories);
      return L.circleMarker(latlng, {
        radius: dimmed ? 5.5 : 7.5,
        fillColor: meta.color,
        color: '#ffffff',
        weight: dimmed ? 1.2 : 2,
        opacity: dimmed ? 0.45 : 1,
        fillOpacity: dimmed ? 0.3 : 0.9,
      });
    },
    onEachFeature: (feature, layer) => {
      layer.bindPopup(buildReportPopupHtml(feature), { maxWidth: 300 });
      const id = feature.properties?.id;
      if (id !== undefined && id !== null) {
        reportMarkersById.set(String(id), layer);
      }
    },
  }).addTo(reportsLayer);
}

/**
 * Tô sáng tập điểm kết quả phân tích (trong vòng bán kính, gần tôi, hoặc trong vùng đa giác vẽ)
 */
export function renderHighlightedReports(geojson, { showRank = false, accentColor = '#f59e0b' } = {}) {
  if (!highlightLayer) return;
  highlightLayer.clearLayers();
  highlightMarkersById.clear();

  const features = geojson?.features || [];
  features.forEach((feature, idx) => {
    const coords = feature.geometry?.coordinates;
    if (!coords || coords.length < 2) return;
    const [lng, lat] = coords;
    const latlng = [lat, lng];
    const meta = getCategoryMeta(feature.properties?.category, state.categories);

    // Vòng phát sáng phía ngoài
    L.circleMarker(latlng, {
      radius: 14,
      fillColor: accentColor,
      color: accentColor,
      weight: 2,
      opacity: 0.75,
      fillOpacity: 0.22,
      interactive: false,
    }).addTo(highlightLayer);

    let marker;
    if (showRank) {
      const rank = idx + 1;
      marker = L.marker(latlng, {
        icon: L.divIcon({
          className: 'rank-marker-wrapper',
          html: `<div class="rank-marker" style="background:${meta.color};border-color:#ffffff;">${rank}</div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        }),
        zIndexOffset: 500 - idx,
      });
      marker.bindPopup(buildReportPopupHtml(feature, { rank }), { maxWidth: 300 });
    } else {
      marker = L.circleMarker(latlng, {
        radius: 9,
        fillColor: meta.color,
        color: '#fef08a',
        weight: 3,
        opacity: 1,
        fillOpacity: 1,
      });
      marker.bindPopup(buildReportPopupHtml(feature), { maxWidth: 300 });
    }

    marker.addTo(highlightLayer);
    const id = feature.properties?.id;
    if (id !== undefined && id !== null) {
      highlightMarkersById.set(String(id), marker);
    }
  });
}

export function clearAnalysisVisuals({ keepDrawn = false } = {}) {
  if (analysisLayer) analysisLayer.clearLayers();
  if (highlightLayer) highlightLayer.clearLayers();
  highlightMarkersById.clear();
  if (!keepDrawn && drawnItemsLayer) drawnItemsLayer.clearLayers();
}

/**
 * Di chuyển bản đồ tới một sự cố theo id và mở popup của nó
 */
export function focusReportById(id, { zoom = 15 } = {}) {
  const key = String(id);
  const marker = highlightMarkersById.get(key) || reportMarkersById.get(key);
  if (!marker || !mapInstance) return;
  const latlng = marker.getLatLng();
  mapInstance.setView(latlng, Math.max(mapInstance.getZoom(), zoom), { animate: true });
  marker.openPopup();
}
