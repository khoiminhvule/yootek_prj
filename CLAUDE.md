# CLAUDE.md — Trạm Quan Trắc STEM (Scenario #11)

Tài liệu tóm tắt kiến trúc, luồng xử lý và các quy ước hiện hành cho các phiên làm việc tiếp theo trong repo `yootek_prj`.

---

## 1. Phạm vi & Ngăn xếp công nghệ

- **Kịch bản duy nhất**: **Kịch bản #11 (`c2-tram-quan-trac-moi-truong`)** cho học sinh THCS (*KHTN 6–9*), gồm **8 thiết bị chuẩn**:
  - Đầu vào: `DUST_PM25` (`AI1`), `CO2_SENSOR` (`AI2`), `TEMP_HUMIDITY` (`AI3` / `ONEWIRE:GPIO21/4`), `BUTTON` (`DI1`).
  - Đầu ra / Hiển thị: `LCD_1602` (`I2C:0x27`), `FAN` (`DO1`), `LED` (`DO2`), `BUZZER` (`DO3`).
- **Frontend**: Vanilla JS (ES Modules), Vite `^7.3.8`, Three.js `^0.187.0`, Blockly `^13.5.0` (renderer `zelos`).
- **Backend**: Node.js (`>=20`), Express `^4.21.2`, Embedded Aedes MQTT (`^0.51.3`), Server-Sent Events (`/api/devices/events`), Prisma ORM `^6.5.0`, PostgreSQL `18.6` (dữ liệu cụm lưu tại `server/data/pgdata/`, cấu hình Broker & Port MW lưu tại `server/data/middleware_config.json`).

---

## 2. Kiến trúc & Module trọng tâm

- **Web 1 — Trạm 3D, Kiến thức & Quản trị Phần cứng / Middleware**:
  - Routes chính: `/dioramas`, `/dioramas/:id`, `/dioramas/:id/view`, `/diorama-templates`, `/learning-topics`.
  - **Trung tâm Phần cứng & Middleware thống nhất ([`middlewareConsoleView.js`](src/dioramas/middlewareConsoleView.js))**: gộp `/middleware`, `/devices` và `/gateways` vào cùng 1 giao diện 3 mục gọn (`Broker & Port (1–8)`, `Thiết bị`, `Gateway`), đặt thẻ **Kết nối Broker MQTT** (có ô mật khẩu ẩn kèm nút con mắt kiểu Wi-Fi) ngay trên bảng Mapping Port 1–8; ẩn hoàn toàn tab/luồng MQTT kỹ thuật khỏi giao diện web. Chi tiết từng thiết bị/gateway vẫn truy cập tại `/devices/:id` và `/gateways/:id`.
  - **Lớp trung gian MQTT Thiết bị thật ([`companyAdapter.js`](server/src/mqtt/companyAdapter.js), [`bridge.js`](server/src/mqtt/bridge.js), [`middleware.js`](server/src/api/middleware.js))**: triển khai chuẩn **3 nhóm luồng rút gọn STT 1–3** (chi tiết tại [`docs/plans/mqtt_real_device_protocol.md`](docs/plans/mqtt_real_device_protocol.md)):
    - **STT 1 (`ESP32 → MW`)**: Gộp 8 kênh vào 1 gói JSON duy nhất trên `stem/device/{gwId}/state` (~102 B) tránh nghẽn Queue MW + LWT gọn `stem/device/{gwId}/notif` (`{"status":"online"|"offline"}`).
    - **STT 2 (`MW → ESP32 → MW`)**: Lệnh điều khiển gộp `stem/gateway/{gwId}/set` (nối thẳng vào thiết bị/DB thực tế) + ACK gọn 19 B trên `stem/device/{gwId}/ack` (`{"cid":"...","ok":1}`).
    - **STT 3 (`MW ↔ ESP32`)**: Gộp `scan` + `infor` dạng tuple `[port, name, topic, key]` trên `stem/gateway/{gwId}/infor` → `stem/device/{gwId}/infor` và cấu hình gộp trên `stem/gateway/{gwId}/config` → ACK `stem/device/{gwId}/config`.
  - [`templatesAndTopics.js`](src/dioramas/templatesAndTopics.js): trang mẫu sa bàn (8 thiết bị, không giá/nhà cung cấp/CSV) và trang 4 thẻ KHTN THCS (chiều cao mở đều nhau) kèm 4 câu trắc nghiệm tương tác.
- **Web 2 — Studio Mô phỏng & Lập trình (`/simulation`)**:
  - [`studioView.js`](src/simulation/studioView.js): bố cục 1 màn hình không cuộn trang (`100dvh`, thanh điều khiển topbar 46px + thanh biểu tượng dọc 76px gồm 5 mục `Đấu nối | Lập trình | Đồ thị | Tiêu chí | Kết quả` + ngăn kéo co giãn + khung 3D sạch không còn overlay HUD/camera nổi + thanh kéo môi trường phía dưới).
  - [`blocklyEditor.js`](src/simulation/blocklyEditor.js): khởi đầu vùng lập trình **trống** cho học sinh tự mày mò, có nút **`Code mẫu`** nạp bài mẫu và **`Xoá tất cả`** để làm lại; trình ghép khối Scratch 6 nhóm + validate `Nguy hại <= Cảnh báo` ngay trên khối + đồng bộ sang Python.
  - [`pythonEngine.js`](src/sim/pythonEngine.js), [`simWorker.js`](src/sim/simWorker.js), [`simClient.js`](src/sim/simClient.js): biên dịch Python sang JS chạy trong Web Worker cách ly, xuất khung hình `Float32Array` 60 Hz (`frameLayout.js`) và chấm 4 tiêu chí.
  - [`oscilloscope.js`](src/simulation/oscilloscope.js): đồ thị 4 kênh (Kênh 4 hai trục: trạng thái số `0/1` và Công suất `W`).
- **Đồ họa 3D, Chủ đề & Âm thanh dùng chung**:
  - [`station3d.js`](src/scene/station3d.js): `StationScene3D` dùng chung cho Web 1 & Web 2 (đồng bộ theme, hạt bụi/CO₂, easing quạt, LCD canvas, `.glb`).
  - [`theme.js`](src/theme.js): store Sáng/Tối toàn cục (`html[data-theme="light"|"dark"]`).
  - [`sirenAudio.js`](src/audio/sirenAudio.js) + [`siren.wav`](public/sounds/siren.wav): còi báo động nạp sẵn, bật/tắt tiếng & chỉnh âm lượng.

---

## 3. Quy ước UI/UX & Bảo toàn dữ liệu

- **Theme toàn cục**: Chỉ có 1 nút `#global-theme-toggle` trên topbar; đồng bộ toàn bộ CSS, trang Middleware, Blockly `zelos` Light/Dark, 3D và Đồ thị.
- **Tối giản cho học sinh THCS & Ẩn chi tiết giao thức**:
  - Không hiển thị luồng MQTT kỹ thuật, JSON gói gộp hay nhãn mô phỏng `Virtual ESP32` trên giao diện web quản lý phần cứng.
  - Tuyệt đối không đưa giá tiền, tên nhà cung cấp, xuất CSV hay thuật ngữ kỹ thuật cũ (`Serial Console`, `Bộ não ESP32`, `PCF8574`, `40 bit`) ra giao diện học sinh.
- **Bảo toàn dữ liệu (`.agents/rules/rule.md`)**:
  - **Không bao giờ** xóa hoặc reset `server/data/pgdata/`, `.env`, hoặc `server/uploads/`; giữ `prisma/seed.js` idempotent (`upsert`) và lưu `server/data/middleware_config.json` bền vững.
  - Cập nhật [`.agents/session_state.md`](.agents/session_state.md) và [`docs/rules/session_state.md`](docs/rules/session_state.md) sau mỗi cột mốc lớn.

---

## 4. Lệnh chạy & Kiểm thử (Windows PowerShell 5.1 — không dùng `&&`)

```powershell
# Khởi tạo / seed DB (nếu cần trên máy mới)
npm run db:generate; npm run db:migrate; npm run db:seed

# Phát triển (Express port 3001 + Vite HMR port 5173)
npm run dev

# Build & Kiểm thử toàn diện (Unit/API/MQTT/Middleware + E2E WebGL)
npm run build; if ($LASTEXITCODE -eq 0) { npm test }
npm run test:e2e
```
