# Trạng Thái Phiên Làm Việc

- **Cập nhật lần cuối**: 2026-11-19 10:50 (+07:00)
- **Giai đoạn hiện tại**: **Hoàn tất Phase 1–6 + Bảo mật thông tin & Tối ưu trải nghiệm học sinh THCS** — Backend PostgreSQL/Prisma/MQTT/Virtual ESP32 + Frontend SPA Vite/Three.js (`/dioramas` & `/simulation`) + Kiểm thử hồi quy & E2E.

## Các quyết định đã chốt
1. **Phạm vi kịch bản duy nhất**: **Kịch bản #11 (`c2-tram-quan-trac-moi-truong` — Trạm quan trắc môi trường)**, THCS *KHTN 6–9; Giáo dục địa phương*, gồm **8 thiết bị** (`DUST_PM25` `AI1`, `CO2_SENSOR` `AI2`, `TEMP_HUMIDITY` `AI3`/`ONEWIRE GPIO4`, `BUTTON` `DI1`, `LCD_1602` `I2C 0x27`, `FAN` `DO1`, `LED` `DO2`, `BUZZER` `DO3`).
2. **Database Backend**: **PostgreSQL 18.6 + Prisma ORM** (cấu hình qua `.env`), cụm PostgreSQL cục bộ được quản lý tự động bởi [`postgresServer.js`](../server/src/db/postgresServer.js) với thư mục dữ liệu bền vững `server/data/pgdata/`.
3. **Frontend Stack**: Vanilla JS ES Modules + Three.js (`^0.187.0`) + Vite (`^7.3.8`).
4. **Mô hình 3D**: Three.js Procedural 3D Trạm quan trắc mặc định + hỗ trợ upload `.glb` (`GLTFLoader` & `THREE.AnimationMixer`) trong `/dioramas/:id/model`.
5. **Cấu trúc 2 Web**: `/dioramas` và `/simulation` dùng chung backend Node.js + PostgreSQL/Prisma + Embedded Aedes MQTT + Virtual ESP32 (`STEM-ENV-01`, topic `stem/...`), phục vụ thống nhất qua `dist/` trên Express hoặc qua Vite proxy khi phát triển.
6. **Bảo mật thông tin khách hàng & đơn giản hoá giao diện**:
   - Đã gỡ toàn bộ tên thương hiệu riêng, tên miền cũ, thông tin nhà cung cấp, giá linh kiện, xuất CSV bảng giá và dữ liệu tham chiếu ngoài dự án.
   - `/learning-topics`: nội dung được viết lại ngắn gọn, dễ hiểu cho học sinh THCS (không dùng thuật ngữ mạch điện chuyên sâu và bỏ mục *Nguyên lý hoạt động*).
   - `/diorama-templates`: chỉ hiển thị danh sách 8 thiết bị và nút **🔧 Dựng sa bàn trống tự động**.
   - `/simulation`: mặc định chạy chế độ **Nhập số tự do** (`envMode: "manual"`, hỗ trợ nhập trực tiếp/kéo thanh trượt/🎲 Ngẫu nhiên và chuyển sang 📈 Kịch bản tự động 60s để chấm 4 mục tiêu), đồng thời ẩn khung gợi ý danh sách hàm Python.

## Công việc đã hoàn thành

### Backend (Phase 1–5 + Cập nhật)
- **PostgreSQL & Seeding**: [`postgresServer.js`](../server/src/db/postgresServer.js), [`schema.prisma`](../server/prisma/schema.prisma), [`20261118103241_init_postgres`](../server/prisma/migrations/20261118103241_init_postgres/migration.sql), [`seed.js`](../server/prisma/seed.js).
- **Domain Services & REST/SSE API**: [`ports.js`](../server/src/services/ports.js), [`calibration.js`](../server/src/services/calibration.js), [`engine.js`](../server/src/rules/engine.js), [`hub.js`](../server/src/sse/hub.js), [`app.js`](../server/src/app.js), [`dioramas.js`](../server/src/api/dioramas.js), [`gateways.js`](../server/src/api/gateways.js), [`devices.js`](../server/src/api/devices.js), [`catalog.js`](../server/src/api/catalog.js).
- **MQTT & Virtual ESP32**: [`topics.js`](../server/src/mqtt/topics.js) (`stem/<mac>/...`), [`broker.js`](../server/src/mqtt/broker.js), [`bridge.js`](../server/src/mqtt/bridge.js), [`environment.js`](../server/src/virtual/environment.js), [`VirtualGateway.js`](../server/src/virtual/VirtualGateway.js).

### Frontend Two-Web SPA (Phase 6 + Cập nhật)
- **Cấu hình Vite & Shell**: [`package.json`](../package.json), [`vite.config.js`](../vite.config.js), [`vitest.config.js`](../vitest.config.js), [`index.html`](../index.html), [`style.css`](../src/style.css), [`main.js`](../src/main.js).
- **Dữ liệu, API/SSE & Cảnh 3D dùng chung**: [`client.js`](../src/api/client.js), [`scenario11.js`](../src/data/scenario11.js), [`station3d.js`](../src/scene/station3d.js).
- **Web 1 — Quản lý Sa bàn & Thiết bị (`/dioramas`)**: [`deviceUiHelper.js`](../src/dioramas/deviceUiHelper.js), [`dioramaList.js`](../src/dioramas/dioramaList.js), [`dioramaDetail.js`](../src/dioramas/dioramaDetail.js), [`dioramaModelView.js`](../src/dioramas/dioramaModelView.js), [`gatewaysView.js`](../src/dioramas/gatewaysView.js), [`devicesView.js`](../src/dioramas/devicesView.js), [`templatesAndTopics.js`](../src/dioramas/templatesAndTopics.js).
- **Web 2 — Xưởng Lập trình & Mô phỏng 3D (`/simulation`)**: [`frameLayout.js`](../src/sim/frameLayout.js), [`pythonEngine.js`](../src/sim/pythonEngine.js), [`simWorker.js`](../src/sim/simWorker.js), [`simClient.js`](../src/sim/simClient.js), [`oscilloscope.js`](../src/simulation/oscilloscope.js), [`blocklyEditor.js`](../src/simulation/blocklyEditor.js), [`studioView.js`](../src/simulation/studioView.js).

## Tổ chức thư mục dự án
- **Mã nguồn & cấu hình chạy dự án ở thư mục gốc**: `src/`, `server/`, `package.json`, `vite.config.js`, `vitest.config.js`, `index.html`, `.env`, `dist/`, `.vscode/`.
- **Tài liệu tách riêng vào `docs/`**:
  - [`docs/research/`](../docs/research/README.md): Đã xoá dữ liệu tham chiếu bên thứ ba và bảng giá để bảo mật thông tin khách hàng.
  - [`docs/plans/`](../docs/plans/implementation_plan.md): Chứa `backend_architecture_spec.md`, `implementation_plan.md`, `bug_audit_and_fix_plan.md`.
  - [`docs/rules/`](../docs/rules/README.md): Bản sao đồng bộ dễ đọc của `rule.md` và `session_state.md` (bản chính để Antigravity tự nạp đặt tại `.agents/rules/rule.md` và `.agents/session_state.md`).
- **Dọn dẹp dữ liệu thừa**: Đã xóa file SQLite cũ theo xác nhận; `server/tests/phase3.api.test.js` tự dọn `server/data/tmp_test/` sau khi chạy test; giữ nguyên cụm PostgreSQL bền vững tại `server/data/pgdata/` và `server/uploads/`.

## Kết quả kiểm thử đã xác nhận
- `npm run build`: thành công (0 lỗi).
- `npm test`: `5/5` file test, `18/18` test case đạt (`phase1`–`phase6`).
- `npm run test:e2e`: toàn bộ kiểm tra E2E Web 1 + Web 2 + restart máy chủ đạt (`ALL PHASE 6 E2E CHECKS PASSED!`).
- Rà soát bảo mật trên `src/`, `dist/`, `server/`, `docs/`, `.agents/`: không còn tên khách hàng, tên miền cũ, giá linh kiện, thông tin nhà cung cấp hay đường dẫn xuất CSV trên giao diện/API/tài liệu.

## Hướng dẫn khởi chạy ứng dụng
- **Chế độ phát triển (Backend + Vite HMR)**: `npm run dev` (mở `http://localhost:5173/dioramas` hoặc `http://localhost:5173/simulation`).
- **Chế độ sản phẩm thống nhất (Express phục vụ cả API/MQTT/SSE và `dist/`)**: `npm run build && npm run server` (mở `http://localhost:3001/dioramas` hoặc `http://localhost:3001/simulation`).
