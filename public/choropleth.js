let choroplethLayer = null;
let choroplethVisible = false;
let choroplethBusy = false;
let choroplethLegend = null;

// Xác định màu dựa trên mật độ sự cố/km²
function getDensityColor(density) {
    if (density > 10) return '#bd0026';
    if (density > 5) return '#fc4e2a';
    if (density > 3) return '#feb24c';
    if (density > 1) return '#fed976';
    if (density > 0) return '#ffeda0';

    return '#ffffcc';
}

// Định dạng vùng phường/xã
function choroplethStyle(feature) {
    return {
        fillColor: getDensityColor(
            feature.properties.density_per_km2
        ),
        weight: 1,
        opacity: 1,
        color: '#777777',
        fillOpacity: 0.65
    };
}

// Hiển thị thông tin phường/xã
function onEachWard(feature, layer) {
    const p = feature.properties;

    const content = `
        <div class="ward-info">
            <h3>${escapeHtml(p.full_name || p.name)}</h3>
            <div>Diện tích:
                <b>${p.area_km2 ?? 'N/A'} km²</b>
            </div>
            <div>Số sự cố:
                <b>${p.report_count}</b>
            </div>
            <div>Mật độ:
                <b>${p.density_per_km2 ?? 'N/A'} sự cố/km²</b>
            </div>
        </div>
    `;

    layer.bindTooltip(content, {
        sticky: true,
        direction: 'auto'
    });

    layer.bindPopup(content);

    // Làm nổi bật khi rê chuột
    layer.on('mouseover', function () {
        layer.setStyle({
            weight: 3,
            color: '#333333',
            fillOpacity: 0.85
        });
    });

    // Khôi phục màu khi chuột rời khỏi vùng
    layer.on('mouseout', function () {
        choroplethLayer.resetStyle(layer);
    });
}

// Tạo bảng chú thích màu
function createChoroplethLegend() {
    const legend = L.control({
        position: 'bottomright'
    });

    legend.onAdd = function () {
        const div = L.DomUtil.create(
            'div',
            'choropleth-legend'
        );

        const ranges = [
            '0',
            '> 0 - 1',
            '> 1 - 3',
            '> 3 - 5',
            '> 5 - 10',
            '> 10'
        ];

        const values = [0, 1, 3, 5, 10, 11];

        div.innerHTML =
            '<h4>Mật độ sự cố/km²</h4>';

        for (let i = 0; i < ranges.length; i++) {
            div.innerHTML += `
                <div class="legend-item">
                    <span style="background:
                        ${getDensityColor(values[i])}">
                    </span>
                    ${ranges[i]}
                </div>
            `;
        }

        L.DomEvent.disableClickPropagation(div);
        L.DomEvent.disableScrollPropagation(div);

        return div;
    };

    return legend;
}

// Tải dữ liệu từ API
async function loadChoropleth() {
    const res = await fetch('/api/wards/stats');

    if (!res.ok) {
        throw new Error('Không tải được dữ liệu phường/xã');
    }

    const data = await res.json();

    if (data.type !== 'FeatureCollection') {
        throw new Error('Dữ liệu GeoJSON không hợp lệ');
    }

    const newLayer = L.geoJSON(data, {
        style: choroplethStyle,
        onEachFeature: onEachWard,
        bubblingMouseEvents: false
    });

    if (choroplethLayer) {
        map.removeLayer(choroplethLayer);
    }

    choroplethLayer = newLayer;
    choroplethLayer.addTo(map);
    choroplethLayer.bringToBack();

    if (!choroplethLegend) {
        choroplethLegend = createChoroplethLegend();
        choroplethLegend.addTo(map);
    }

    console.log('Thống kê Choropleth:', data.summary);
}

// Bật hoặc tắt bản đồ Choropleth
async function toggleChoropleth() {
    const button = document.getElementById(
        'btnChoropleth'
    );

    if (choroplethBusy) return;

    choroplethBusy = true;
    button.disabled = true;

    try {
        if (choroplethVisible) {
            if (choroplethLayer) {
                map.removeLayer(choroplethLayer);
            }

            if (choroplethLegend) {
                map.removeControl(choroplethLegend);
                choroplethLegend = null;
            }

            choroplethVisible = false;
            button.textContent = 'Bật Choropleth';
            button.classList.remove('active');
        } else {
            await loadChoropleth();

            choroplethVisible = true;
            button.textContent = 'Tắt Choropleth';
            button.classList.add('active');
        }
    } catch (error) {
        console.error(error);
        alert('Lỗi: ' + error.message);
    } finally {
        choroplethBusy = false;
        button.disabled = false;
    }
}