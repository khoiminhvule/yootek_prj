---
trigger: always_on
description: Quy tắc bảo toàn dữ liệu công việc, tiến độ phiên làm việc và khôi phục trạng thái sau khi hệ thống khởi động lại.
---

# Quy Tắc Bảo Toàn Dữ Liệu & Khôi Phục Phiên Làm Việc (`rule.md`)

Mục tiêu: Đảm bảo mọi dữ liệu công việc, quyết định kiến trúc, tiến độ thực hiện và dữ liệu runtime trong dự án **không bao giờ bị mất** khi hệ thống, server, hoặc phiên làm việc (session) khởi động lại.

---

## 1. Giao Thức Khôi Phục Khi Khởi Động Lại (Startup / Restart Recovery)

Mỗi khi bắt đầu phiên làm việc mới, tiếp tục sau khi compact context, hoặc nhận được thông báo hệ thống vừa khởi động lại (`server restart`):

1. **Đọc trạng thái phiên trước ngay lập tức**:
   - Kiểm tra và đọc file trạng thái lưu trữ tại `.agents/session_state.md` (nếu đã tồn tại).
   - Kiểm tra các file kế hoạch / đặc tả hiện có trong workspace và thư mục artifacts (ví dụ: `docs/plans/implementation_plan.md`, `docs/plans/backend_architecture_spec.md`, `docs/plans/bug_audit_and_fix_plan.md`).
2. **Kiểm tra tiến trình & subagent**:
   - Nếu đang có tác vụ nền hoặc subagent bị dừng do restart, kiểm tra lại trạng thái qua `manage_task` / `manage_subagents` trước khi quyết định chạy lại hay tiếp tục.
3. **Không bao giờ xóa hoặc ghi đè dữ liệu cũ khi khởi động**:
   - Tuyệt đối không chạy lệnh reset database (`prisma migrate reset`, xóa `*.db`, xóa `uploads/`) trừ khi có yêu cầu xác nhận rõ ràng từ người dùng.

---

## 2. Quy Tắc Ghi Nhận Trạng Thái Liên Tục (Continuous Checkpointing)

Để tránh mất ngữ cảnh khi sập nguồn hoặc restart đột ngột:

1. **Cập nhật `.agents/session_state.md` sau mỗi cột mốc quan trọng**:
   - Khi hoàn thành một giai đoạn (Phase), chốt một quyết định thiết kế, hoặc tạo/cập nhật tài liệu đặc tả.
   - Khi người dùng đưa ra yêu cầu mới hoặc phê duyệt kế hoạch.
2. **Nội dung bắt buộc trong `.agents/session_state.md`**:
   - **Thời gian cập nhật cuối** và **Giai đoạn hiện tại** (ví dụ: Planning, Phase 1 DB, Phase 2 Services...).
   - **Các quyết định đã chốt** (không hỏi lại hoặc tự ý thay đổi nếu chưa được đồng ý).
   - **Danh sách tài liệu & file quan trọng** (kèm đường dẫn đầy đủ).
   - **Công việc đã xong** và **Bước tiếp theo cần làm**.

---

## 3. Bảo Toàn Dữ Liệu Ứng Dụng & Database

Khi triển khai và vận hành hệ thống IoT (`server/` & `src/`):

1. **Lưu trữ bền vững trên đĩa (Persistent Storage)**:
   - Database PostgreSQL (`DATABASE_URL` lưu tại `.env`, dữ liệu cụm lưu tại `server/data/pgdata/`) và các file upload (`.glb`, hình ảnh) phải đặt trong thư mục cố định của dự án (`server/data/`, `server/uploads/`), không lưu vào thư mục tạm (`/tmp`).
2. **Seed dữ liệu an toàn (Idempotent Seeding)**:
   - Script `prisma db seed` bắt buộc dùng `upsert` hoặc kiểm tra tồn tại trước khi chèn, đảm bảo khi server khởi động lại không làm mất dữ liệu Sa bàn / Thiết bị / Kịch bản mà người dùng đã tạo.
3. **Khôi phục kết nối MQTT / Thiết bị ảo**:
   - Khi server khởi động lại, các Virtual ESP32 Gateway phải tự động kết nối lại broker, giữ nguyên mapping cổng (`PortAssignment`) và trạng thái thiết bị đã lưu trong PostgreSQL.
