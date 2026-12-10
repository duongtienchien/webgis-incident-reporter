// Trạng thái tập trung của ứng dụng WebGIS (dễ mở rộng khi ghép thêm phần bản đồ chuyên đề của Hiếu)
import { DEFAULT_CATEGORIES } from './utils.js';

export const HANOI_CENTER = { lat: 21.0285, lng: 105.8542 };

export const state = {
  // Danh sách loại sự cố lấy từ GET /api/categories
  categories: [...DEFAULT_CATEGORIES],

  // Bộ lọc đang áp dụng (gửi lên server)
  filters: {
    categories: [], // [] nghĩa là lấy tất cả các loại
    from: '',       // YYYY-MM-DD
    to: '',         // YYYY-MM-DD
  },

  // Dữ liệu sự cố hiện tại (GeoJSON FeatureCollection sau khi áp dụng bộ lọc)
  reportsGeoJson: {
    type: 'FeatureCollection',
    summary: { count: 0, radius_m: null },
    features: [],
  },

  // Chế độ tương tác bản đồ hiện tại để tránh xung đột sự kiện click:
  // 'idle' | 'report' | 'radius-pick' | 'nearest-pick' | 'drawing'
  interactionMode: 'idle',

  // Tab công cụ đang mở ở sidebar: 'filter' | 'radius' | 'nearest' | 'draw'
  activeTab: 'filter',

  // Công cụ phân tích đang hiển thị kết quả trên bản đồ: null | 'radius' | 'nearest' | 'draw'
  activeAnalysis: null,

  // Lưu trạng thái từng công cụ để khi đổi bộ lọc có thể tự chạy lại truy vấn
  radiusState: {
    center: null,     // { lat, lng }
    radius: 2000,     // 1000 | 2000 | 5000 (mét)
    result: null,     // FeatureCollection trả về từ /api/reports?lat&lng&radius
  },

  nearestState: {
    origin: null,     // { lat, lng }
    originSource: '', // 'gps' | 'map' | 'demo'
    k: 5,
    result: null,     // FeatureCollection trả về từ /api/reports/nearest
  },

  drawState: {
    feature: null,    // GeoJSON Feature từ Leaflet.draw
    result: null,     // FeatureCollection trả về từ /api/reports/within
  },
};

const listeners = new Map();

export function onStateEvent(eventName, handler) {
  if (!listeners.has(eventName)) listeners.set(eventName, new Set());
  listeners.get(eventName).add(handler);
  return () => listeners.get(eventName)?.delete(handler);
}

export function emitStateEvent(eventName, detail) {
  const set = listeners.get(eventName);
  if (!set) return;
  set.forEach((fn) => {
    try {
      fn(detail);
    } catch (err) {
      console.error(`Lỗi xử lý sự kiện "${eventName}":`, err);
    }
  });
}

export function setInteractionMode(mode, bannerText = '') {
  state.interactionMode = mode;
  emitStateEvent('mode:change', { mode, bannerText });
}

export function hasActiveFilters() {
  return (
    state.filters.categories.length > 0 ||
    Boolean(state.filters.from) ||
    Boolean(state.filters.to)
  );
}
