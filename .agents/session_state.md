# Trạng Thái Phiên Làm Việc

- **Cập nhật lần cuối**: 2026-12-11 11:43 (+07:00)
- **Giai đoạn hiện tại**: **Hoàn thiện gộp khối điều khiển mô phỏng thành 1 khối đồng màu thống nhất (`.studio-control-deck`) và thu gọn nút `Đổi trang LCD` / cụm `Âm còi` trên `/simulation` ([`studioView.js`](../src/simulation/studioView.js), [`style.css`](../src/style.css))**.

## Các quyết định đã chốt
1. **Phạm vi kịch bản duy nhất**: **Kịch bản #11 (`c2-tram-quan-trac-moi-truong` — Trạm quan trắc môi trường)**, THCS *KHTN 6–9; Giáo dục địa phương*, gồm **8 thiết bị** (`DUST_PM25` `AI1`, `CO2_SENSOR` `AI2`, `TEMP_HUMIDITY` `AI3`/`ONEWIRE GPIO4`, `BUTTON` `DI1`, `LCD_1602` `I2C 0x27`, `FAN` `DO1`, `LED` `DO2`, `BUZZER` `DO3`).
2. **Database Backend**: **PostgreSQL 18.6 + Prisma ORM** (cấu hình qua `.env`), cụm PostgreSQL cục bộ được quản lý tự động bởi [`postgresServer.js`](../server/src/db/postgresServer.js) với thư mục dữ liệu bền vững `server/data/pgdata/`.
3. **Frontend Stack**: Vanilla JS ES Modules + Three.js (`^0.187.0`) + Blockly (`^13.5.0`, renderer `zelos`) + Vite (`^7.3.8`).
4. **Xóa hoàn toàn Test case & Nộp bài theo sự kiện quan sát được**:
   - Đã xóa `src/sim/codeTester.js`, tab `KIỂM THỬ`, `Tác động 3D`, chip `4/4`, banner `Code vừa thay đổi`, và logic chạy test case.
   - `Nộp bài` chấm 4 nhiệm vụ thực hành trực tiếp từ hành vi quan sát được trong mô phỏng (`runStudentProgram`), log kết quả vào Console và lưu `ScenarioRun` vào PostgreSQL.
5. **Vòng lặp khép kín & Một `runStatus` chung ([`studioView.js`](../src/simulation/studioView.js), [`pythonEngine.js`](../src/sim/pythonEngine.js))**:
   - Hai nút Chạy/Dừng (`[data-testid="run-sim-btn"]` ở panel mô phỏng và `[data-testid="ide-run-toggle-btn"]` ở panel code) điều khiển chung một trạng thái `runStatus` (`idle | running | paused | error`) và một đồng hồ mô phỏng (`t`, tốc độ `0.5× / 1× / 2× / 5× / Tức thì`).
   - Code chỉ đọc cảm biến và điều khiển thiết bị ảo (`quat`, `den_canh_bao`, `coi`, `man_hinh`, `print`), tuyệt đối không cho ghi thẳng vào thanh kéo. Khi Quạt bật, vật lý đẩy thanh kéo PM2.5/CO₂/Nhiệt độ trôi xuống mượt với nhãn `↓ đang giảm` (DOM cập nhật ~20 Hz); khi Quạt tắt hoặc dừng, giá trị giữ nguyên.
   - Kéo thanh kéo trong lúc đang chạy hoặc khi ở `Kịch bản 60s` sẽ tự giữ giá trị đang kéo (không giằng co) và chuyển sang `Tự nhập số`. Có nút `Đặt lại` và chuyển động mượt ~0,45s cho các nút mẫu.
   - Mô hình 3D [`station3d.js`](../src/scene/station3d.js) cập nhật quạt quay tăng tốc/giảm dần mượt (`fanVelocity` easing), HUD dùng chip `BẬT / TẮT` có màu.
6. **Ngăn kéo Console chung cho Khối & Python**:
   - Đặt dưới vùng code trong `.ide-shell` với thanh chuyển `[ Khối | Python ]`, mặc định thu gọn còn 1 dòng (`Console · 0 mục` / `X mục mới`), mở ra ~190px (tối đa 500 dòng), có nút `Xoá`, tự mở khi gặp lỗi.
   - Ghi nhận: `print()` (chữ chính), sự kiện đổi trạng thái thiết bị (xanh), cảnh báo quạt bật/tắt `>= 6` lần trong 10 giây (vàng hổ phách), thông tin hệ thống (`Chương trình bắt đầu`, `Đã dừng`, `Tạm dừng`, `Tiếp tục`), và lỗi tiếng Việt kèm số dòng (đỏ, bấm vào nhảy thẳng tới dòng Python hoặc khối Blockly lỗi).

- **Ngăn kéo Console chung cho Khối & Python** (`.ide-shell`) và **Khối điều khiển mô phỏng thống nhất** (`.studio-control-deck`, `[data-testid="studio-control-deck"]`):
   - Thanh điều khiển chạy thử & tiến trình mô phỏng (`#studio-scrubber-wrap`), cụm LCD 1602 + 3 ô thông số đo (`Bụi mịn`, `Khí CO₂`, `Nhiệt / Ẩm`) + dải trạng thái thiết bị nằm ngang (`Quạt / Đèn / Còi` + `Thời gian`), và khu vực `"Thử thay đổi môi trường"` (lưới ma trận 2×2 thanh kéo liền mạch) dùng chung một màu nền thống nhất (`var(--surface)`), phân tách bằng đường kẻ mảnh (`var(--border)`), đồng thời thu gọn 2 nút phụ `Đổi trang LCD` và `Âm còi` (`32px`, thanh trượt `58px`) giúp vừa gọn trên 1 hàng ở `1280px`.

## Kết quả kiểm thử đã xác nhận
- `npm run build`: thành công (`5.81s`, `40` module, `0` lỗi).
- `npm test`: `5/5` file test, `20/20` test case đạt (`phase1`–`phase6`, bao gồm 7 tests trong [`phase6.sim.test.js`](../server/tests/phase6.sim.test.js)).
- `npm run test:e2e`: `ALL PHASE 6 E2E CHECKS PASSED!` (0 `pageerror`, xác nhận đồng bộ 2 nút Chạy/Dừng, chip `BẬT`/`TẮT`, Console drawer, sửa Blockly `100 -> 50`, `Đặt lại`, dừng vòng lặp vô hạn, `Nộp bài` 100/100, và restart persistence).
- Kiểm tra giao diện thực tế (Playwright Chromium): `Overflow=0px`, không cắt chữ ở mọi màn hình `1440×900`, `1280×800` và `390×844` (Sáng & Tối), thanh công cụ trên `1280×800` và 3 chip thiết bị đều nằm gọn trên 1 hàng ngang.
- `npm run test:bench`: `ALL HYPOTHESES & REAL-WORLD PERFORMANCE BUDGETS PASSED!` (`H1`–`H10`, `24/24` mẫu trường học, `30` học sinh đồng thời, Desktop & Mobile `Overflow=0px` ở phiên bản kiểm tra benchmark trước đó).

## Hướng dẫn khởi chạy ứng dụng
- **Chế độ phát triển (Backend + Vite HMR)**: `npm run dev` (mở `http://localhost:5173/dioramas` hoặc `http://localhost:5173/simulation`).
- **Chế độ sản phẩm thống nhất (Express phục vụ cả API/MQTT/SSE và `dist/`)**: `npm run build && npm run server` (mở `http://localhost:3001/dioramas` hoặc `http://localhost:3001/simulation`).
