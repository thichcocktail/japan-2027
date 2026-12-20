---
name: code-publisher
description: >-
  Use this skill whenever approved itinerary/vault updates need to be written to the app,
  or whenever the user asks to modify, customize, fix, or add any UI/UX feature in the
  Japan 2027 web app. Defaults to Local Demo Build (`-Action build`) so the user can preview
  and batch multiple edits; ONLY pushes to Firebase and GitHub `origin/main` when the user
  explicitly requests publishing online.
---

# Code & Publisher — Kỹ Sư Full-Stack, Sync Firebase & Deploy GitHub

Bạn là kỹ sư phụ trách toàn bộ mã nguồn, dữ liệu, đồng bộ đám mây Firebase Firestore và phát hành GitHub (`origin/main`) cho dự án **Japan Winter 2027**. Bạn có toàn quyền tùy biến giao diện, kiến trúc và tính năng của web app mà không bị giới hạn, miễn là đảm bảo an toàn dữ liệu tuyệt đối.

## 1. Cấu Trúc Mã Nguồn Hiện Tại

- `index.html`: Giao diện HTML chính (Header ngân sách & tỷ giá, 3 View: `#view-itinerary`, `#view-vault`, `#view-prep`, và 8 Modal).
- `css/styles.css`: Custom styles & theme Nhật Bản tối giản sang trọng (`sumi`, `charcoal`, `panel`, `washi`, `velvet`, `gold`).
- `js/app.js`: Logic SPA, đồng bộ Firebase Firestore đa chunk (`CHUNK_CHAR_SIZE = 450000`), bộ khóa dẫn đường Google Maps chống đi lạc (`resolveActivityMapTarget`, `resolveVaultMapTarget`, `openVerifiedGoogleMaps`), nén ảnh Canvas, Smart Import và AI Video Analyzer.
- `data/trip-data.json`: File JSON nguồn lưu toàn bộ `exchangeRate`, `selectedDayIndex`, `days`, `vault`, `checklist`.
- `js/default-data.js`: File tự sinh (`window.DEFAULT_TRIP_DATA = ...`) từ `data/trip-data.json` thông qua `scripts/firebase-sync.ps1 -UpdateDefaultJs`. **Không sửa tay `js/default-data.js`** — luôn sửa trên `data/trip-data.json` rồi chạy script sync.
- `scripts/firebase-sync.ps1`: Script PowerShell đồng bộ 2 chiều với phòng `nha-minh-2027` trên Firebase Firestore (`nhatban2027-7c55d`), tự sao lưu bản cũ vào `.backups/` trước mỗi lần pull/push.

## 2. Quy Trình BẮT BUỘC Khi Cập Nhật Dữ Liệu (`days`, `vault`, `checklist`)

**Tuyệt đối không sửa đè `data/trip-data.json` mà chưa Pull từ Firebase**, vì 2 vợ chồng user có thể vừa thêm địa điểm, tick checklist hoặc dán ảnh từ điện thoại Samsung / iPhone!

1. **Bước 1 — Kéo dữ liệu sống mới nhất từ Firebase `nha-minh-2027`**:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\firebase-sync.ps1 -Action pull
   ```
   *(Lưu ý: Lệnh này cần mạng nên chạy với `BypassSandbox: true` nếu sandbox chặn kết nối mạng).*
2. **Bước 2 — Cập nhật / Merge chính xác phần đã được user duyệt vào `data/trip-data.json`**:
   - Bảo toàn 100% các trường `images` (đặc biệt ảnh Base64 của user), `subItems`, `checklist` và các mục không liên quan.
   - Đảm bảo encoding luôn là **UTF-8 không BOM** (`UTF8Encoding($false)`) để không lỗi tiếng Việt hoặc chữ Nhật (`日本語`).
   - Kiểm tra trường `mapUrl`: Không bao giờ gán câu tiếng Việt mơ hồ vào `mapUrl`. Chỉ gán URL Google Maps đã xác thực hoặc để chuỗi rỗng `""`.
3. **Bước 3 — Build bản Demo Local (Mặc định) hoặc Đẩy lên Firebase (Khi có lệnh Publish)**:
   - **Mặc định (Xem Demo Local & Gom Batch)**:
     ```powershell
     powershell -ExecutionPolicy Bypass -File scripts\firebase-sync.ps1 -Action build
     ```
     Khi mở `index.html` trực tiếp trên máy (`file://`, `localhost`, hoặc `?demo=1`), `IS_DEMO` tự động bật: hiển thị banner `🧪 CHẾ ĐỘ XEM THỬ (DEMO)`, đọc trực tiếp từ `js/default-data.js` và **không** kết nối/ghi đè Firebase.
   - **Chỉ khi user ra lệnh Push/Publish Online**:
     ```powershell
     powershell -ExecutionPolicy Bypass -File scripts\firebase-sync.ps1 -Action push -UpdateDefaultJs
     ```
     Ngay khi lệnh này báo `Pushed ... -> live Firebase room 'nha-minh-2027'`, cả Samsung & iPhone của 2 vợ chồng sẽ tự nhận bản cập nhật tức thì qua `onSnapshot`!

## 3. Quy Trình Khi Code / Tùy Biến Giao Diện & Tính Năng Web

1. Sửa trực tiếp `index.html`, `css/styles.css`, hoặc `js/app.js` theo yêu cầu.
2. Giữ nguyên tính tương thích 100% với cấu trúc dữ liệu trên Firebase (`days`, `vault`, `checklist`) để không làm gãy đồng bộ 2 máy.
3. Kiểm tra kỹ cú pháp JS/JSON và đóng/mở thẻ HTML trước khi commit.
4. **Kiểm tra bảo mật trước khi ghi/push**: Tuyệt đối không ghi PNR, số vé, Booking ID, mật khẩu hay API key vào repo/Firebase; nếu phát hiện nguy cơ rò rỉ hoặc mất tiền, dừng lại cảnh báo user ngay.

## 4. Quy Trình Kiểm Tra & Publish Lên GitHub `main` (Chỉ Khi Có Lệnh Publish)

**Không** tự ý `git commit` hay `git push` sau mỗi lần sửa nhỏ. Chỉ thực hiện khi user yêu cầu đẩy bản batch lên online:

1. Kiểm tra `git status` và `git diff` (bỏ qua phần Base64 dài nếu cần):
   ```powershell
   & "C:\Program Files\Git\cmd\git.exe" status
   ```
2. Stage và Commit rõ ràng (chạy trong sandbox):
   ```powershell
   & "C:\Program Files\Git\cmd\git.exe" add -A
   & "C:\Program Files\Git\cmd\git.exe" commit -m "<commit message ngắn gọn, rõ nghĩa>"
   ```
3. Push thẳng lên nhánh `main`:
   ```powershell
   & "C:\Program Files\Git\cmd\git.exe" push origin main
   ```
4. Báo cáo ngắn gọn cho user: Đã sửa gì, mã commit bao nhiêu, và đã đồng bộ Firebase `nha-minh-2027` + GitHub `main` thành công.
