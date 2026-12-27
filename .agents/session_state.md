# Trạng Thái Phiên Làm Việc

- **Cập nhật lần cuối**: 2026-12-27 21:21 (+07:00)
- **Giai đoạn hiện tại**: **Hoàn tất quy trình kiểm toán & tối ưu MQTT/SSE/Hiệu năng Web 4 giai đoạn bằng 3 sub-agent phối hợp (Collector, User Stress Tester, Fixer) — Đã nghiệm thu Trước vs. Sau trên ứng dụng chạy thực tế (`http://localhost:5173`)**.

## Các tối ưu đã hoàn thành & nghiệm thu
1. **Vòng đời kết nối MQTT & SSE**:
   - Sửa kênh `middleware_event` chết ([`companyAdapter.js`](../server/src/mqtt/companyAdapter.js), [`hub.js`](../server/src/sse/hub.js)), thêm short-circuit khi `clients.size === 0`, bảo vệ backpressure & lỗi socket trên SSE.
   - Giữ listener `"error"` bền vững trên MQTT client (`bridge.js`, `VirtualGateway.js`), reset `readyPromise = null` khi lỗi, hủy timer/Promise trùng, thêm `reconnectGeneration` + `end(true)` chống zombie client trong `companyAdapter.js`, giới hạn `seenCids` tối đa 500 phần tử.
   - [`client.js`](../src/api/client.js): bỏ `JSON.parse` thừa khi chưa có listener, tự phục hồi exponential backoff khi `EventSource.CLOSED`, đóng sạch khi `pagehide`; sửa rò rỉ SSE listener trong [`simClient.js`](../src/sim/simClient.js).
2. **Tối ưu gói tin & Giao thức MQTT/SSE**:
   - Diff thuộc tính trước khi ghi PostgreSQL & emit SSE trong [`bridge.js`](../server/src/mqtt/bridge.js), gom `telemetrySample` bằng `createMany`, debounce `autolcd_` & `auto_` DO, micro-coalesce telemetry trong [`VirtualGateway.js`](../server/src/virtual/VirtualGateway.js), chống phát trùng `device/state` sau lệnh `gateway/set`, chuyển stimulus kéo thanh trượt sang QoS 0 và chuyển `scenario.event` sang edge-triggered.
3. **Hiệu năng xử lý gói tin trên Web**:
   - [`middlewareConsoleView.js`](../src/dioramas/middlewareConsoleView.js): thay thế full `innerHTML` bằng cập nhật DOM cục bộ (`data-slot`) gộp theo `100ms + rAF`, giữ focus ô tìm kiếm + hỗ trợ tìm kiếm không dấu, gắn cờ `dirty` bảo vệ form cấu hình chưa lưu.
   - [`dioramaList.js`](../src/dioramas/dioramaList.js): triệt tiêu bão polling `GET /api/dioramas` (5 → 0 req/5s idle).
   - [`dioramaModelView.js`](../src/dioramas/dioramaModelView.js), [`dioramaDetail.js`](../src/dioramas/dioramaDetail.js), [`devicesView.js`](../src/dioramas/devicesView.js), [`gatewaysView.js`](../src/dioramas/gatewaysView.js), [`main.js`](../src/main.js): gom `rAF`, không ghi đè form `/model`, giữ nguyên topbar cố định giữa các lần chuyển route.

## Kết quả kiểm thử & Nghiệm thu (Phase 4)
- `npm run build`: **PASS** (`0` lỗi).
- `npm test`: **23/23 tests PASS** (`6/6` file test).
- `npm run test:e2e`: **ALL PHASE 6 E2E CHECKS PASSED**.
- **Nghiệm thu live Trước vs. Sau**: SSE idle **45 → 5 (-88.9%)**, SSE burst **729 → 205 (-71.9%)**, MQTT burst bytes **-36.8%**, `/devices` `fullShellRebuilds` **808 → 0 (-100%)**, Long Tasks (>50ms) **7 (644ms) → 0 (-100%)**, `/dioramas` polling thừa **5 → 0 (-100%)**, giữ focus 100% trên `/devices` và không ghi đè input chưa lưu trên `/middleware`, 0 lỗi Console/Network.
