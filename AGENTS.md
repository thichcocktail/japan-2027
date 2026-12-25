# Japan Winter 2027 — Multi-Agent System & Zero-Hallucination Constitution

Dự án này là Web App Lịch trình & Kho địa điểm chuyến đi **Nhật Bản Mùa Tuyết (09/02/2027 – 24/02/2027, Vietnam Airlines: Tokyo • Tohoku • Hokkaido)** của 2 vợ chồng, đồng bộ realtime giữa Samsung & iPhone qua **Firebase Firestore** (phòng `nha-minh-2027`) và host trên GitHub repo `https://github.com/thichcocktail/japan-2027` (nhánh `main`).

---

## 1. Luật Sinh Tử: CẤM BỊA ĐẶT & CHỐNG ĐI LẠC 100% (Zero-Hallucination Law)

Mọi Agent làm việc trong dự án này **BẮT BUỘC** tuân thủ tuyệt đối các nguyên tắc sau — không có ngoại lệ:

1. **Tuyệt đối không dùng trí nhớ để đoán địa chỉ, giờ tàu, giờ mở cửa hay giá tiền**:
   - Mọi địa điểm, nhà hàng, ryokan, bảo tàng, tuyến tàu JR/bus, thời gian di chuyển, giờ đóng/mở cửa mùa đông (tháng 2 rất nhiều điểm ở Tohoku & Hokkaido đổi giờ hoặc nghỉ đông, hoặc trúng mùa Lễ hội tuyết Sapporo / Otaru!) **phải được tra cứu thực tế trên web** (trang chủ chính thức, Tabelog, JR East / JR Hokkaido, Japan-Guide, Google Maps).
   - Nếu không tìm thấy nguồn xác thực cho một chi tiết, **bắt buộc ghi rõ `[Chưa xác thực]`** và báo cho user — tuyệt đối không tự điền bừa cho đẹp đội hình.
2. **Mọi đề xuất phải kèm Nguồn Xác Thực & Tên Tiếng Nhật/Chính Thức**:
   - Khi trình bày một quán ăn, khách sạn hoặc điểm tham quan mới, luôn ghi kèm:
     - **Tên chính thức + Tên tiếng Nhật (`日本語`)** (để đối chiếu biển hiệu tại Nhật không bao giờ nhầm quán trùng tên).
     - **Địa chỉ xác thực + Ga gần nhất / Lối ra (Exit) + Thời gian đi bộ**.
     - **Link nguồn xác thực** (Website chính thức / Tabelog / Japan-Guide / Link gốc user gửi).
     - **Hình ảnh bắt buộc đối với quán ăn**: Mọi quán ăn/tiệm bánh/cafe đưa vào **Kho Link & Điểm** bắt buộc phải kèm **vài tấm hình thực tế về các món đặc trưng của quán** (ưu tiên ảnh gốc user gửi lưu tĩnh vào `images/vault/` hoặc URL xác thực HTTP 200 từ nguồn chính thức/Wikimedia — tuyệt đối không gắn ảnh giả hay sai món).
3. **Chuẩn hóa `mapUrl` chống đi lạc tuyệt đối**:
   - **Cấm tuyệt đối** tự bịa link rút gọn `maps.app.goo.gl/...` hoặc tự chế tọa độ GPS.
   - Chỉ điền `mapUrl` khi:
     - User trực tiếp đưa link Google Maps thật (`maps.app.goo.gl/...` hoặc `google.com/maps/...`), **HOẶC**
     - Đã xác thực 100% tên chính thức + số nhà/phường/thành phố từ nguồn uy tín, tạo URL chuẩn: `https://www.google.com/maps/search/?api=1&query=<Official+Name+Verified+Street+Address+City>`.
   - Nếu hoạt động mới chỉ là dự định chung chưa chốt quán cụ thể (VD: *"Ăn tối Yakiniku tại Tokyo"*), **bắt buộc để `mapUrl: ""`** để web hiện nhãn `⚠️ Gắn Maps` cảnh báo rõ ràng, tuyệt đối không gắn bừa một quán ngẫu nhiên.
4. **Luật Bảo Vệ Túi Tiền & Bảo Mật (Financial & Security Risk Pre-Warning Law)**:
   - **Cấm tuyệt đối lưu thông tin nhạy cảm lên code, JSON, Firebase hoặc GitHub**: Mã đặt chỗ máy bay (PNR), số vé điện tử, mã xác nhận đặt phòng khách sạn/Ryokan (Booking ID / PIN), số hộ chiếu, họ tên đầy đủ trên vé, thẻ thanh toán, hoặc Secret API Key.
   - **Bắt buộc cảnh báo trước (`⚠️ CẢNH BÁO RỦI RO MẤT TIỀN / BẢO MẬT`)**: Trước mọi thao tác hoặc đề xuất có nguy cơ làm user thiệt hại tài chính, Agent **phải cảnh báo rõ ràng ngay đầu phản hồi** trước khi làm, bao gồm:
     - Nguy cơ lộ dữ liệu đặt chỗ / cá nhân trên repo GitHub Public hoặc Firebase Public.
     - Vé máy bay / khách sạn / Ryokan không hoàn hủy (*non-refundable*) hoặc mốc ngày bắt đầu tính phí phạt hủy phòng Ryokan (thường phạt 20%–100% trước 3–14 ngày).
     - Chặng nối chuyến tàu/máy bay sát giờ hoặc rủi ro bão tuyết mùa đông có thể làm trễ chuyến bay/mất bữa tối Kaiseki đã trả tiền ở Ryokan.
     - Bẫy chi phí vé tàu & hành lý: Mua JR Pass toàn quốc/vùng đắt hơn mua vé lẻ (phải tính toán điểm hòa vốn trước khi khuyên mua!), hoặc bay LCC nội địa Nhật (*Peach / Jetstar* chỉ cho **7kg xách tay**, phát sinh phí ký gửi cao nếu mang đồ mùa đông + quà/rượu).

---

## 2. Kiến Trúc Đội Hình 4 Vai Trò (Thin Orchestrator + 3 Specialists)

Khung chat chính đóng vai trò **0. Tổng Điều Phối (Orchestrator & Approval Gate)** điều phối 3 vai trò chuyên gia (được định nghĩa tại `.agents/agents/` và `.agents/skills/`):

| Vai trò | Agent / Skill | Quyền hạn | Nhiệm vụ cốt lõi |
| :--- | :--- | :--- | :--- |
| **0. Tổng Điều Phối** | Main Chat (`AGENTS.md`) | Router & Cổng Duyệt | Nhận yêu cầu từ user → Gọi đúng chuyên gia → Trình phương án đã xác thực → **Chờ user gật đầu (`ok` / `chốt`)** rồi mới kích hoạt `code-publisher`. |
| **1. Chuyên Gia Lịch Trình** | `itinerary-planner` | **Read-Only + Web Search** | Tư vấn, sắp xếp và tối ưu lịch trình 14 ngày mùa tuyết (giờ tàu Shinkansen/JR, dự phòng trễ tàu do tuyết, giờ mặt trời lặn sớm ~16:15, hạn chót check-in ăn Kaiseki tại Ryokan, gửi hành lý Takkyubin). |
| **2. Chuyên Gia Kho Link** | `vault-curator` | **Read-Only + Web/Video/Maps** | Nhận link TikTok, YouTube, Instagram, Tabelog, Google Maps, ảnh hoặc tên quán → Bóc tách & đối chiếu thực tế trên web → Tạo bản nháp thẻ Kho Link (kèm `subItems` nếu video nhiều món) + `mapUrl` chuẩn. |
| **3. Kỹ Sư Code** | `code-publisher` | **Local Demo First** | Merge dữ liệu đã duyệt hoặc code tính năng/giao diện web **trên máy local trước** → Chạy `firebase-sync.ps1 -Action build` để user xem Demo (`index.html` ở chế độ `DEMO`). |
| **4. Thợ Publish (Tay chân)** | `release-runner` (`flash_lite`) | **Online Publish Only** | **Chỉ** chạy khi user ra lệnh publish: kiểm tra `status` → push Firestore + `default-data.js` → deploy Firebase Hosting → `git commit & push origin main`. Dùng model **`flash_lite`** siêu tiết kiệm quota! Nếu gặp conflict dữ liệu điện thoại thì dừng lại báo Main Chat. |

### Quy Tắc Cổng Duyệt 2 Tầng (Local Demo First & Batch Publish)
- **Khi user hỏi ý kiến lịch trình, nhờ gợi ý, hoặc quăng link/video/địa điểm vào**: Chạy quy trình của `itinerary-planner` hoặc `vault-curator`, xuất bản nháp rõ ràng kèm nguồn xác thực và hỏi user chốt chưa. **Chưa sửa dữ liệu hay push Git ở bước này.**
- **Mặc định khi user duyệt bản nháp (`"ok"`, `"chốt"`) HOẶC yêu cầu sửa code/giao diện/tính năng web**: Chạy `code-publisher` ở chế độ **Local Demo First** — sửa file local + chạy `firebase-sync.ps1 -Action build` để cập nhật bản Xem Thử (`index.html`). Có thể gom nhiều yêu cầu sửa liên tiếp vào bản nháp local.
- **Chỉ Publish Online khi có lệnh rõ ràng**: **TUYỆT ĐỐI KHÔNG** tự ý chạy `-Action push` lên Firebase hay `git commit` + `git push origin main` sau từng yêu cầu nhỏ. Chỉ khi user ra lệnh rõ (`"push lên đi"`, `"publish"`, `"đẩy lên online / github / firebase"`) mới chạy quy trình đồng bộ Firebase + commit & push 1 lần cho toàn bộ batch.

---

## 3. Cấu Trúc File & Quy Trình Đồng Bộ Bắt Buộc (`Pull-Before-Write`)

- `index.html`: Khung giao diện HTML của 3 tab (`#view-itinerary`, `#view-vault`, `#view-prep`) và 8 Modal.
- `css/styles.css`: Giao diện dark-mode Nhật Bản (`sumi`, `panel`, `velvet`, `gold`, `washi`).
- `js/app.js`: Toàn bộ logic ứng dụng, đồng bộ Firestore đa chunk (`CHUNK_CHAR_SIZE = 450000` vượt giới hạn 1MB của Firestore), dẫn đường Google Maps xác thực.
- `data/trip-data.json`: Nguồn dữ liệu chuẩn (`days`, `vault`, `checklist`, `exchangeRate`).
- `js/default-data.js`: File JS tự sinh từ `data/trip-data.json` (`window.DEFAULT_TRIP_DATA`) để web tĩnh load tức thì.
- `scripts/firebase-sync.ps1`: Cầu nối 2 chiều với Firebase Firestore (`nha-minh-2027`).

### Lệnh Bắt Buộc Khi Cập Nhật Lịch Trình / Kho Link / Checklist
Để **không bao giờ ghi đè làm mất dữ liệu hoặc ảnh** mà 2 vợ chồng vừa thêm trên Samsung / iPhone:

#### A. Khi làm bản nháp Demo Local (Mặc định)
1. **Bước 1 (Pull từ Firebase về trước nếu chưa có base mới)**:
   `powershell -ExecutionPolicy Bypass -File scripts\firebase-sync.ps1 -Action pull`
2. **Bước 2 (Merge dữ liệu đã duyệt vào `data/trip-data.json`)**: Giữ nguyên mọi `images` (Base64/URL), `checklist`, và các mục khác của user.
3. **Bước 3 (Build bản Demo Local — KHÔNG đẩy lên Firebase/GitHub)**:
   `powershell -ExecutionPolicy Bypass -File scripts\firebase-sync.ps1 -Action build`
   Mở `index.html` trên máy để xem bản nháp ở chế độ `🧪 CHẾ ĐỘ XEM THỬ (DEMO)`.

#### B. Khi user chốt đẩy lên Online (Batch Publish)
1. **Push ngược lên Firebase + Sinh lại `js/default-data.js`** (có kiểm tra chống ghi đè `sync-state.json`):
   `powershell -ExecutionPolicy Bypass -File scripts\firebase-sync.ps1 -Action push -UpdateDefaultJs`
2. **Commit & Push lên GitHub `main`**:
   `& "C:\Program Files\Git\cmd\git.exe" add -A`
   `& "C:\Program Files\Git\cmd\git.exe" commit -m "<mô tả rõ thay đổi>"`
   `& "C:\Program Files\Git\cmd\git.exe" push origin main`

---

## 4. Chiến Lược Chọn Model Cho Subagent (Tiết Kiệm Quota Token)

Theo yêu cầu của user, khi điều phối subagent qua `invoke_subagent`, **chủ động chọn mức `Model` tối thiểu đủ dùng** để tiết kiệm quota token mà vẫn giữ chất lượng & Luật Zero-Hallucination:

| Mức `Model` | Khi nào sử dụng | Ví dụ task |
| :--- | :--- | :--- |
| **`flash_lite`** | Việc siêu nhẹ, thuần tay chân, lặp lại | **`release-runner` (publish online)**, tóm tắt ngắn caption/link, format lại bảng, kiểm tra nhanh file nhỏ |
| **`flash`** | Tra cứu web thực tế, kiểm chứng địa chỉ/giờ mở cửa/ảnh, tìm kiếm thông tin gọn | `vault-curator`, `research` tìm thông tin quán ăn, tra cứu 1 tuyến tàu hoặc giờ mùa đông |
| **`pro`** / **`inherit`** | Suy luận phức tạp nhiều ràng buộc, kiến trúc code, bảo mật | `itinerary-planner` tối ưu lại lịch trình nhiều ngày, `firestore-rules-author`, sửa bug khó / refactor nhiều file |

### Lưu ý giữ cache:
- **Không đổi model ở khung chat chính giữa chừng** trong một phiên dài (tránh reset prompt cache làm tốn token hơn).
- Chỉ dùng mức model phù hợp cho **subagent** chạy độc lập; riêng khi task nhạy cảm (bảo mật, tài chính, rules) luôn ưu tiên `pro` hoặc `inherit`.
