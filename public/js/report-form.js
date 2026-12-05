// Form nhập sự cố đầy đủ (thay cho prompt()): tiêu đề, mô tả, loại sự cố, kéo ghim & tra cứu phường/xã
import { state, setInteractionMode, emitStateEvent } from './state.js';
import { createReport, fetchWardAt } from './api.js';
import { getMap, focusReportById } from './map-core.js';
import { escapeHtml, showToast } from './utils.js';

let draftMarker = null;
let selectedCoords = null; // { lat, lng }
let wardLookupSeq = 0;

let elements = {};

function createDraftPinIcon() {
  return L.divIcon({
    className: 'draft-pin-wrapper',
    html: '<div class="draft-pin-icon"></div>',
    iconSize: [30, 30],
    iconAnchor: [15, 30],
  });
}

function showFormError(msg) {
  if (!elements.errorBox) return;
  if (!msg) {
    elements.errorBox.textContent = '';
    elements.errorBox.classList.remove('visible');
    return;
  }
  elements.errorBox.textContent = msg;
  elements.errorBox.classList.add('visible');
}

async function lookupWard(lat, lng) {
  const seq = ++wardLookupSeq;
  if (!elements.wardLabel) return;
  elements.wardLabel.textContent = 'Đang xác định phường/xã...';
  elements.wardLabel.className = 'ward-badge';

  try {
    const ward = await fetchWardAt(lat, lng);
    if (seq !== wardLookupSeq) return;
    elements.wardLabel.textContent = `Khu vực: ${ward.full_name || ward.name}`;
    elements.wardLabel.className = 'ward-badge';
  } catch (err) {
    if (seq !== wardLookupSeq) return;
    if (err.status === 404) {
      elements.wardLabel.textContent = 'Lưu ý: vị trí nằm ngoài ranh giới Hà Nội';
      elements.wardLabel.className = 'ward-badge outside';
    } else {
      elements.wardLabel.textContent = 'Chưa xác định được phường/xã';
      elements.wardLabel.className = 'ward-badge outside';
    }
  }
}

export function setReportCoordinates(lat, lng, { pan = false } = {}) {
  const map = getMap();
  if (!map) return;

  selectedCoords = { lat: Number(lat), lng: Number(lng) };

  if (!draftMarker) {
    draftMarker = L.marker([selectedCoords.lat, selectedCoords.lng], {
      draggable: true,
      icon: createDraftPinIcon(),
      zIndexOffset: 1000,
    }).addTo(map);

    draftMarker.bindTooltip('Kéo ghim để chỉnh vị trí', { direction: 'top', offset: [0, -28] });

    draftMarker.on('dragend', () => {
      const pos = draftMarker.getLatLng();
      selectedCoords = { lat: pos.lat, lng: pos.lng };
      updateCoordsDisplay();
      lookupWard(pos.lat, pos.lng);
    });
  } else {
    draftMarker.setLatLng([selectedCoords.lat, selectedCoords.lng]);
  }

  if (pan) {
    map.panTo([selectedCoords.lat, selectedCoords.lng], { animate: true });
  }

  updateCoordsDisplay();
  lookupWard(selectedCoords.lat, selectedCoords.lng);
}

function updateCoordsDisplay() {
  if (!elements.coordsText) return;
  if (!selectedCoords) {
    elements.coordsText.textContent = 'Chưa chọn vị trí — click lên bản đồ';
    if (elements.wardLabel) elements.wardLabel.textContent = '';
    return;
  }
  elements.coordsText.textContent =
    `${selectedCoords.lat.toFixed(5)}, ${selectedCoords.lng.toFixed(5)}`;
}

export function populateCategorySelect() {
  if (!elements.categorySelect) return;
  const current = elements.categorySelect.value;
  elements.categorySelect.innerHTML = state.categories
    .map((c) => `<option value="${escapeHtml(c.value)}">${escapeHtml(c.label)}</option>`)
    .join('');
  if (current && state.categories.some((c) => c.value === current)) {
    elements.categorySelect.value = current;
  }
}

export function openReportModal(latlng = null) {
  if (!elements.modal) return;
  showFormError('');
  populateCategorySelect();

  elements.modal.classList.add('open');
  if (latlng) {
    setReportCoordinates(latlng.lat, latlng.lng);
  } else {
    updateCoordsDisplay();
  }

  // Đưa con trỏ vào ô tiêu đề cho tiện nhập liệu
  setTimeout(() => elements.titleInput?.focus(), 60);
}

export function closeReportModal({ resetMode = true } = {}) {
  if (elements.modal) {
    elements.modal.classList.remove('open');
  }
  if (draftMarker) {
    draftMarker.remove();
    draftMarker = null;
  }
  selectedCoords = null;
  showFormError('');
  if (elements.form) {
    elements.form.reset();
    updateCharCount();
  }
  if (resetMode && state.interactionMode === 'report') {
    setInteractionMode('idle');
  }
}

export function isReportModalOpen() {
  return Boolean(elements.modal?.classList.contains('open'));
}

function updateCharCount() {
  if (!elements.charCount || !elements.titleInput) return;
  elements.charCount.textContent = `${elements.titleInput.value.length}/200`;
}

export function initReportForm({ onReportCreated }) {
  elements = {
    modal: document.getElementById('report-modal'),
    form: document.getElementById('report-form'),
    closeBtn: document.getElementById('report-modal-close'),
    cancelBtn: document.getElementById('report-cancel-btn'),
    submitBtn: document.getElementById('report-submit-btn'),
    titleInput: document.getElementById('report-title'),
    categorySelect: document.getElementById('report-category'),
    descInput: document.getElementById('report-description'),
    charCount: document.getElementById('report-title-count'),
    coordsText: document.getElementById('report-coords-text'),
    wardLabel: document.getElementById('report-ward-label'),
    useGpsBtn: document.getElementById('report-use-gps-btn'),
    errorBox: document.getElementById('report-form-error'),
    triggerBtn: document.getElementById('btn-new-report'),
  };

  populateCategorySelect();

  elements.triggerBtn?.addEventListener('click', () => {
    if (state.interactionMode === 'report' && !isReportModalOpen()) {
      setInteractionMode('idle');
      return;
    }
    setInteractionMode('report', 'Click lên bản đồ để cắm mốc vị trí sự cố mới');
    showToast('Click vào vị trí sự cố trên bản đồ để mở form nhập liệu', 'info', 2800);
  });

  elements.closeBtn?.addEventListener('click', () => closeReportModal());
  elements.cancelBtn?.addEventListener('click', () => closeReportModal());
  elements.titleInput?.addEventListener('input', updateCharCount);

  // Nút dùng vị trí GPS hiện tại cho form báo cáo
  elements.useGpsBtn?.addEventListener('click', () => {
    if (!navigator.geolocation) {
      showFormError('Trình duyệt không hỗ trợ Geolocation API.');
      return;
    }
    elements.useGpsBtn.disabled = true;
    elements.useGpsBtn.textContent = 'Đang lấy GPS...';
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        elements.useGpsBtn.disabled = false;
        elements.useGpsBtn.textContent = 'Dùng GPS';
        setReportCoordinates(coords.latitude, coords.longitude, { pan: true });
        showFormError('');
      },
      (err) => {
        elements.useGpsBtn.disabled = false;
        elements.useGpsBtn.textContent = 'Dùng GPS';
        showFormError(
          err.code === 1
            ? 'Bạn đã từ chối quyền vị trí. Hãy click trực tiếp trên bản đồ để chọn điểm.'
            : 'Không lấy được vị trí GPS. Hãy click trực tiếp trên bản đồ để chọn điểm.'
        );
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });

  elements.form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFormError('');

    if (!selectedCoords) {
      showFormError('Vui lòng chọn vị trí sự cố trên bản đồ trước khi gửi.');
      return;
    }

    const title = elements.titleInput.value.trim();
    const description = elements.descInput.value.trim();
    const category = elements.categorySelect.value;

    if (!title) {
      showFormError('Vui lòng nhập tiêu đề sự cố.');
      elements.titleInput.focus();
      return;
    }
    if (title.length > 200) {
      showFormError('Tiêu đề tối đa 200 ký tự.');
      elements.titleInput.focus();
      return;
    }

    elements.submitBtn.disabled = true;
    const origText = elements.submitBtn.textContent;
    elements.submitBtn.textContent = 'Đang lưu...';

    try {
      const res = await createReport({
        title,
        description,
        category,
        lat: selectedCoords.lat,
        lng: selectedCoords.lng,
      });

      const createdFeature = res.data;
      const createdId = createdFeature?.properties?.id;

      closeReportModal();
      showToast(res.message || 'Thêm sự cố thành công!', 'success');
      emitStateEvent('report:created', createdFeature);

      if (typeof onReportCreated === 'function') {
        await onReportCreated(createdFeature);
      }

      if (createdId !== undefined && createdId !== null) {
        focusReportById(createdId, { zoom: 15 });
      }
    } catch (err) {
      showFormError(err.message || 'Không thể gửi báo cáo. Vui lòng thử lại.');
    } finally {
      elements.submitBtn.disabled = false;
      elements.submitBtn.textContent = origText;
    }
  });
}
