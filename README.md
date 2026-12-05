# UNI IELTS Exercise Portal

Web app tĩnh (HTML/CSS/JS thuần, không framework) cho bài tập "Word to Sentence" theo
Barron's Essential Words for the IELTS. Học viên không cần đăng nhập để làm bài và nộp
log; chỉ giáo viên cần đăng nhập để xem trang Teacher.

- `docs/index.html` — toàn bộ app (nội dung từ vựng, giao diện, logic).
- `firebase.json`, `.firebaserc`, `firestore.rules`, `firestore.indexes.json` — cấu hình
  để deploy lên Firebase Hosting + Firestore (database thật, miễn phí ở quy mô lớp học).

## 1. Cài công cụ (một lần)

1. Cài [Node.js](https://nodejs.org) (bản LTS).
2. Mở terminal, cài Firebase CLI:
   ```
   npm install -g firebase-tools
   ```
3. Đăng nhập Google:
   ```
   firebase login
   ```

## 2. Tạo project Firebase (một lần)

1. Vào https://console.firebase.google.com → **Add project** → đặt tên (vd. `uni-ielts-portal`) → tạo xong, ghi nhớ **Project ID**.
2. Trong project vừa tạo: **Build → Firestore Database → Create database**
   - Chọn **Production mode**.
   - Chọn region gần Việt Nam, ví dụ `asia-southeast1`.
3. **Build → Authentication → Get started → Sign-in method** → bật **Email/Password**.
4. Vẫn trong Authentication, sang tab **Users → Add user** → tạo 1 tài khoản
   email/mật khẩu cho **giáo viên** (tài khoản này dùng để đăng nhập trang Teacher).
   Tạo thêm tài khoản nếu có nhiều giáo viên.
5. Bấm biểu tượng bánh răng (⚙) → **Project settings** → kéo xuống **Your apps** →
   bấm icon web `</>` → đặt tên app bất kỳ → **Register app**. Firebase sẽ hiện một
   đoạn code chứa object `firebaseConfig = { apiKey: ..., authDomain: ..., ... }`.
   Copy nguyên object đó.

## 3. Gắn config vào app

Mở `docs/index.html`, tìm đoạn:

```js
var firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  ...
};
```

và thay bằng `firebaseConfig` thật bạn vừa copy ở bước 2.5.

Mở `.firebaserc`, thay `YOUR_FIREBASE_PROJECT_ID` bằng Project ID thật.

## 4. Deploy

Trong thư mục `uni-ielts-portal`:

```
firebase deploy
```

Xong, terminal sẽ in ra link dạng:

```
Hosting URL: https://<project-id>.web.app
```

Gửi link này cho bao nhiêu học viên cũng được — họ mở trình duyệt là làm bài ngay,
không cần tài khoản Claude hay Firebase. Giáo viên vào `/#teacher` trên cùng link đó,
đăng nhập bằng email/mật khẩu đã tạo ở bước 2.4 để xem toàn bộ bài nộp, lọc theo unit.

## 5. Cập nhật sau này

Sửa `docs/index.html` (thêm unit, thêm từ, đổi màu...) rồi chạy lại:

```
firebase deploy --only hosting
```

Nếu sửa `firestore.rules`, deploy riêng phần rules:

```
firebase deploy --only firestore:rules
```

## 6. (Tuỳ chọn) Host tĩnh miễn phí trên GitHub Pages

Nếu không muốn dùng Firebase Hosting, bạn vẫn cần Firestore ở trên cho phần lưu bài nộp,
nhưng có thể host riêng phần giao diện tĩnh trên GitHub Pages thay vì `firebase deploy`:

1. Vào https://github.com/new, tạo một repo trống (không tick thêm README/.gitignore),
   ví dụ đặt tên `uni-ielts-portal`.
2. Trong thư mục `uni-ielts-portal` trên máy, chạy (thay `<user>/<repo>` bằng của bạn):
   ```
   git remote add origin https://github.com/<user>/<repo>.git
   git branch -M main
   git push -u origin main
   ```
   Git sẽ tự mở trình duyệt để bạn đăng nhập/xác nhận — không cần gõ mật khẩu ở đây.
3. Trên GitHub: vào repo → **Settings → Pages** → Source chọn **Deploy from a branch**
   → Branch chọn **main** / thư mục **/docs** → **Save**.
4. Sau 1-2 phút, trang sẽ có ở `https://<user>.github.io/<repo>/`. Gửi link này cho
   học viên y như link `.web.app` ở trên — phần Firestore (nộp bài, trang Teacher) vẫn
   hoạt động bình thường vì nó độc lập với nơi host file tĩnh.
5. Mỗi lần sửa `docs/index.html`, chạy `git add -A && git commit -m "update" && git push`
   để cập nhật trang.

## Ghi chú

- Dữ liệu bài nộp nằm trong Firestore, collection `submissions`. Mỗi document có:
  `fullName, email, className, unitId, unitNumber, unitTheme, wordSlug, word, prompts,
  answers, submittedAt`.
- Quy tắc bảo mật (`firestore.rules`) cho phép **ai cũng tạo** (nộp bài) nhưng **chỉ
  tài khoản đã đăng nhập** (giáo viên) mới đọc/sửa/xoá được — học viên không thấy bài
  của nhau.
- Gói Firebase miễn phí (Spark) đủ dùng cho quy mô một vài lớp học; nếu trường/trung
  tâm có nhiều học viên hơn, cân nhắc nâng gói Blaze (vẫn có hạn mức miễn phí, chỉ tính
  phí phần vượt).
- Nội dung 3 unit / 15 từ hiện tại là dữ liệu mẫu để bạn thấy đúng luồng hoạt động —
  nói mình nếu muốn bổ sung thêm unit/từ khác.
