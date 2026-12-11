# CLAUDE.md — Trạm Quan Trắc STEM (Scenario #11)

Tài liệu tóm tắt kiến trúc, luồng xử lý và các quy ước hiện hành cho các phiên làm việc tiếp theo trong repo `yootek_prj`.

---

## 1. Phạm vi & Ngăn xếp công nghệ

- **Kịch bản duy nhất**: **Kịch bản #11 (`c2-tram-quan-trac-moi-truong`)** cho học sinh THCS (*KHTN 6–9*), gồm **8 thiết bị chuẩn**:
  - Đầu vào: `DUST_PM25` (`AI1`), `CO2_SENSOR` (`AI2`), `TEMP_HUMIDITY` (`AI3` / `ONEWIRE:GPIO4`), `BUTTON` (`DI1`).
  - Đầu ra / Hiển thị: `LCD_1602` (`I2C:0x27`), `FAN` (`DO1`), `LED` (`DO2`), `BUZZER` (`DO3`).
- **Frontend**: Vanilla JS (ES Modules), Vite `^7.3.8`, Three.js `^0.187.0`, Blockly `^13.5.0` (renderer `zelos`).
- **Backend**: Node.js (`>=20`), Express `^4.21.2`, Embedded Aedes MQTT (`^0.51.3`), Server-Sent Events (`/api/devices/events`), Prisma ORM `^6.5.0`, PostgreSQL `18.6` (dữ liệu cụm lưu tại `server/data/pgdata/`).

---

## 2. Kiến trúc & Module trọng tâm

- **Web 1 — Quản lý & Sa bàn 3D trực tiếp**:
  - Routes: `/dioramas`, `/dioramas/:id`, `/dioramas/:id/view`, `/diorama-templates`, `/learning-topics`, `/gateways`, `/devices`.
  - Đồng bộ trạng thái thật/ảo qua Aedes MQTT (`stem/<mac>/...`) và SSE ([`client.js`](src/api/client.js)); kiểm tra xung đột cổng độc quyền (`AI/DI/DO`) trong [`ports.js`](server/src/services/ports.js).
  - [`templatesAndTopics.js`](src/dioramas/templatesAndTopics.js): trang mẫu sa bàn (8 thiết bị, không giá/nhà cung cấp/CSV) và trang 5 thẻ kiến thức STEM.
- **Web 2 — Studio Mô phỏng & Lập trình (`/simulation`)**:
  - [`studioView.js`](src/simulation/studioView.js): 3D trạm quan trắc + thanh kéo môi trường + bảng 4 tab (`Đấu nối | Lập trình | Đồ thị | Kết quả`).
  - [`blocklyEditor.js`](src/simulation/blocklyEditor.js): trình ghép khối Scratch 6 nhóm + validate `Nguy hại <= Cảnh báo` ngay trên khối + đồng bộ sang mã Python.
  - [`pythonEngine.js`](src/sim/pythonEngine.js), [`simWorker.js`](src/sim/simWorker.js), [`simClient.js`](src/sim/simClient.js): biên dịch Python sang JS chạy trong Web Worker cách ly, xuất khung hình `Float32Array` 60 Hz (`frameLayout.js`) và chấm 4 tiêu chí.
  - [`oscilloscope.js`](src/simulation/oscilloscope.js): đồ thị 4 kênh (Kênh 4 hai trục: trạng thái số `0/1` và Công suất `W`).
- **Đồ họa 3D, Chủ đề & Âm thanh dùng chung**:
  - [`station3d.js`](src/scene/station3d.js): `StationScene3D` dùng chung cho Web 1 & Web 2 (đồng bộ theme, hạt bụi/CO₂, easing quạt, LCD canvas, `.glb`).
  - [`theme.js`](src/theme.js): store Sáng/Tối toàn cục (`html[data-theme="light"|"dark"]`).
  - [`sirenAudio.js`](src/audio/sirenAudio.js) + [`siren.wav`](public/sounds/siren.wav): còi báo động nạp sẵn, bật/tắt tiếng & chỉnh âm lượng.

---

## 3. Luồng xử lý chính đã chốt

1. **Vòng lặp khép kín trong `/simulation` (không Test case)**:
   ```text
   Thanh kéo môi trường (env) -> Cảm biến -> Code (Blockly/Python trong Worker)
        ▲                                              │
        └──── Vật lý mô phỏng ◄──── Thiết bị ảo (Quạt/Đèn/Còi/LCD) + 3D + Console
   ```
   - Code **chỉ** đọc cảm biến (`doc_pm25`, `doc_co2`, `nhiet_do`, `do_am`, `doc_di(1)`, `get_time`) và điều khiển thiết bị (`quat`, `den_canh_bao`, `coi`, `man_hinh`, `cho`, `print`); tuyệt đối **không** cho ghi thẳng vào thanh kéo.
   - Khi Quạt bật (`DO1=1`), vật lý hút PM2.5/CO₂/nhiệt độ giảm mượt (hiển thị `↓ đang giảm`, đồng bộ DOM thanh kéo ~20 Hz); khi Quạt tắt hoặc dừng, giá trị giữ nguyên.
   - Kéo thanh trượt khi đang chạy sẽ tạm khóa vật lý trên đại lượng đó để không giằng co với người dùng.
2. **Một `runStatus` & Một đồng hồ mô phỏng**:
   - Hai nút **Chạy/Dừng** (panel trái `[data-testid="run-sim-btn"]` và thanh code phải `[data-testid="ide-run-toggle-btn"]`) dùng chung `runStatus` (`idle | running | paused | error`) và tốc độ `0.5× / 1× / 2× / 5× / Tức thì`.
   - Bấm **Dừng**: ngắt Worker ngay (dừng cả `while True:`), tắt hết Quạt/Đèn/Còi về `TẮT`, **giữ nguyên** chỉ số môi trường hiện tại và ghi `Đã dừng` vào Console.
   - Nút **Đặt lại** đưa môi trường về mặc định (`38.5 / 520 / 27.8 / 64`); các nút tình huống chuyển động mượt ~450 ms.
   - Sửa Blockly/Python khi **đang chạy** sẽ hot-reload Worker với môi trường hiện tại; sửa khi **đứng yên** không bật thiết bị.
3. **Ngăn kéo Console dùng chung Khối & Python**:
   - Đã xóa bỏ `codeTester.js`, tab `KIỂM THỬ`, `Tác động 3D`, chip `4/4` và banner `Code vừa thay đổi`.
   - Ngăn Console dưới vùng code mặc định thu gọn 1 dòng (`Console · 0 mục`), tự mở khi có lỗi, giữ tối đa 500 dòng theo tem thời gian `[t]`: `print()`, sự kiện **chỉ khi thiết bị đổi trạng thái**, cảnh báo quạt bật/tắt `>= 6` lần trong 10 giây, trạng thái hệ thống, và lỗi tiếng Việt kèm `Dòng X` (bấm vào nhảy tới đúng dòng Python / khối Blockly).
4. **Chấm điểm `Nộp bài` (`submitProgram`)**:
   - Chạy code hiện tại qua kịch bản 60 giây chuẩn (`envMode: "auto"`), chấm 4 mục tiêu từ hành vi quan sát được, đổ dữ liệu sang 4 kênh **Đồ thị** + `Nhật ký chương trình`, và lưu `ScenarioRun` vào PostgreSQL.
5. **Cơ chế dừng của Quạt trong bài mẫu (`scenario11.js`)**:
   - Dùng ngưỡng trễ (hysteresis): bật Quạt & Đèn khi `pm25 > 100 or co2 > 1000 or t > 32`, giữ chạy qua vùng đệm và chỉ tắt cả hai khi đồng thời `pm25 < 80 and co2 < 850 and t < 30`.

---

## 4. Quy ước UI/UX, Độ tương phản & Bảo toàn dữ liệu

- **Theme toàn cục**: Chỉ có 1 nút `#global-theme-toggle` trên topbar (không có dropdown theme riêng trong IDE); đồng bộ toàn bộ CSS, Blockly `zelos` Light/Dark, 3D và Đồ thị.
- **Độ tương phản 3D ([`station3d.js`](src/scene/station3d.js))**:
  - Đế bàn màu xám đá đậm (`#475569` Sáng / `#1e293b` Tối), nền studio (`#b8cadc` Sáng / `#0f172a` Tối), sprite hạt tròn co giãn theo `PM2.5`/`CO₂` và bảng màu riêng cho Sáng/Tối; cánh quạt tăng/giảm tốc mượt (`fanVelocity`).
- **Tối giản giao diện cho học sinh THCS**:
  - `/dioramas`: bỏ thanh lộ trình 5 bước (`.journey-strip`).
  - `/learning-topics`: bỏ phụ đề, bỏ `Cấu tạo và kết nối` và `Hãy tưởng tượng!`, chỉ giữ `Các bộ phận cần nhận biết`; dùng `.topic-cards-grid { align-items: start }` + `.topic-card-main` (`min-height: 215px` desktop) để nút **Xem chi tiết / Thu gọn** thẳng hàng và mở 1 thẻ không kéo giãn các thẻ khác.
  - `/simulation`: không dùng nút `Bài mẫu`, `Mở rộng`, `Tự nhập số`, `Kịch bản 60s`, `Ngẫu nhiên`; cột `Quạt / Đèn / Còi` (`#hud-do`) hiển thị chip màu `BẬT` / `TẮT`; tab **Đấu nối** hiện tóm tắt 2 cột đơn giản và gom sơ đồ chân ESP32 vào `<details>` thu gọn mặc định; `Blockly` tự `fitWorkspace()` khi khung co giãn (đóng/mở Console).
- **Thuật ngữ & Phạm vi**: Tuyệt đối không đưa giá tiền, tên nhà cung cấp, xuất CSV, tên thương hiệu bên thứ ba hay thuật ngữ kỹ thuật cũ (`Serial Console`, `Bộ não ESP32`, `Nguyên lý hoạt động`, `PCF8574`, `40 bit`) ra giao diện/tài liệu.
- **Bảo toàn dữ liệu (`.agents/rules/rule.md`)**:
  - **Không bao giờ** xóa hoặc reset `server/data/pgdata/`, `.env`, hoặc `server/uploads/`; giữ `prisma/seed.js` idempotent (`upsert`).
  - Cập nhật [`.agents/session_state.md`](.agents/session_state.md) và [`docs/rules/session_state.md`](docs/rules/session_state.md) sau mỗi cột mốc lớn.

---

## 5. Lệnh chạy & Kiểm thử (Windows PowerShell 5.1 — không dùng `&&`)

```powershell
# Khởi tạo / seed DB (nếu cần trên máy mới)
npm run db:generate; npm run db:migrate; npm run db:seed

# Phát triển (Express port 3001 + Vite HMR port 5173)
npm run dev

# Build & Kiểm thử toàn diện (5/5 test files = 20 tests, E2E WebGL, Benchmark 30 học sinh)
npm run build; if ($LASTEXITCODE -eq 0) { npm test }
npm run test:e2e
npm run test:bench
```
