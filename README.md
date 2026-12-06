# UNI IELTS Exercise Portal

Web app tĩnh (HTML/CSS/JS thuần, không framework) cho bài tập "Word to Sentence" theo
Barron's Essential Words for the IELTS. Học viên đăng nhập để làm bài và xem bài
đã nộp. Giáo viên cần tài khoản đã được duyệt để quản lý bài và xem trang Teacher.

## Cấu trúc repo

```
frontend/            Mọi thứ về giao diện
  public/            Site tĩnh, đây là thư mục được deploy
  tests/             Test JavaScript (node --test)
  e2e/               Test giao diện bằng Chrome thật
  preview/           Xem trước giao diện bằng dữ liệu mẫu, không cần Supabase
  firebase.json      Cấu hình Firebase Hosting và header bảo mật (CSP)
backend/             Mọi thứ về database (Supabase/Postgres)
  migrations/        Bảng, quyền truy cập và hàm, đánh số theo thứ tự chạy
  tests/             Test SQL: chạy migration rồi kiểm tra quyền và chấm điểm
.github/workflows/   CI (test, e2e, deploy) và keepalive
```

**Frontend** (`frontend/public/`):
- `index.html`, `style.css` — khung trang và giao diện.
- `config.js` — URL và publishable key của Supabase. `backend.js` tạo kết nối và giới hạn
  15 giây cho mỗi yêu cầu mạng.
- `app.js` — điều hướng. `catalog.js` hiển thị danh sách Unit và từ.
- `exercises.js`, `student.js`, `teacher.js` — nội dung bài tập, luồng làm bài và trang
  giáo viên. `ui.js` có các hàm hiển thị dùng chung.
- `reading-lesson.js` có đoạn đọc và câu hỏi của bài Reading mẫu. Supabase giữ đáp án
  đúng trong `portal_private.reading_keys` và chấm khi học viên nộp bài.
- `listening.js` và `audio/listening/` cung cấp ba bài nghe thử với audio tiếng Anh tạo
  bằng giọng tổng hợp. Supabase lưu đáp án trong `portal_private.listening_keys` để chấm
  bài trắc nghiệm và chính tả.

**Backend** (`backend/migrations/`): mỗi file chạy lại được. Thay đổi mới thêm thành file
migration mới, không sửa file cũ.

Site phục vụ từ **Firebase Hosting** (có header bảo mật/CSP):
https://uni-ielts-portal-a5df91.web.app — tự deploy khi merge vào `main` (xem mục Deploy
tự động). Địa chỉ GitHub Pages cũ (https://tuoitantuong-ui.github.io/TiengAnh/) chỉ cho
phép phục vụ thư mục `/docs` hoặc gốc repo, nên sau khi chuyển sang `frontend/public/` nó
không còn được cập nhật; hãy tắt Pages trong Settings hoặc dùng địa chỉ Firebase.

## 1. Tạo project Supabase (một lần, miễn phí)

1. Vào https://supabase.com → đăng nhập bằng Google/GitHub → **New project**.
2. Đặt tên project, chọn region gần Việt Nam (Singapore), đặt một **Database password**
   (lưu lại — đây là mật khẩu Postgres, dùng để kết nối pgAdmin4 ở bước 5).
3. Đợi project khởi tạo xong (1-2 phút).

## 2. Tạo bảng dữ liệu

1. Trong project vừa tạo, vào **SQL Editor** (menu bên trái) → **New query**.
2. Chạy các file trong `backend/migrations/` theo thứ tự tên file: mở từng file, copy
   nội dung, dán vào SQL Editor → bấm **Run**. Hoặc chạy bằng `psql` nếu có chuỗi kết nối
   database. Khi nâng cấp, chạy lại các file mới hơn lần trước.
3. Kiểm tra **Table Editor** để thấy hai bảng `submissions` và `teacher_accounts`.
   Khi chạy trên project đang dùng, script giữ lại các bài đã nộp.

## 3. Bật đăng nhập cho giáo viên

1. Vào **Authentication → Providers**, đảm bảo **Email** đang bật.
2. Vào **Authentication → Users → Add user** → điền email/mật khẩu cho giáo viên →
   **tick "Auto Confirm User"** (để khỏi phải xác nhận email) → **Create user**.
3. Để cấp quyền cho giáo viên đầu tiên, sao chép UID của tài khoản đã xác nhận.
   Trong **Table Editor**, mở `teacher_accounts` và thêm một hàng với UID đó ở
   cột `user_id`. Sau đó giáo viên có thể cấp quyền cho người khác từ web.

## 4. Lấy config và gắn vào app

1. Vào **Project Settings (biểu tượng bánh răng) → API**.
2. Copy **Project URL** và **Publishable key**.
3. Mở `frontend/public/config.js`, tìm đoạn:
   ```js
   export const SUPABASE_URL = "YOUR_SUPABASE_URL";
   export const SUPABASE_PUBLISHABLE_KEY = "YOUR_SUPABASE_PUBLISHABLE_KEY";
   ```
   Thay bằng giá trị vừa sao chép. Tệp này được phục vụ công khai cho trình duyệt.
   Quyền truy cập dữ liệu được quy định trong `backend/migrations/`.
4. Commit và push lại lên GitHub:
   ```
   git add -A
   git commit -m "Add Supabase config"
   git push
   ```
   Sau khi merge vào `main`, CI tự deploy lên Firebase Hosting (xem mục Deploy tự động).

## 5. Dùng thử

- Để xem bản local, chạy `python -m http.server 8000 --bind 127.0.0.1 --directory frontend/public`
  từ gốc repo, rồi mở `http://127.0.0.1:8000/`. Các module JavaScript được tải qua HTTP.
- Mở https://uni-ielts-portal-a5df91.web.app → chọn 1 từ → làm bài → Submit.
  Nếu cấu hình đúng, sẽ thấy "Log submitted".
- Mở `.../#teacher` và đăng nhập bằng tài khoản đã được cấp quyền ở bước 3.
  Lọc theo Unit hoặc khoảng ngày nộp theo giờ Việt Nam, chuyển trang hoặc bấm
  vào một dòng để đọc chi tiết.
- Mở `.../#reading-screen-habits-v1` để làm bài Reading mẫu. Sau khi nộp, học viên
  thấy số câu đúng và đáp án. Trong Teacher, chọn bài Reading ở ô **Exercise**
  để xem điểm, lọc theo lớp hoặc khoảng ngày.
- Khi cài mới, thêm đáp án trong Supabase SQL Editor vào
  `portal_private.reading_keys` với mã bài `screen-habits-v1`, tiêu đề bài và mảng
  `correct_answers` theo thứ tự câu hỏi. Dùng số 1–4 cho lựa chọn A–D.
- Chọn **Listening** trong Teacher để xem câu trả lời và điểm bài nghe. Bài nghe
  rồi viết câu được lưu để giáo viên đọc. Khi cài mới, tạo dữ liệu cho ba mã
  Listening trong `portal_private.listening_keys` theo danh sách trong
  `frontend/public/exercises.js`, dùng đáp án của audio và để `correct_answer` trống với bài viết.
- Câu đang viết được lưu trong tab hiện tại. Học viên có thể tải lại trang và
  tiếp tục, hoặc bấm **Try again** nếu lần nộp trước gặp lỗi.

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

Cập nhật Unit và từ trong `frontend/public/exercises.js`, hoặc đổi giao diện trong
`frontend/public/style.css`, rồi:
```
git add -A
git commit -m "Update content"
git push
```

### Tài khoản và lịch sử học sinh

- Chọn **Sign up**, nhập tên và lớp, rồi xác nhận email nếu được yêu cầu.
  Khi đăng nhập, học sinh có thể mở lại link do giáo viên gửi và làm bài.
- Bài đã mở từ link của giáo viên sẽ hiện ở **Home**. Dùng **Exercise type** để lọc.
  Ô bài đã làm có nhãn **Done** với điểm lần gần nhất và nút **Redo**.
- Tab **Results** cạnh Home liệt kê mỗi bài đã làm một dòng: điểm lần gần nhất, số lần
  làm và nút **Redo** (hết lượt hoặc bài đã bị gỡ thì không làm lại được). Bên dưới là
  toàn bộ lịch sử nộp bài, lọc theo lớp tại thời điểm nộp, kèm câu trả lời và nhận xét.
- Chuông 🔔 chỉ dùng cho thông báo: có chấm đỏ khi giáo viên vừa chấm bài, bấm vào để
  xem danh sách, chấm đỏ tắt sau khi mở.
- Bấm avatar (góc phải) để mở **Edit profile** (đổi tên hoặc lớp), **Change password**,
  chọn giao diện sáng/tối và **Sign out**. Các bài nộp cũ dưới dạng khách vẫn hiện với
  giáo viên và không được tự động gán vào tài khoản theo email.

### Quản lý giáo viên và lớp

- **Teacher → Teachers** nhận email của tài khoản đã xác nhận. Chọn **Grant Teacher
  access** để cấp quyền. Giáo viên mới có thể vào trang Teacher bằng tài khoản đó.
  Quyền cấp được kiểm tra trên Supabase và lưu người đã cấp.
- **Teacher → Classes** cho phép tạo, đổi tên, lưu trữ hoặc khôi phục lớp. Chọn
  **View students** để xem tên và email của học sinh đã lưu hồ sơ trong lớp.
  Các giáo viên đã được duyệt dùng chung danh sách lớp.
- Lớp đang hoạt động xuất hiện trong form đăng ký và hồ sơ. Đổi tên lớp cập nhật
  tên trên hồ sơ, còn bài nộp giữ tên lớp tại thời điểm nộp. Lớp đã lưu trữ giữ
  danh sách học sinh và lịch sử bài nộp.

### Tạo và giao bài trong Teacher

Sau khi chạy các migration mới và triển khai frontend, mở
**Teacher → Manage Exercises**, chọn **Reading**, **Writing**, **Listening** hoặc
**Word to Sentence** rồi tạo bài mới. Trang **Home** của giáo viên cũng có mục
**My exercises** với các nút **View** (xem bài, cả bản nháp, không có nút Submit),
**Edit** và **Delete**.

- **Reading** dùng một bài đọc và tối đa 40 câu trắc nghiệm 4 lựa chọn. Học
  sinh làm bài ở bố cục đoạn đọc và câu hỏi, rồi xem điểm khi nộp.
- **Writing** dùng một đề tự luận. Bài nộp hiện trong Teacher; giáo viên chấm band
  IELTS (0–9, bước 0,5) và viết nhận xét, học sinh nhận thông báo ở chuông và xem lại trong **Results**.
- **Word to Sentence** gồm một từ, định nghĩa và 1–5 câu gợi ý. Học sinh viết câu cho
  từng gợi ý (tối thiểu 10 ký tự mỗi câu); giáo viên đọc trong Teacher.
- **Listening** hỗ trợ trắc nghiệm, chép chính tả và nghe rồi viết. Chọn file
  MP3 từ máy (tối đa 6 MB) hoặc nhập link YouTube cho phép nhúng hay link âm
  thanh HTTPS. Trắc nghiệm và chính tả được chấm tự động.

Dùng **Preview as student** để xem bài thử. Để lưu nháp, bỏ chọn **Publish
student link**. Chọn mục này rồi lưu để lấy **Copy link** và gửi cho học sinh.
Bạn có thể sửa, chuyển về nháp hoặc xóa bài. Khi xóa, link ngừng mở và bài đã
nộp vẫn hiện trong **View Submissions → Teacher-created exercises**. Giáo viên
quản lý bài của tài khoản mình. File MP3 được phát qua URL công khai của
Supabase Storage, vì vậy chỉ tải lên tài liệu nghe bạn có thể chia sẻ.

### Nguồn âm thanh cho bài Listening mẫu

Mở `frontend/public/exercises.js` và đặt `audioUrl` của bài trong `LISTENING_EXERCISES`.

- **File MP3**: đặt file trong `frontend/public/audio/listening/` và dùng đường dẫn như
  `audioUrl: "./audio/listening/lesson-04.mp3"`. Bạn cũng có thể dùng URL HTTPS
  trỏ thẳng đến file MP3 mà học sinh mở được.
- **YouTube**: dán link video, chẳng hạn `https://www.youtube.com/watch?v=VIDEO_ID`
  hoặc `https://youtu.be/VIDEO_ID`, với `VIDEO_ID` là mã video thực tế. Chọn video
  cho phép nhúng để học sinh xem ngay trong bài. Học sinh cũng có thể mở link
  **Open on YouTube** trong tab riêng.

Khi tạo bài mới, dùng `slug` riêng và thêm đáp án tương ứng vào
`portal_private.listening_keys` như ở phần dùng thử. Sau đó triển khai lại web
để học sinh truy cập bài qua `/#listening-<slug>`.

## Ghi chú

- Bảng `submissions` có các cột: `full_name, email, class_name, unit_id, unit_number,
  unit_theme, word_slug, word, prompts (jsonb), answers (jsonb), submitted_at,
  created_at`.
- Supabase kiểm tra dữ liệu, tự ghi thời điểm nộp và gắn tài khoản khi học viên
  đăng nhập. Chỉ học viên đã đăng nhập mới nộp được bài; bài nộp khách cũ vẫn còn trong dữ liệu. Quyền xem trong Teacher được
  cấp qua `teacher_accounts`. Quản trị dữ liệu thực hiện trong pgAdmin hoặc Supabase.
- Gói Supabase miễn phí đủ dùng cho quy mô một vài lớp học (500MB database, không giới
  hạn số lượt gọi API hợp lý). Dự án tạm dừng sau 7 ngày không hoạt động ở gói free.
  `.github/workflows/keepalive.yml` gọi database mỗi 3 ngày để tránh việc này (chạy tay:
  tab Actions → keepalive → Run workflow). GitHub tự tắt workflow theo lịch nếu repo không
  có hoạt động nào trong 60 ngày, khi đó bật lại trong tab Actions. Nếu project đã bị tạm
  dừng thì workflow không đánh thức được: vào dashboard Supabase bấm Restore.
- Nội dung 3 unit / 15 từ hiện tại là dữ liệu mẫu để bạn thấy đúng luồng hoạt động —
  nói mình nếu muốn bổ sung thêm unit/từ khác.

## Bảo mật và chống spam

- Khách không ghi được dữ liệu. Mỗi tài khoản bị giới hạn 10 bài nộp mỗi phút trên mỗi
  bảng (trigger `limit_submission_rate`); vượt quá thì học viên thấy thông báo chờ một phút.
- **Bật xác nhận email** trong Supabase (Authentication → Providers → Email → "Confirm
  email") để không ai tạo hàng loạt tài khoản giả. Đây là cài đặt trên dashboard, không
  nằm trong code.
- `frontend/firebase.json` gửi Content-Security-Policy và một số header bảo mật. Chính sách cho phép
  kết nối tới URL Supabase trong `frontend/public/config.js`: nếu đổi project Supabase, đổi cả
  `connect-src` trong `frontend/firebase.json`. Header chỉ có tác dụng trên Firebase Hosting.
- Học viên thấy chấm đỏ ở chuông thông báo và nhãn "New" trong **Results** khi giáo viên chấm điểm.

## Giới hạn lượt làm và thời gian

Khi tạo hoặc sửa bài trong **Manage Exercises**, giáo viên có thể đặt **Maximum attempts**
(1–10) và **Time limit** (1–180 phút); để trống là không giới hạn. Cả hai do database kiểm
tra, không phải trình duyệt:
- Hết lượt thì mở link sẽ báo "No attempts left" và nộp thêm bị từ chối.
- Đồng hồ bắt đầu khi học sinh mở bài lần đầu và không reset khi tải lại trang; hết giờ
  trình duyệt tự nộp phần đã viết. Server cho thêm 60 giây du di.
- Chỉ bài nộp mới tính là một lượt. Mở xem đề rồi bỏ đi không tốn lượt; đồng hồ cũ hết hạn
  thì lần mở sau bắt đầu đồng hồ mới.
- Các bài mẫu có sẵn trong code (3 unit, Reading mẫu, 3 Listening mẫu) không có giới hạn.

## Deploy tự động

`.github/workflows/test.yml` chạy kiểm thử rồi deploy `frontend/public/` lên Firebase Hosting mỗi khi
`main` có commit mới. Cần làm một lần: tạo service account (chạy `firebase init
hosting:github` trong thư mục `frontend/`, hoặc Firebase console → Project settings → Service
accounts → Generate new private key với quyền Firebase Hosting Admin), rồi lưu nội dung file
JSON vào secret `FIREBASE_SERVICE_ACCOUNT` của repo (Settings → Secrets and variables →
Actions). Chưa có secret thì bước deploy chỉ báo bỏ qua. **Migration SQL không tự chạy**:
chạy các file mới trong `backend/migrations/` bằng tay trước khi merge bài cần chúng.

## Xem trước giao diện

`node frontend/preview/server.mjs` rồi mở <http://localhost:4300/>. Toàn bộ giao diện chạy
với dữ liệu mẫu, không cần Supabase và không chạm vào dữ liệu thật. Đăng nhập bằng
`hocsinh@demo.vn` (học sinh có hồ sơ), `hocsinhmoi@demo.vn` (học sinh chưa có lớp) hoặc
`giaovien@demo.vn` (giáo viên); mật khẩu nhập gì cũng được. Đổi cổng bằng `PORT=5000`.

Chế độ này chỉ thay `backend.js` bằng `frontend/preview/backend.preview.js` khi phục vụ
trang, nên muốn sửa giao diện thì sửa trong `frontend/public/` và tải lại trang là thấy.

### Chỉnh bố cục ngay trên trang

Bảng **Preview** ở góc phải màn hình cho chỉnh trực tiếp, không cần đụng code:

- Ô **Kéo thả** có ba chế độ cho các khối viền xanh (thẻ bài tập, nút trên thanh công cụ,
  các mục trong trang):
  - **Sắp xếp**: đổi chỗ trong cùng một vùng, hoặc thả sang vùng khác đang sáng lên; các
    khối khác tự dồn chỗ.
  - **Tự do**: kéo tới bất kỳ đâu, thả là khối nằm yên ở đó. Các khối khác đứng nguyên, chỗ
    cũ của khối được để trống. Nháy đúp để trả khối về chỗ cũ.
    Vị trí tính bằng pixel nên chỉ đúng ở bề rộng màn hình lúc kéo; khi chuyển vào code, vị
    trí này được đổi thành bố cục co giãn theo màn hình.
  - **Tắt**: dùng trang bình thường.

  Khối đã chuyển chỗ có thể mất tác dụng khi bấm; đó là giới hạn của bản xem trước, không
  phải lỗi của site thật.
- Các thanh trượt đổi bề rộng trang, số cột lưới, khoảng cách, đệm trong thẻ, bo góc, cỡ
  chữ; ba ô màu đổi màu chủ đạo, màu nền và màu thẻ.
- Bấm **Lưu bố cục** để ghi `frontend/preview/layout-draft.json` (CSS tương ứng và thứ tự
  các khối). File này là bản bàn giao để sửa vào `frontend/public/style.css`; nó không được
  commit và không ảnh hưởng tới site thật.

Kéo thả chỉ đổi được thứ tự và kích thước của các khối đang có. Thêm khối mới hay đổi kiểu
dáng hẳn thì vẫn phải sửa code.

## Kiểm thử

- `node --test frontend/tests/*.test.mjs` — kiểm thử JavaScript (cần Node 20 trở lên).
- `DATABASE_URL=postgres://... backend/tests/run.sh` — chạy toàn bộ migration hai lần
  trên một Postgres trống, rồi kiểm tra quyền truy cập, chấm điểm và chấm band. Dùng
  Postgres trống riêng, không dùng database Supabase thật: script tự tạo role và schema
  `auth`, `storage` giả. Có thể chạy bằng docker, ví dụ
  `docker run -d -e POSTGRES_PASSWORD=pw -p 5432:5432 postgres:16`.
- GitHub Actions (`.github/workflows/test.yml`) chạy cả ba bộ khi push và mở pull request.
- `cd frontend/e2e && npm ci && npm test` — kiểm thử giao diện bằng Chrome thật (cần Google Chrome,
  hoặc đặt `CHROME_PATH`). Supabase được giả lập bằng dữ liệu mẫu nên không cần database;
  trang chạy với đúng header CSP trong `frontend/firebase.json`. Bộ này bao phủ đăng nhập sẵn, nhãn
  điểm mới, làm bài từ vựng, thông báo giới hạn, đồng hồ đếm ngược, chấm Writing của giáo
  viên và Listening/YouTube dưới CSP.
