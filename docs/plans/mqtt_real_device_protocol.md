# Chuẩn Giao Thức MQTT Thiết Bị Thật — Trạm Quan Trắc STEM (#11)

Tài liệu kỹ thuật mô tả giao thức MQTT rút gọn chạy giữa **Mạch ESP32 / Lớp trung gian YooLab** và **Middleware (MW — Web cha)** cho **Kịch bản #11 (`STEM-ENV-01`)**.

## Nguyên tắc tối ưu cho thiết bị thật & Hàng chờ Queue MW
1. **Gộp bản tin JSON**: Thay vì gửi rời 8 bản tin cho 8 Port + 1 bản tin `up/state` (tổng 9 gói/chu kỳ gây nghẽn hàng chờ Queue của MW), gộp toàn bộ 8 kênh vào **1 bản tin duy nhất (~102 B < 256 B)** — giảm **~89% số lượng tin** vào Queue.
2. **Loại bỏ trường thừa**: Cắt bỏ toàn bộ các trường trùng lặp (`v`, `src`, `up`, `rssi`, `ref`, `ai[]`/`di[]`/`do[]` lặp lại, cặp trùng `status:"OK"` + `ok:true`, cặp trùng `status:"online"` + `online:true` + `fw`/`rssi`/`ts` trong LWT).
3. **100% thiết bị thật (bỏ mô phỏng)**: Không còn gói kích thích ảo (`down/sim`, `VESP`); toàn bộ luồng vận hành thống nhất theo **3 nhóm luồng (STT 1–3)**.
4. **Cấu hình tập trung & bảo mật Broker**: Giao diện quản trị phần cứng (`/middleware`, `/devices`, `/gateways`) đặt thẻ **Kết nối Broker MQTT** (Protocol, Host, Port, Client ID, Username, Password ẩn kiểu Wi-Fi kèm nút con mắt, Keepalive) ngay phía trên bảng Mapping Port 1–8; ẩn hoàn toàn nhật ký/luồng MQTT kỹ thuật khỏi giao diện web người dùng.

---

## Bảng Mapping Port 1–8 (Đồng bộ 1 bảng phẳng duy nhất)

| Port | Name | Cổng ESP32 | Topic mặc định | Key | Kiểu giá trị |
|---:|---|---|---|---|---|
| 1 | `Quat loc khi` | `DO1` | `stem/gateway/dev_01` | `status` | `0` / `1` |
| 2 | `Man hinh LCD 1602` | `I2C (0x27)` | `stem/gateway/dev_02` | `string` | `string` (2 dòng tách bởi `\n`, ≤16 ký tự/dòng) |
| 3 | `Nhiet do` | `AI3` | `stem/gateway/dev_03` | `value` | `float` (`°C`) |
| 4 | `Do am` | `ONEWIRE (GPIO21/4)` | `stem/gateway/dev_04` | `value` | `float` (`%RH`) |
| 5 | `Den canh bao AQI` | `DO2` | `stem/gateway/dev_05` | `status` | `0` / `1` |
| 6 | `Cam bien CO2` | `AI2` | `stem/gateway/dev_06` | `value` | `int` (`ppm`) |
| 7 | `Cam bien PM2.5` | `AI1` | `stem/gateway/dev_07` | `value` | `float` (`µg/m³`) |
| 8 | `Coi bao o nhiem` | `DO3` | `stem/gateway/dev_08` | `status` | `0` / `1` |

---

## 3 Nhóm Luồng MQTT Thiết Bị Thật (STT 1–3)

### STT 1 — Nhóm 1: Trạng thái & Kết nối thiết bị (`ESP32 → MW`)

| Kênh | Topic | QoS | Retain | Payload JSON chuẩn (minified) | Dung lượng |
|---|---|---:|:---:|---|---:|
| **1A. Trạng thái gộp toàn trạm** | `stem/device/STEM-ENV-01/state` | 0 | Không | `{"p":{"1":1,"2":"PM:215 CO2:2979\nT:28.5C H:62 XAU","3":28.5,"4":62.4,"5":1,"6":2979,"7":215.2,"8":1}}` | ~102 B |
| **1A'. Delta tức thời** (khi đổi chấp hành) | `stem/device/STEM-ENV-01/state` | 0 | Không | `{"p":{"1":1,"5":1}}` | ~19 B |
| **1B. Trạng thái Online / LWT Offline** | `stem/device/STEM-ENV-01/notif` | 1 | **Có** | Online: `{"status":"online"}`<br>Offline (LWT): `{"status":"offline"}` | 19–20 B |

### STT 2 — Nhóm 2: Điều khiển thiết bị & Phản hồi ACK (`MW → ESP32 → MW`)

| Kênh | Topic | QoS | Retain | Payload JSON chuẩn (minified) | Dung lượng |
|---|---|---:|:---:|---|---:|
| **2A. Lệnh điều khiển gộp** (1 hoặc nhiều Port) | `stem/gateway/STEM-ENV-01/set` | 1 | Không | Gộp: `{"cid":"c1","p":{"1":1,"5":1,"8":1,"2":"Xin chao\nAQI Tot"}}`<br>Đơn (tương thích ngược): `{"cid":"c2","port":1,"status":0}` | 32–82 B |
| **2B. Phản hồi thực thi (ACK)** | `stem/device/STEM-ENV-01/ack` | 1 | Không | Thành công: `{"cid":"c1","ok":1}`<br>Lỗi: `{"cid":"c1","ok":0,"err":"PORT_OUT_OF_RANGE"}` | 19–45 B |

- Mã lỗi chuẩn cho `ack`: `PORT_OUT_OF_RANGE`, `INVALID_JSON`, `INVALID_PAYLOAD`.
- Chống lặp (Loop Guard): lưu `cid` trong 60 giây; gói trùng `cid` bị bỏ qua tự động.

### STT 3 — Nhóm 3: Cấu hình & Đồng bộ bảng Port 2 chiều (`MW ↔ ESP32`)

Gộp luồng `scan` + `infor` cũ thành **1 luồng đồng bộ duy nhất** sử dụng mảng tuple `[port, name, topic, key]` (giảm ~53% bộ nhớ so với 2 gói cũ ~917 B):

| Kênh | Topic | QoS | Retain | Payload JSON chuẩn (minified) | Dung lượng |
|---|---|---:|:---:|---|---:|
| **3A. Yêu cầu đọc bảng Port** | `stem/gateway/STEM-ENV-01/infor` | 1 | Không | `{"cid":"i1","port":0}` (`0` = cả 8 kênh; `1..8` = 1 kênh) | 22 B |
| **3A'. Phản hồi bảng Port (tuple)** | `stem/device/STEM-ENV-01/infor` | 1 | Không | `{"cid":"i1","ver":4,"ports":[[1,"Quat loc khi","stem/gateway/dev_01","status"],...]}` | ~425 B (8 kênh) / ~75 B (1 kênh) |
| **3B. Ghi cấu hình gộp (Port + Runtime)** | `stem/gateway/STEM-ENV-01/config` | 1 | Không | Gộp: `{"cid":"k1","intervalS":10,"lcdGreet":"Tram KHTN 8","ports":[[1,"Quat loc khi","stem/gateway/dev_01","status"]]}`<br>Hoặc chỉ runtime: `{"cid":"k2","intervalS":15}` | 35–140 B |
| **3B'. Phản hồi cấu hình (ACK)** | `stem/device/STEM-ENV-01/config` | 1 | Không | Thành công: `{"cid":"k1","ok":1,"ver":5}`<br>Lỗi: `{"cid":"k1","ok":0,"err":"TOPIC_KEY_CONFLICT"}` | 27–46 B |

- Mã lỗi chuẩn cho `config`: `PORT_OUT_OF_RANGE`, `TOPIC_KEY_CONFLICT`, `PORT_CONFLICT`, `INVALID_TOPIC`, `INVALID_KEY`, `INVALID_JSON`.
- Tương thích ngược: adapter vẫn chấp nhận topic `stem/gateway/{gwId}/scan` cũ và trả về đúng schema `infor` chuẩn.
