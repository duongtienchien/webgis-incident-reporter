# Ôn vấn đáp – Phần Tương tác & Công cụ phân tích (Sơn)

## 1. Cấu trúc GeoJSON (chuẩn RFC 7946)

GeoJSON là định dạng JSON chuẩn để trao đổi dữ liệu không gian (vector) giữa Backend (PostGIS/Express) và Frontend (Leaflet).

### Các thành phần chính
1. **Geometry** (Hình học): gồm `type` (`Point`, `LineString`, `Polygon`, `MultiPolygon`...) và `coordinates`.
2. **Feature** (Một đối tượng địa lý): kết hợp **hình học** (`geometry`) và **thuộc tính** (`properties`).
   ```json
   {
     "type": "Feature",
     "geometry": {
       "type": "Point",
       "coordinates": [105.8542, 21.0285]
     },
     "properties": {
       "id": 12,
       "title": "Ngập nước sau mưa",
       "description": "Ngập sâu 30cm",
       "category": "ngap_nuoc",
       "ward": "Phường Hoàn Kiếm",
       "created_at": "2026-12-01T08:30:00.000Z",
       "distance_m": 245.5
     }
   }
   ```
3. **FeatureCollection** (Tập hợp nhiều đối tượng): chứa mảng `features: [Feature, ...]`. Mọi API danh sách trong dự án (`GET /api/reports`, `GET /api/reports/nearest`, `POST /api/reports/within`) đều trả về `FeatureCollection` kèm thêm trường `summary` (tổng số điểm, diện tích vùng...).

### Quy tắc "sống còn" về thứ tự toạ độ: `[lng, lat]` vs `[lat, lng]`
- **GeoJSON** (RFC 7946) và PostGIS (`ST_MakePoint`) dùng thứ tự **`[kinh độ, vĩ độ]` = `[lng, lat]`** (theo trục toán học `(x, y)`). Ví dụ Hà Nội: `[105.8542, 21.0285]`.
- **Leaflet** (`map.setView`, `L.marker`, `L.circle`, `L.polyline`) dùng thứ tự **`[vĩ độ, kinh độ]` = `[lat, lng]`**. Ví dụ Hà Nội: `[21.0285, 105.8542]`.
- **Cách xử lý trong code của Sơn:**
  - Khi đưa `FeatureCollection` vào `L.geoJSON(geojson)`, Leaflet **tự động đảo** `[lng, lat]` → `[lat, lng]` để vẽ.
  - Khi tự vẽ `L.polyline` (tính năng **Sự cố gần tôi**) hoặc `L.circleMarker` từ `feature.geometry.coordinates`, phải đọc `const [lng, lat] = feature.geometry.coordinates` rồi truyền `[lat, lng]` cho Leaflet.
  - Khi vẽ vùng bằng `Leaflet.draw`, hàm `layer.toGeoJSON()` **tự động xuất chuẩn GeoJSON** `[lng, lat]` với vòng ngoài đa giác **khép kín** (điểm cuối trùng điểm đầu: `coords[0] === coords[n-1]`) để gửi thẳng lên `POST /api/reports/within`.

---

## 2. Khác nhau giữa truy vấn ở Client và truy vấn ở Server

| Tiêu chí | Truy vấn ở Client (JavaScript / Turf.js trên trình duyệt) | Truy vấn ở Server (PostGIS / PostgreSQL) |
|---|---|---|
| **Cách hoạt động** | Tải toàn bộ dữ liệu về trình duyệt rồi dùng vòng lặp JS lọc / tính khoảng cách / kiểm tra nằm trong đa giác. | Trình duyệt chỉ gửi **tham số nhẹ** (`lat, lng, radius`, `k`, đa giác GeoJSON, bộ lọc) → Server dùng PostGIS truy vấn rồi trả đúng kết quả cần hiển thị. |
| **Hiệu năng khi dữ liệu lớn** | Kém: với hàng chục/trăm nghìn điểm sẽ tốn băng thông tải về, tốn RAM và đơ trình duyệt (quét tuyến tính `O(n)`). | Rất nhanh: tận dụng **index không gian GIST (R-tree)** và B-tree (`category`, `created_at`) → giảm từ `O(n)` xuống `~O(log n)`. |
| **Độ chính xác hình học** | Thường tính gần đúng trên mặt phẳng hoặc hình cầu đơn giản; dễ sai lệch với đa giác phức tạp. | Chính xác cao trên **elipxoit WGS84** (`geography`), hỗ trợ kiểm tra tính hợp lệ đa giác (`ST_IsValid`), diện tích chuẩn (`ST_Area`). |
| **Tính cập nhật & bảo mật** | Có thể bị cũ nếu người khác vừa thêm sự cố mới; dễ bị lộ toàn bộ dữ liệu gốc. | Luôn truy vấn trên dữ liệu mới nhất trong CSDL; chỉ trả về phần dữ liệu người dùng được phép xem. |
| **Độ trễ tương tác** | Gần như tức thì (0 ms mạng) vì dữ liệu đã có sẵn trong RAM. | Có độ trễ mạng (HTTP request/response), cần hiển thị trạng thái chờ nhẹ nhàng. |

### Vì sao dự án chọn truy vấn ở Server cho các công cụ của Sơn?
- **Bán kính (`GET /api/reports?lat&lng&radius`)**: dùng `ST_DWithin` + index GIST, trả thêm `distance_m` chính xác trên elipxoit WGS84.
- **Sự cố gần tôi (`GET /api/reports/nearest?lat&lng&k`)**: dùng toán tử KNN `<->` có index GIST nên không cần quét hết bảng.
- **Vẽ vùng tự do (`POST /api/reports/within`)**: dùng `ST_IsValid` chặn đa giác tự cắt, `ST_Intersects` lọc điểm và `ST_Area` tính chính xác diện tích `area_km2` (từ đó tính mật độ `sự cố / km²`).
- **Bộ lọc loại + thời gian**: kết hợp trực tiếp vào `WHERE` phía SQL (có index `reports_category_idx`, `reports_created_at_idx`) và đồng bộ được với cả 3 công cụ phân tích trên.
- *Khi nào dùng truy vấn ở Client?* Khi tập dữ liệu đã tải rất nhỏ (vài chục điểm), cần kéo thanh trượt realtime 60fps hoặc ứng dụng hoạt động offline.

---

## 3. Luồng hoạt động các tính năng Sơn đã làm (để trình bày khi demo)

1. **Form nhập sự cố (`public/js/report-form.js`)**:
   - Thay hoàn toàn `prompt()` bằng form đầy đủ: tiêu đề (giới hạn 200 ký tự, kiểm tra bắt buộc), loại sự cố (tải động từ `GET /api/categories`), mô tả.
   - Click bản đồ cắm ghim đỏ có thể **kéo để chỉnh vị trí** (`draggable: true`), hỗ trợ lấy nhanh vị trí GPS, đồng thời gọi `GET /api/wards/at?lat&lng` để tự hiển thị tên phường/xã tương ứng.
   - Gửi `POST /api/reports` → lưu PostGIS → tự làm mới bản đồ và mở popup ngay tại điểm vừa tạo.

2. **Công cụ bán kính (`public/js/tool-radius.js`)**:
   - Chọn `1 km` / `2 km` / `5 km`, click bản đồ (hoặc dùng GPS) để vẽ `L.circle`, kéo tâm vòng tròn hoặc đổi mức bán kính sẽ tự gọi lại `GET /api/reports?lat&lng&radius`.
   - Làm mờ điểm ngoài vòng, tô sáng điểm trong vòng, hiển thị tổng số sự cố, phân bố theo loại và danh sách sắp tăng dần theo `distance_m`.

3. **Nút "Sự cố gần tôi" (`public/js/tool-nearest.js`)**:
   - Dùng **Geolocation API** (`navigator.geolocation.getCurrentPosition`) lấy toạ độ GPS hiện tại.
   - Gọi `GET /api/reports/nearest?lat&lng&k=5`, vẽ marker vị trí người dùng (hiệu ứng pulse), đánh số `#1..#k`, vẽ các đường nối `L.polyline` kèm nhãn khoảng cách trực tiếp trên đường.
   - Có **phương án dự phòng** (chọn điểm trên bản đồ / demo từ Hồ Gươm) nếu trình duyệt từ chối quyền GPS hoặc máy bàn không có GPS.

4. **Vẽ vùng tự do bằng `Leaflet.draw` (`public/js/tool-draw.js`)**:
   - Cho phép vẽ đa giác (`Polygon`) hoặc hình chữ nhật (`Rectangle`), hỗ trợ chỉnh sửa đỉnh (`draw:edited`) và xoá (`draw:deleted`).
   - Gọi `layer.toGeoJSON()` lấy GeoJSON chuẩn gửi lên `POST /api/reports/within`.
   - Tô sáng các điểm nằm trong vùng, hiển thị số lượng sự cố, diện tích `area_km2` và mật độ (`sự cố/km²`).

5. **Bộ lọc loại sự cố & khoảng thời gian (`public/js/filters-ui.js`)**:
   - Chọn nhiều loại sự cố cùng lúc (`category=ngap_nuoc,tac_duong`), chọn khoảng thời gian (`from`, `to`) kèm nút nhanh `Tất cả / 7 ngày / 30 ngày / 60 ngày`.
   - Chuyển ngày kết thúc `to` sang mốc `23:59:59.999` giờ địa phương (ISO) để không bị sót sự cố phát sinh trong ngày cuối cùng.
   - Khi đổi bộ lọc, tự động cập nhật cả bản đồ tổng lẫn công cụ phân tích (Bán kính / Gần tôi / Vẽ vùng) nếu đang mở.

---

## 4. Câu hỏi mở rộng giảng viên hay hỏi

- **Hỏi: Vì sao Geolocation API đôi khi không chạy khi triển khai lên mạng?**
  - *Trả lời:* Trình duyệt chỉ cho phép `navigator.geolocation` trong **Secure Context** (`https://` hoặc `http://localhost`). Ngoài ra người dùng có thể từ chối cấp quyền (`err.code === 1`), nên ứng dụng luôn phải có xử lý lỗi và phương án dự phòng chọn điểm thủ công trên bản đồ.
- **Hỏi: Làm sao tránh việc người dùng đang vẽ đa giác bằng `Leaflet.draw` mà click lên bản đồ lại mở nhầm form thêm sự cố?**
  - *Trả lời:* Quản lý máy trạng thái `interactionMode` (`'idle' | 'report' | 'radius-pick' | 'nearest-pick' | 'drawing'`). Khi `Leaflet.draw` phát sự kiện `draw:drawstart` / `draw:editstart`, chuyển mode sang `'drawing'` để hàm `map.on('click')` bỏ qua hoàn toàn; khi kết thúc (`draw:drawstop`) mới trả về `'idle'`.
- **Hỏi: Nếu người dùng nhập `<script>alert(1)</script>` vào tiêu đề sự cố thì sao?**
  - *Trả lời:* Mọi chuỗi hiển thị trong Popup Leaflet và danh sách sidebar đều đi qua hàm `escapeHtml()` để chuyển `<, >, &, ", '` thành HTML entities → trình duyệt chỉ hiện văn bản thuần, chống được XSS.
- **Hỏi: Nếu vẽ đa giác hình số 8 (tự cắt nhau) thì hệ thống xử lý thế nào?**
  - *Trả lời:* Có 2 lớp bảo vệ: phía client `Leaflet.draw` bật `allowIntersection: false` chặn ngay lúc vẽ; phía server PostGIS kiểm tra lại bằng `ST_IsValid()` và trả về HTTP 400 nếu đa giác không hợp lệ.
