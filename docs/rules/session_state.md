# Trạng Thái Phiên Làm Việc

- **Cập nhật lần cuối**: 2026-12-02 13:43 (+07:00)
- **Giai đoạn hiện tại**: **Hoàn tất Phase 1–6 + Scratch Blockly (`zelos`) + Bộ dữ liệu giả lập thực tế & Benchmark hiệu năng (`test:bench`)** — Backend PostgreSQL/Prisma/MQTT/Virtual ESP32 + Frontend SPA Vite/Three.js + Blockly `13.5.0` + Kiểm thử hồi quy, E2E & Đo tải 30 học sinh.

## Các quyết định đã chốt
1. **Phạm vi kịch bản duy nhất**: **Kịch bản #11 (`c2-tram-quan-trac-moi-truong` — Trạm quan trắc môi trường)**, THCS *KHTN 6–9; Giáo dục địa phương*, gồm **8 thiết bị** (`DUST_PM25` `AI1`, `CO2_SENSOR` `AI2`, `TEMP_HUMIDITY` `AI3`/`ONEWIRE GPIO4`, `BUTTON` `DI1`, `LCD_1602` `I2C 0x27`, `FAN` `DO1`, `LED` `DO2`, `BUZZER` `DO3`).
2. **Database Backend**: **PostgreSQL 18.6 + Prisma ORM** (cấu hình qua `.env`), cụm PostgreSQL cục bộ được quản lý tự động bởi [`postgresServer.js`](../server/src/db/postgresServer.js) với thư mục dữ liệu bền vững `server/data/pgdata/`.
3. **Frontend Stack**: Vanilla JS ES Modules + Three.js (`^0.187.0`) + Blockly (`^13.5.0`, renderer `zelos`) + Vite (`^7.3.8`).
4. **Mô hình 3D**: Three.js Procedural 3D Trạm quan trắc mặc định + hỗ trợ upload `.glb` (`GLTFLoader` & `THREE.AnimationMixer`) trong `/dioramas/:id/model`.
5. **Cấu trúc 2 Web**: `/dioramas` và `/simulation` dùng chung backend Node.js + PostgreSQL/Prisma + Embedded Aedes MQTT + Virtual ESP32 (`STEM-ENV-01`, topic `stem/...`), phục vụ thống nhất qua `dist/` trên Express hoặc qua Vite proxy khi phát triển.
6. **Bảo mật thông tin khách hàng & đơn giản hoá giao diện**:
   - Đã gỡ toàn bộ tên thương hiệu riêng, tên miền cũ, thông tin nhà cung cấp, giá linh kiện, xuất CSV bảng giá và dữ liệu tham chiếu ngoài dự án.
   - `/learning-topics`: nội dung được viết lại ngắn gọn, dễ hiểu cho học sinh THCS (không dùng thuật ngữ mạch điện chuyên sâu và bỏ mục *Nguyên lý hoạt động*).
   - `/diorama-templates`: chỉ hiển thị danh sách 8 thiết bị và nút **🔧 Dựng sa bàn trống tự động**.
   - `/simulation`: mặc định chạy chế độ **Tự nhập số** (`envMode: "manual"`, hỗ trợ nhập trực tiếp/kéo thanh trượt/🎲 Ngẫu nhiên và chuyển sang 📈 Kịch bản 60s để chấm 4 mục tiêu), ẩn khung gợi ý danh sách hàm Python, gom nút điều khiển thành một thanh công cụ duy nhất phía trên màn hình cùng giao diện khối lệnh mặc định.
7. **Tổ chức lại Dashboard & Tái cấu trúc UI/UX theo bảng đánh giá (12 vấn đề + 9 checklist)**:
   - **Design System & SVG Icons ([`icons.js`](../src/icons.js), [`style.css`](../src/style.css))**: Thay thế emoji bằng bộ icon SVG thống nhất (47 icon), dùng `rem` (`>= 14px` nội dung, `16px` nút/nhãn, `>= 12px` chú thích), bảng màu WCAG AA (`>= 4.5:1`), bo góc 8/12px, thang khoảng cách 4/8/12/16/24px, vùng bấm `>= 40–44px`, `:focus-visible`, và responsive Mobile `390×844`.
   - **Trang chủ (`/dioramas`) & Kiến thức STEM (`/learning-topics`)**: Trang chủ có dải hành trình 5 bước (`Khám phá → Lắp ráp → Lập trình → Thử nghiệm → Đánh giá`) + 3 thẻ khởi đầu trực quan (Quan sát 3D, Lập trình, Học kiến thức); Thư viện kiến thức dùng cấu trúc chuẩn *Thiết bị này dùng để làm gì?* → *Cấu tạo và kết nối* + *Các bộ phận cần nhận biết* + *Hãy tưởng tượng!*, kèm ghi chú chính xác khoa học (CO₂ không màu không mùi, vai trò quạt thông gió, ngưỡng mô phỏng thực hành). Khung 3D `/dioramas/:id/view` mở rộng `60vh` (tối thiểu `400px`).
   - **Xưởng Thực hành & Lập trình (`/simulation`)**: Layout 2 cột (`3D` | `480–620px` Editor + nút Mở rộng toàn màn hình + bottom sheet Mobile), một thanh điều hướng duy nhất gồm **4 tab** (`Đấu nối | Lập trình | Đồ thị | Kết quả`) kèm dấu tích `✓` hoàn thành và nút `Bài mẫu` / `Mở rộng` cùng hàng (đã bỏ stepper 5 bước và bỏ tab `Ngưỡng`). Trình soạn thảo khối lệnh dùng **Blockly renderer `zelos`** kiểu Scratch 6 nhóm màu (`#FFBF00`, `#FFAB19`, `#5CB1D6`, `#9966FF`, `#59C059`, `#CF63CF`) chứa trực tiếp ô nhập ngưỡng, điều kiện lục giác, dropdown `bật/tắt`, lời chào LCD + nút `▶` gửi ra trạm 3D và kiểm tra lỗi `Nguy hại <= Cảnh báo` ngay trên khối; toàn bộ ngưỡng được lưu tập trung trong một store duy nhất (`state.thresholds`) tự động cập nhật đường ngưỡng đồ thị, LCD, Trạm 3D và mã Python theo thời gian thực (không cần nút "Áp dụng"). Tab `Đồ thị` chỉ giữ 1 hàng 3 chip lọc (`Tất cả | PM2.5 & CO₂ | Nhiệt & Thiết bị`), 1 banner chờ chung và tách Kênh 4 thành 2 trục (sóng vuông 0/1 Quạt/Đèn/Còi bên trái, Công suất W bên phải).

## Công việc đã hoàn thành

### Backend (Phase 1–5 + Cập nhật)
- **PostgreSQL & Seeding**: [`postgresServer.js`](../server/src/db/postgresServer.js), [`schema.prisma`](../server/prisma/schema.prisma), [`20261118103241_init_postgres`](../server/prisma/migrations/20261118103241_init_postgres/migration.sql), [`seed.js`](../server/prisma/seed.js).
- **Domain Services & REST/SSE API**: [`ports.js`](../server/src/services/ports.js), [`calibration.js`](../server/src/services/calibration.js), [`engine.js`](../server/src/rules/engine.js), [`hub.js`](../server/src/sse/hub.js), [`app.js`](../server/src/app.js), [`dioramas.js`](../server/src/api/dioramas.js), [`gateways.js`](../server/src/api/gateways.js), [`devices.js`](../server/src/api/devices.js), [`catalog.js`](../server/src/api/catalog.js).
- **MQTT & Virtual ESP32**: [`topics.js`](../server/src/mqtt/topics.js) (`stem/<mac>/...`), [`broker.js`](../server/src/mqtt/broker.js), [`bridge.js`](../server/src/mqtt/bridge.js), [`environment.js`](../server/src/virtual/environment.js), [`VirtualGateway.js`](../server/src/virtual/VirtualGateway.js).

### Frontend Two-Web SPA (Phase 6 + Cập nhật)
- **Cấu hình Vite & Shell**: [`package.json`](../package.json), [`vite.config.js`](../vite.config.js), [`vitest.config.js`](../vitest.config.js), [`index.html`](../index.html), [`icons.js`](../src/icons.js), [`style.css`](../src/style.css), [`main.js`](../src/main.js).
- **Dữ liệu, API/SSE & Cảnh 3D dùng chung**: [`client.js`](../src/api/client.js), [`scenario11.js`](../src/data/scenario11.js), [`station3d.js`](../src/scene/station3d.js).
- **Web 1 — Quản lý Sa bàn & Thiết bị (`/dioramas`)**: [`deviceUiHelper.js`](../src/dioramas/deviceUiHelper.js), [`dioramaList.js`](../src/dioramas/dioramaList.js), [`dioramaDetail.js`](../src/dioramas/dioramaDetail.js), [`dioramaModelView.js`](../src/dioramas/dioramaModelView.js), [`gatewaysView.js`](../src/dioramas/gatewaysView.js), [`devicesView.js`](../src/dioramas/devicesView.js), [`templatesAndTopics.js`](../src/dioramas/templatesAndTopics.js).
- **Web 2 — Xưởng Lập trình & Mô phỏng 3D (`/simulation`)**: [`frameLayout.js`](../src/sim/frameLayout.js), [`pythonEngine.js`](../src/sim/pythonEngine.js), [`simWorker.js`](../src/sim/simWorker.js), [`simClient.js`](../src/sim/simClient.js), [`oscilloscope.js`](../src/simulation/oscilloscope.js), [`blocklyEditor.js`](../src/simulation/blocklyEditor.js), [`studioView.js`](../src/simulation/studioView.js).

## Tổ chức thư mục dự án
- **Mã nguồn & cấu hình chạy dự án ở thư mục gốc**: `src/`, `server/`, `package.json`, `vite.config.js`, `vitest.config.js`, `index.html`, `.env`, `.env.example`, `.gitignore`, `README.md`, `dist/`, `.vscode/`.
- **Tài liệu tách riêng vào `docs/`**:
  - [`docs/images/`](../docs/images/README.md): Thư mục quy chuẩn cho ảnh minh hoạ trong `README.md`.
  - [`docs/research/`](../docs/research/README.md): Đã xoá dữ liệu tham chiếu bên thứ ba và bảng giá để bảo mật thông tin khách hàng.
  - [`docs/plans/`](../docs/plans/implementation_plan.md): Chứa `backend_architecture_spec.md`, `implementation_plan.md`, `bug_audit_and_fix_plan.md`.
  - [`docs/rules/`](../docs/rules/README.md): Bản sao đồng bộ dễ đọc của `rule.md` và `session_state.md` (bản chính để Antigravity tự nạp đặt tại `.agents/rules/rule.md` và `.agents/session_state.md`).
- **Dọn dẹp dữ liệu thừa**: Đã xóa file SQLite cũ theo xác nhận; `server/tests/phase3.api.test.js` tự dọn `server/data/tmp_test/` sau khi chạy test; giữ nguyên cụm PostgreSQL bền vững tại `server/data/pgdata/` và `server/uploads/`.
- **Bộ dữ liệu giả lập & đo kiểm hiệu năng thực tế**: [`realworld_dummy_data.json`](../server/tests/fixtures/realworld_dummy_data.json) (giả thuyết `H1`–`H9`, chuỗi 24 mốc quan trắc trường học THCS, tải 30 học sinh & 15 luồng SSE) và script [`benchmark.realworld.mjs`](../server/tests/benchmark.realworld.mjs) (`npm run test:bench`).
- **Tài liệu GitHub `README.md`**: Đã biên soạn hoàn chỉnh tại [`README.md`](../README.md) (header Badges, Mục lục, Tổng quan & Checklist tính năng, Thư viện ảnh placeholder `./docs/images/*`, Kiến trúc & Tech Stack, Bảng QA/Benchmark, Hướng dẫn cài đặt không cần Docker, Hạn chế & Roadmap).

## Kết quả kiểm thử đã xác nhận
- `npm run build`: thành công (0 lỗi).
- `npm test`: `5/5` file test, `18/18` test case đạt (`phase1`–`phase6`).
- `npm run test:e2e`: toàn bộ kiểm tra E2E Web 1 + Web 2 + restart máy chủ đạt (`ALL PHASE 6 E2E CHECKS PASSED!`).
- `npm run test:bench`: đạt toàn bộ giả thuyết `H1`–`H9` + `24/24` mẫu trường học + `0` lỗi tải API 30 học sinh (`GET` p95 `<= 127.21ms`, `POST /stimuli` p95 `60.42ms`, SSE `15/15` trong `<= 70.89ms`, 60s Web Worker burst `734.5ms`).
- Rà soát bảo mật trên `src/`, `dist/`, `server/`, `docs/`, `.agents/`: không còn tên khách hàng, tên miền cũ, giá linh kiện, thông tin nhà cung cấp hay đường dẫn xuất CSV trên giao diện/API/tài liệu.

## Hướng dẫn khởi chạy ứng dụng
- **Chế độ phát triển (Backend + Vite HMR)**: `npm run dev` (mở `http://localhost:5173/dioramas` hoặc `http://localhost:5173/simulation`).
- **Chế độ sản phẩm thống nhất (Express phục vụ cả API/MQTT/SSE và `dist/`)**: `npm run build && npm run server` (mở `http://localhost:3001/dioramas` hoặc `http://localhost:3001/simulation`).
