# Bấm giờ Hội thi PCMT 2026 – HPU2

Web bấm giờ cho **Hội thi tìm hiểu pháp luật về phòng, chống ma túy dành cho HSSV các cơ sở GDĐH, GDNN khu vực miền Bắc năm 2026** – Trường Đại học Sư phạm Hà Nội 2.

**Link chạy online:** https://vthduongg.github.io/HT-PCMT/

## Dùng trên màn hình thi (AIoT3568‑V, Android 11)

1. Kết nối mạng (nên cắm cáp LAN), mở Chrome, vào link trên.
2. Menu ⋮ → **Thêm vào màn hình chính** (hoặc **Cài đặt ứng dụng**). Từ đó mở bằng biểu tượng “Bấm giờ HPU2”: toàn màn hình, chạy được cả khi mất mạng.
3. Kết nối Google Drive đã **cài sẵn** trong web: mở lên là góc trang hiện “Drive: đã đồng bộ ✓”, không cần nhập gì.
4. Android: Cài đặt → Màn hình → Thời gian chờ: **Không bao giờ**; kiểm tra ngày giờ đúng múi GMT+7; chỉnh âm lượng.

## Màn hình dọc (standee) và vị trí nút

Web tự nhận màn hình dọc (1080×1920) hay ngang. Màn hình dọc dùng phong cách pano: trời xanh, trống đồng, hoa sen. Giao diện là khung cố định đúng tỉ lệ 9:16, tự phóng vừa màn hình nên không bị kéo giãn. Cụm nút điều khiển nằm ở cuối màn hình, mặc định căn giữa; có thể đặt sát mép trái/phải trong ⚙ Cài đặt thời gian → Vị trí cụm nút điều khiển. Khi đồng hồ chạy các nút tự ẩn.

## Thao tác khi thi

| Việc | Cách làm |
|---|---|
| Nhập trường | **Cách nhanh:** mở file tổng hợp trên Google Sheet, tab **Danh sách trường**, gõ tên các trường vào cột B (mỗi dòng một trường) — web tự lấy về sau ~20 giây. Hoặc trên web: ☰ **Trường dự thi** → ＋ Thêm trường / **Dán danh sách từ Excel** (mỗi dòng một trường; mỗi trường một đội). Sửa, xóa, đổi thứ tự ↑↓ ngay trong menu |
| Cài thời gian | ⚙ **Cài đặt thời gian** → chọn “Theo từng phần thi” hoặc “Một mốc cho toàn bộ bài thi”; thêm/sửa/xóa phần thi, kiểu đếm, mốc cảnh báo |
| Chọn phần thi | Bấm nút đỏ tên phần thi phía trên tên đội |
| Cộng/trừ giờ cho lượt này | Hàng “Thời gian lượt này”: ±10 giây, ±1 phút, Nhập số… |
| Bắt đầu / Tạm dừng | Nút ▶ hoặc phím **Space** (bút trình chiếu: PageDown) |
| Kết thúc & lưu | Nút ■ hoặc phím **Enter** – đồng hồ dừng đúng lúc bấm; bấm nhầm thì chọn “tiếp tục tính giờ” |
| Trường tiếp theo | Nút “Trường tiếp theo” hoặc phím **N** |
| Xem lại / xuất file | ≡ **Lịch sử** → Đồng bộ lên Drive, Xuất Excel (chi tiết / tổng hợp) |

Khi đồng hồ chạy, các nút tự ẩn; chạm hoặc di chuột là hiện lại. Lỡ tải lại trang, đồng hồ vẫn chạy tiếp đúng giờ.

## Dữ liệu trên Google Drive

File **“Tổng hợp kết quả bấm giờ - Hội thi PCMT 2026”** trong thư mục Drive của hội thi, gồm các tab: **Danh sách trường** (nhập tên trường dự thi), **Tổng hợp** (mỗi trường một dòng, mỗi phần thi một cột, tổng thời gian và tổng vượt giờ), **Chi tiết** (mỗi lượt một dòng), **Cấu hình thời gian**, **Nhật ký** (diễn biến bắt đầu/tạm dừng/kết thúc).

Mất mạng: kết quả vẫn lưu trên máy, có mạng lại web tự gửi bù (không trùng). Cuối mỗi buổi nên xuất thêm file Excel dự phòng.

Làm sạch dữ liệu chạy thử: mở Apps Script của file Sheet, chọn hàm `xoaToanBoKetQua` → Chạy.

## Cấu trúc

```
index.html, css/, js/app.js   giao diện và lõi bấm giờ (không cần cài đặt, không thư viện ngoài)
sw.js, manifest.webmanifest   chạy offline, cài như ứng dụng
assets/, fonts/               logo, nền theo bộ nhận diện HPU2; font Roboto
apps-script/Code.gs           mã Apps Script gắn với Google Sheet (mã bảo mật trùng với DEFAULT_CONN trong js/app.js)
```
