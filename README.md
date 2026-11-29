# Điều phối giao thông ngã tư — CNN từ đầu & Logic mờ Mamdani

Ứng dụng Flask kết hợp hai chức năng nghiên cứu học thuật:
1. **Chức năng 1 — Mô phỏng giao lộ 3D & Hệ suy diễn mờ Mamdani**: Nhận lưu lượng xe 4 hướng (Bắc, Nam, Đông, Tây), tính lịch pha đèn tối ưu bằng 9 luật mờ Mamdani, so sánh hiệu quả với đèn chu kỳ cố định (35s/pha), hiển thị biểu đồ Plotly và hoạt cảnh 3D tương tác (Three.js + OrbitControls).
2. **Chức năng 2 — Mạng CNN tự xây dựng từ đầu bằng NumPy (`cnn_traffic.py`)**: Tự cài đặt toàn bộ `Conv2D`, `ReLU`, `MaxPool2D`, `Flatten`, `Dense`, `Dropout`, `Softmax`, lan truyền ngược (`Backpropagation`) và bộ tối ưu `Adam` thuần NumPy (không dùng PyTorch/TensorFlow) để nhận diện mật độ (`Thưa`, `Vừa`, `Đông`), ước lượng số xe (0–50) và trực quan hóa bản đồ đặc trưng (Feature Maps) từ ảnh camera giả lập hoặc ảnh thật, sau đó đẩy trực tiếp sang mô phỏng Fuzzy & 3D.

> Đây là mô hình học thuật, không kết nối phần cứng điều khiển đèn giao thông thật.

## Chạy trên Windows

Yêu cầu Python 3.11+.

```powershell
cd D:\DETAI
py -m venv .venv
.\.venv\Scripts\Activate.ps1
py -m pip install -r requirements.txt
py app.py
```

Mở `http://127.0.0.1:5000` (hoặc cổng được Flask in ra trong terminal) và giữ cửa sổ terminal chạy máy chủ mở. Không mở `templates\index.html` trực tiếp bằng Live Server.

## Chức năng 1: Mô hình giao thông & Cải tiến 3D

Với mỗi hướng Bắc, Nam, Đông, Tây, nhập số nguyên từ 0–50:
- Tổng số xe đang chờ, số xe rẽ trái và rẽ phải (xe đi thẳng được tự tính).
- Có các **kịch bản mẫu** nhanh (`Cao điểm B–N`, `Cao điểm Đ–T`, `Kẹt xe 4 hướng`, `Đêm vắng`, `Ngẫu nhiên`) và bảng **so sánh thời gian chờ trung bình** giữa Fuzzy Mamdani với đèn chu kỳ cố định 35s.

Cải tiến hoạt cảnh 3D (`static/simulator.js`):
- **Điều khiển camera tự do**: Hỗ trợ xoay/zoom/pan bằng chuột (`OrbitControls`) và 3 góc nhìn nhanh (`Góc nghiêng 3D`, `Từ trên cao`, `Góc phố`).
- **Đúng làn & Chống đâm xuyên**: Xe xếp vào đúng làn rẽ trái/đi thẳng/rẽ phải trước vạch dừng và giữ khoảng cách an toàn chống chồng xe.
- **Đa dạng phương tiện & Tín hiệu**: Kết hợp xe máy, ô tô con, xe buýt với đèn phanh đỏ khi dừng, đèn xi-nhan nhấp nháy khi rẽ, cột đèn cần vươn có bảng đếm ngược LED và đèn người đi bộ.

## Chức năng 2: Mạng CNN thuần NumPy từ đầu

Kiến trúc trong `cnn_traffic.py` (đầu vào `3 × 32 × 32` RGB):
- `Conv2D(3 → 8, 3×3, pad=1)` → `ReLU` → `MaxPool2D(2×2)`
- `Conv2D(8 → 16, 3×3, pad=1)` → `ReLU` → `MaxPool2D(2×2)`
- `Flatten(1024)` → `Dense(1024 → 32)` → `ReLU` → `Dropout(0.2)`
- Hai đầu ra đồng thời: `Softmax(3)` phân loại mật độ (`Thưa`, `Vừa`, `Đông`) và `Sigmoid × 50` ước lượng số xe.

Trên giao diện tab **CNN từ đầu**, bạn có thể:
- Huấn luyện lại mạng CNN từ đầu với `Epochs`, `Learning rate`, `Số mẫu` tùy chỉnh và xem đồ thị Loss/Accuracy cùng Ma trận nhầm lẫn.
- Sinh ảnh camera giả lập hoặc tải ảnh giao thông thật (`.jpg`, `.png`, `.webp`) để xem 24 bản đồ đặc trưng (`Conv1` và `Conv2`).
- Chạy pipeline 4 hướng (Bắc, Nam, Đông, Tây) và bấm **Đẩy sang Mô phỏng Fuzzy & 3D** để nối kết quả từ CNN sang điều phối đèn giao thông.

## Hệ fuzzy

Đầu vào xe của hệ Mamdani nằm trong 0–50 (`Thưa`, `Vừa`, `Đông`); đầu ra nằm trong 10–120 giây (`Rất ngắn`, `Ngắn`, `Trung bình`, `Dài`, `Rất dài`), giải mờ trọng tâm (`centroid`).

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

## API

- `POST /api/intersection` — nhận `vehicles`, trả lịch pha đèn Fuzzy và bảng so sánh với đèn cố định.
- `POST /api/calculate` — endpoint tương thích cho mô hình hai hướng trước đây.
- `GET /api/charts` — dữ liệu biểu đồ hàm thuộc và mặt điều khiển Plotly.
- `GET /api/cnn/status` — thông tin kiến trúc và độ chính xác mô hình CNN.
- `POST /api/cnn/train` — huấn luyện lại CNN từ đầu bằng NumPy.
- `POST /api/cnn/sample` — sinh ảnh camera mẫu (1 hướng hoặc 4 hướng) và chạy CNN dự đoán.
- `POST /api/cnn/predict` — dự đoán 1 ảnh `32×32×3` và trả về Feature Maps.
- `POST /api/cnn/predict-intersection` — dự đoán bộ 4 ảnh giao lộ và tùy chọn tính luôn lịch pha đèn Fuzzy.
- `GET /health` — kiểm tra trạng thái máy chủ.

## Kiểm thử

```powershell
py -m pytest -q
```
