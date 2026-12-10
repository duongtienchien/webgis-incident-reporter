// Choropleth theo mật độ sự cố/km² — Hiếu
import { getMap } from './map-core.js';
import { state, onStateEvent } from './state.js';
import { buildFilterParams } from './api.js';
import { escapeHtml, showToast } from './utils.js';

const bands = [
  [0, '#ffffcc', '0'], [1, '#ffeda0', '> 0 – 1'],
  [3, '#fed976', '> 1 – 3'], [5, '#feb24c', '> 3 – 5'],
  [10, '#fc4e2a', '> 5 – 10'], [Infinity, '#bd0026', '> 10'],
];
let layer, legend, button, status, pane, controller, wardPopup;
let visible = false;
let requestId = 0;
let modalOpen = () => false;

export function isChoroplethVisible() { return visible; }
function color(value) {
  if (value == null || !Number.isFinite(Number(value))) return '#bdbdbd';
  return bands.find(([max]) => Number(value) <= max)?.[1] || '#bd0026';
}
function style(feature) {
  return { fillColor: color(feature.properties.density_per_km2),
    weight: 1, color: '#777', fillOpacity: 0.65, opacity: 1 };
}
function info(p) {
  return `<div class="ward-info"><h3>${escapeHtml(p.full_name || p.name)}</h3>
    <div>Diện tích: <b>${escapeHtml(p.area_km2 ?? 'N/A')} km²</b></div>
    <div>Số sự cố: <b>${escapeHtml(p.report_count)}</b></div>
    <div>Mật độ: <b>${escapeHtml(p.density_per_km2 ?? 'N/A')} sự cố/km²</b></div></div>`;
}
function makeLegend() {
  const control = L.control({ position: 'bottomright' });
  control.onAdd = () => {
    const div = L.DomUtil.create('div', 'choropleth-legend');
    div.innerHTML = '<h4>Mật độ sự cố/km²</h4>' + bands.concat([[null,'#bdbdbd','Không có dữ liệu']]).map(([, c, label]) =>
      `<div class="choropleth-legend-item"><span style="background:${c}"></span>${escapeHtml(label)}</div>`).join('');
    L.DomEvent.disableClickPropagation(div);
    L.DomEvent.disableScrollPropagation(div);
    return div;
  };
  return control;
}
function updateButton() {
  button.textContent = visible ? 'Tắt Choropleth' : 'Bật Choropleth';
  button.setAttribute('aria-pressed', String(visible));
  button.classList.toggle('choropleth-active', visible);
}
function syncInteraction() {
  const blocked = state.interactionMode !== 'idle';
  pane.classList.toggle('choropleth-no-pick', blocked);
  if (blocked && layer) layer.eachLayer(w => w.closeTooltip());
  if (blocked && wardPopup) wardPopup.remove();
}
export async function refreshChoropleth() {
  if (!visible) return;
  const id = ++requestId;
  controller?.abort();
  controller = new AbortController();
  status.textContent = 'Đang tải thống kê…';
  try {
    const query = new URLSearchParams(buildFilterParams(state.filters));
    const res = await fetch(`/api/wards/stats?${query}`, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!visible || id !== requestId) return;
    if (data.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw new Error('GeoJSON không hợp lệ');
    const map = getMap();
    const next = L.geoJSON(data, {
      pane: 'choroplethPane', style, bubblingMouseEvents: false,
      onEachFeature(feature, ward) {
        const html = info(feature.properties);
        ward.bindTooltip(html, { sticky: true });
        ward.on('mouseover', () => {
          if (state.interactionMode !== 'idle' || modalOpen()) { ward.closeTooltip(); return; }
          ward.setStyle({ weight: 3, color: '#333', fillOpacity: 0.85 });
        });
        ward.on('mouseout', () => next.resetStyle(ward));
        ward.on('click', e => {
          if (state.interactionMode !== 'idle' || modalOpen()) {
            map.fire('click', { latlng: e.latlng, originalEvent: e.originalEvent });
            return;
          }
          ward.closeTooltip();
          wardPopup = L.popup().setLatLng(e.latlng).setContent(html).openOn(map);
        });
      },
    });
    if (wardPopup) wardPopup.remove();
    if (layer) map.removeLayer(layer);
    layer = next.addTo(map);
    if (!legend) legend = makeLegend().addTo(map);
    syncInteraction();
    status.textContent = `${data.summary?.ward_count ?? data.features.length} phường/xã · ${data.summary?.total_reports ?? '—'} sự cố trong vùng`;
  } catch (err) {
    if (err.name === 'AbortError' || id !== requestId) return;
    if (wardPopup) wardPopup.remove();
    if (layer) { getMap().removeLayer(layer); layer = null; }
    if (legend) { legend.remove(); legend = null; }
    status.textContent = 'Không tải được thống kê. Thử tải lại dữ liệu.';
    showToast(`Lỗi Choropleth: ${err.message}`, 'error');
  }
}
export function initChoropleth({ isReportModalOpen } = {}) {
  modalOpen = isReportModalOpen || modalOpen;
  const map = getMap();
  pane = map.createPane('choroplethPane');
  pane.style.zIndex = '390'; // dưới overlayPane (400), trên tilePane (200)
  button = document.getElementById('btnChoropleth');
  status = document.getElementById('choropleth-status');
  onStateEvent('mode:change', syncInteraction);
  button.addEventListener('click', async () => {
    visible = !visible;
    updateButton();
    if (visible) await refreshChoropleth();
    else {
      ++requestId;
      controller?.abort();
      if (layer) { map.removeLayer(layer); layer = null; }
      if (legend) { legend.remove(); legend = null; }
      if (wardPopup) wardPopup.remove();
      status.textContent = '';
    }
  });
}
