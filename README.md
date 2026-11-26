# Mô phỏng điều khiển đèn giao thông ngã tư — Mamdani

Ứng dụng Flask mô phỏng giao lộ bốn hướng bằng hệ suy diễn mờ Mamdani. Ứng dụng nhận tổng xe cùng số xe rẽ trái/phải theo từng hướng, tính lịch đèn hai pha, giải thích luật được kích hoạt, hiển thị biểu đồ và hoạt cảnh 3D tương tác.

> Đây là mô hình học thuật, không kết nối camera/cảm biến và không điều khiển đèn giao thông thật. Mỗi xe nhập vào được tạo thành một xe trong hoạt cảnh 3D.

## Chạy trên Windows

Yêu cầu Python 3.11+.

```powershell
cd D:\DETAI
py -m venv .venv
.\.venv\Scripts\Activate.ps1
py -m pip install -r requirements.txt
py app.py
```

Mở `http://127.0.0.1:5001` và giữ cửa sổ terminal chạy máy chủ mở. Không mở `templates\index.html` bằng Live Server.

## Mô hình giao thông

Với mỗi hướng Bắc, Nam, Đông, Tây, nhập các số nguyên từ 0–50:

- Tổng số xe đang chờ.
- Số xe rẽ trái và rẽ phải; tổng hai số rẽ không được vượt quá tổng số xe. Số xe đi thẳng được tự tính.

Hai hướng đối diện được lấy trung bình tổng số xe để tính nhu cầu trục Bắc–Nam và Đông–Tây. Lịch đèn có hai pha:

1. Xe trục Bắc–Nam.
2. Xe trục Đông–Tây.

Hoạt cảnh tạo đúng số lượng xe đã nhập và gán xe vào luồng đi thẳng, rẽ trái hoặc rẽ phải tương ứng. Người đi bộ được tạo tự động, không cần nhập số; họ băng qua khi hướng xe xung đột đang đỏ. Các dải sọc là lối đi bộ; vạch trắng ngang làn xe là vạch dừng chờ đèn.

Đèn trên các cột hiển thị đỏ khi hướng dừng, vàng trong 2,5 giây cuối pha và xanh khi hướng được đi. Xe dừng trước vạch khi đỏ/vàng; xe đã qua vạch sẽ đi hết lượt. Số xe rẽ quyết định đường đi 3D, không ảnh hưởng thời lượng fuzzy; thời lượng tính theo tổng xe.

## Hệ fuzzy

Đầu vào xe của hệ Mamdani nằm trong 0–50 và được mô tả bằng các tập `Thưa`, `Vừa`, `Đông`; đầu ra nằm trong 10–120 giây, với các tập `Rất ngắn`, `Ngắn`, `Trung bình`, `Dài`, `Rất dài`. Các hàm thuộc tam giác/hình thang được khai báo trong `fuzzy_controller.py`; tổng hợp dùng `fmax`, giải mờ dùng trọng tâm (`centroid`).

Đối với pha xe, hệ fuzzy được tính hai lần, đổi vai trò nhu cầu trục được ưu tiên và trục cắt ngang. Các luật cụ thể được liệt kê trong mã nguồn và bảng dưới đây:

| Nhu cầu trục được ưu tiên | Nhu cầu trục cắt ngang | Kết quả |
|---|---|---|
| Thưa | Thưa | Rất ngắn |
| Thưa | Vừa | Ngắn |
| Thưa | Đông | Rất ngắn |
| Vừa | Thưa | Dài |
| Vừa | Vừa | Trung bình |
| Vừa | Đông | Ngắn |
| Đông | Thưa | Rất dài |
| Đông | Vừa | Dài |
| Đông | Đông | Trung bình |

Đồ thị mặt điều khiển mô tả thời lượng đèn xanh theo nhu cầu trung bình của hai trục. Biểu đồ và mô hình 3D dùng Plotly và Three.js từ CDN, vì vậy trình duyệt cần kết nối Internet để tải thư viện. Hoạt cảnh hỗ trợ phát/tạm dừng, đặt lại và điều chỉnh tốc độ.

## API

- `POST /api/intersection` — nhận `vehicles`, mỗi hướng gồm `total`, `left`, `right`; API trả thêm số xe `straight` được tính tự động.
- `POST /api/calculate` — endpoint tương thích cho mô hình hai hướng trước đây.
- `GET /api/charts` — dữ liệu biểu đồ hàm thuộc và mặt điều khiển Plotly.
- `GET /health` — kiểm tra trạng thái máy chủ.

Đầu vào thiếu, không phải số, không hữu hạn hoặc ngoài phạm vi 0–50 trả HTTP 400.

## Kiểm thử

```powershell
py -m pytest -q
```
