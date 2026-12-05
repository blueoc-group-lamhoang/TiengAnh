# UNI IELTS Exercise Portal

Web app tĩnh (HTML/CSS/JS thuần, không framework) cho bài tập "Word to Sentence" theo
Barron's Essential Words for the IELTS. Học viên không cần đăng nhập để làm bài và nộp
log; chỉ giáo viên cần đăng nhập để xem trang Teacher.

- `docs/index.html` — toàn bộ app (nội dung từ vựng, giao diện, logic).
- `supabase/schema.sql` — script tạo bảng `submissions` + quy tắc bảo mật (RLS) trên
  Supabase (Postgres thật — xem/sửa trực tiếp bằng pgAdmin4 được).

Đang host tĩnh trên GitHub Pages tại: https://tuoitantuong-ui.github.io/TiengAnh/

## 1. Tạo project Supabase (một lần, miễn phí)

1. Vào https://supabase.com → đăng nhập bằng Google/GitHub → **New project**.
2. Đặt tên project, chọn region gần Việt Nam (Singapore), đặt một **Database password**
   (lưu lại — đây là mật khẩu Postgres, dùng để kết nối pgAdmin4 ở bước 5).
3. Đợi project khởi tạo xong (1-2 phút).

## 2. Tạo bảng dữ liệu

1. Trong project vừa tạo, vào **SQL Editor** (menu bên trái) → **New query**.
2. Mở file `supabase/schema.sql` trong thư mục này, copy toàn bộ nội dung, dán vào
   SQL Editor → bấm **Run**.
3. Kiểm tra: vào **Table Editor**, sẽ thấy bảng `submissions` đã có đủ cột.

## 3. Bật đăng nhập cho giáo viên

1. Vào **Authentication → Providers**, đảm bảo **Email** đang bật.
2. Vào **Authentication → Users → Add user** → điền email/mật khẩu cho giáo viên →
   **tick "Auto Confirm User"** (để khỏi phải xác nhận email) → **Create user**.
   Tạo thêm tài khoản nếu có nhiều giáo viên.

## 4. Lấy config và gắn vào app

1. Vào **Project Settings (biểu tượng bánh răng) → API**.
2. Copy **Project URL** và **anon public key**.
3. Mở `docs/index.html`, tìm đoạn:
   ```js
   var SUPABASE_URL = "YOUR_SUPABASE_URL";
   var SUPABASE_ANON_KEY = "YOUR_SUPABASE_ANON_KEY";
   ```
   thay bằng giá trị thật vừa copy. (Đây là key công khai (anon), không phải bí mật —
   an toàn khi để trong code công khai, vì quyền truy cập dữ liệu được quyết định bởi
   policy trong `supabase/schema.sql`, không phải bởi key này.)
4. Commit và push lại lên GitHub:
   ```
   git add -A
   git commit -m "Add Supabase config"
   git push
   ```
   GitHub Pages sẽ tự cập nhật sau khoảng 1 phút.

## 5. Dùng thử

- Mở https://tuoitantuong-ui.github.io/TiengAnh/ → chọn 1 từ → làm bài → Submit.
  Nếu cấu hình đúng, sẽ thấy "Log submitted".
- Mở `.../#teacher` → đăng nhập bằng tài khoản tạo ở bước 3 → thấy danh sách bài nộp,
  lọc theo unit, bấm vào một dòng để xem chi tiết câu trả lời.

## 6. Xem/quản lý dữ liệu bằng pgAdmin4

1. Trong Supabase: **Project Settings → Database → Connection info** (hoặc
   "Connection string" → chọn tab **URI** / hiện thông số rời: Host, Port, Database,
   User, Password).
2. Mở pgAdmin4 → **Add New Server**:
   - **Name**: tuỳ ý, vd. `UNI IELTS`.
   - Tab **Connection**: điền Host/Port/Database/Username từ Supabase, Password là
     Database password đã đặt ở bước 1.2 (nếu quên, vào Supabase → Settings → Database
     → **Reset database password**).
3. Kết nối xong, vào `Databases → postgres → Schemas → public → Tables → submissions`
   → right click → **View/Edit Data → All Rows** để xem, sửa, hoặc xoá trực tiếp.

## 7. Cập nhật nội dung sau này

Sửa `docs/index.html` (thêm unit, thêm từ, đổi màu...) rồi:
```
git add -A
git commit -m "Update content"
git push
```

## Ghi chú

- Bảng `submissions` có các cột: `full_name, email, class_name, unit_id, unit_number,
  unit_theme, word_slug, word, prompts (jsonb), answers (jsonb), submitted_at,
  created_at`.
- Quy tắc bảo mật (`supabase/schema.sql`) cho phép **ai cũng tạo** (nộp bài) nhưng
  **chỉ tài khoản đã đăng nhập** (giáo viên) mới đọc/sửa/xoá được — học viên không
  thấy bài của nhau, kể cả khi họ tự gọi API.
- Gói Supabase miễn phí đủ dùng cho quy mô một vài lớp học (500MB database, không giới
  hạn số lượt gọi API hợp lý). Dự án tạm dừng sau 7 ngày không hoạt động ở gói free —
  chỉ cần vào lại dashboard một lần là project chạy lại bình thường.
- Nội dung 3 unit / 15 từ hiện tại là dữ liệu mẫu để bạn thấy đúng luồng hoạt động —
  nói mình nếu muốn bổ sung thêm unit/từ khác.
