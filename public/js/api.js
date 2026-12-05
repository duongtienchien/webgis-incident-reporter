// Tầng giao tiếp REST API với Backend PostGIS của Chiến
import { dateInputToIsoBoundary } from './utils.js';

async function requestJson(url, options = {}) {
  const res = await fetch(url, options);
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const message = (data && data.error) || `Yêu cầu thất bại (HTTP ${res.status})`;
    const err = new Error(message);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

/**
 * Chuyển đối tượng bộ lọc trên UI sang tham số truy vấn cho API
 * { categories: ['ngap_nuoc', ...], from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' }
 */
export function buildFilterParams(filters = {}) {
  const params = {};
  if (Array.isArray(filters.categories) && filters.categories.length > 0) {
    params.category = filters.categories.join(',');
  }
  if (filters.from) {
    const iso = dateInputToIsoBoundary(filters.from, 'start');
    if (iso) params.from = iso;
  }
  if (filters.to) {
    const iso = dateInputToIsoBoundary(filters.to, 'end');
    if (iso) params.to = iso;
  }
  return params;
}

function toQueryString(obj) {
  const sp = new URLSearchParams();
  Object.entries(obj).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

/**
 * GET /api/categories
 */
export function fetchCategories() {
  return requestJson('/api/categories');
}

/**
 * GET /api/reports (?category=...&from=...&to=...&lat=...&lng=...&radius=...)
 */
export function fetchReports({ filters = {}, radiusQuery = null } = {}) {
  const query = { ...buildFilterParams(filters) };
  if (radiusQuery) {
    query.lat = radiusQuery.lat;
    query.lng = radiusQuery.lng;
    query.radius = radiusQuery.radius;
  }
  return requestJson(`/api/reports${toQueryString(query)}`);
}

/**
 * POST /api/reports
 * Body: { title, description, category, lat, lng }
 */
export function createReport({ title, description, category, lat, lng }) {
  return requestJson('/api/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, description, category, lat, lng }),
  });
}

/**
 * GET /api/reports/nearest?lat=..&lng=..&k=.. (&category&from&to)
 */
export function fetchNearestReports({ lat, lng, k = 5, filters = {} }) {
  const query = {
    lat,
    lng,
    k,
    ...buildFilterParams(filters),
  };
  return requestJson(`/api/reports/nearest${toQueryString(query)}`);
}

/**
 * POST /api/reports/within
 * Body: GeoJSON Feature/Polygon từ Leaflet.draw (layer.toGeoJSON()) kèm bộ lọc đang bật
 */
export function fetchReportsWithin({ geojsonFeature, filters = {} }) {
  const payload = {
    ...geojsonFeature,
    ...buildFilterParams(filters),
  };
  return requestJson('/api/reports/within', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

/**
 * GET /api/wards/at?lat=..&lng=..
 * Tra cứu phường/xã chứa điểm người dùng vừa cắm mốc
 */
export function fetchWardAt(lat, lng) {
  return requestJson(`/api/wards/at${toQueryString({ lat, lng })}`);
}
