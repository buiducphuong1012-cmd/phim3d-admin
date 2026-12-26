# Phim3D Admin

Trang quản trị web phim Phim3D: dashboard (lượt xem, phim mới), danh sách phim (sửa, tạm ẩn, xoá),
tập phim (sửa, đổi số tập, tạm ẩn) và người dùng (sửa, chặn). Có giao diện sáng và tối.
FastAPI + HTML/CSS/JS thuần, chạy trên cổng 3002.

Không dùng chung code với **phim3d-web** và **phim3d-crawler**, chỉ dùng chung một database MongoDB:
xem [docs/MONGODB.md](docs/MONGODB.md).

```
phim3d-admin/
├─ admin/
│  ├─ main.py       đăng nhập, phục vụ trang
│  ├─ stats.py      số liệu dashboard
│  ├─ movies.py     tìm, sửa, tạm ẩn, xoá phim
│  ├─ episodes.py   sửa, tạm ẩn từng tập; đổi số, đổi thứ tự, tách/gộp phần
│  ├─ users.py      tìm, sửa, chặn người dùng
│  ├─ pages/        mỗi trang một file HTML: index.html (/), phim.html (/phim),
│  │                tap-phim.html (/phim/<id>), nguoi-dung.html (/nguoi-dung)
│  └─ static/       app.css, app.js (menu và phần dùng chung), theme.js (sáng/tối), dashboard.js, phim.js,
│                   tap-phim.js, nguoi-dung.js
├─ docs/MONGODB.md  cấu trúc database dùng chung
├─ Dockerfile, docker-compose.yml
├─ render.yaml      đưa lên Render
├─ start.sh, run-admin.bat   chạy không cần Docker
└─ .env.example     copy thành .env
```

## Chạy

```
copy .env.example .env          # điền MONGODB_URI (giống web và crawler) và ADMIN_PASSWORD
docker compose up -d --build    # http://localhost:3002
```

Không dùng Docker: bấm đúp `run-admin.bat`, hoặc `./start.sh` (Python 3.10 trở lên).

Mặc định chỉ mở được trên chính máy đang chạy. Muốn mở từ máy khác trong mạng thì đặt `ADMIN_BIND=0.0.0.0` trong `.env`
(chỉ dùng trong mạng tin cậy; đưa ra Internet thì phải có HTTPS).

## Đưa lên Render

1. Tạo repo git riêng (nên để private), push thư mục này lên. `.env` đã nằm trong `.gitignore`.
2. Render Dashboard → New → Blueprint → chọn repo. Render đọc `render.yaml` và hỏi `MONGODB_URI`, `ADMIN_PASSWORD`.
3. MongoDB Atlas → Network Access phải cho phép Render kết nối.

Trang này mở ra Internet, nên đặt `ADMIN_PASSWORD` dài và ngẫu nhiên. Đổi mật khẩu sau này: service → Environment.
Gói free ngủ sau 15 phút không dùng, lần mở lại chờ khoảng 1 phút. Các service free trong cùng workspace dùng chung 750 giờ/tháng.

## Cần bản web và crawler nào

Tạm ẩn, lượt xem theo ngày và chặn người dùng cần bản phim3d-web biết `hidden`, `view_stats` và `blocked`. Với bản web cũ
hơn, phim "tạm ẩn" vẫn hiện trên web, biểu đồ theo ngày để trống và người "bị chặn" vẫn đăng nhập được.

Tạm ẩn từng tập cần bản web biết `episodes[].hidden`. Đổi số tập cần bản crawler có `hf_path_for` (movies.py): với bản cũ hơn,
tải một tập mới vào số vừa bỏ trống sẽ **ghi đè video** của tập đã đổi số trên Hugging Face.

## Cách hoạt động

- **Lượt xem**: mỗi lần trang xem phim được mở là 1 lượt, tải lại trang hay chuyển tập cũng tính. Số theo ngày chỉ có từ lúc
  web bắt đầu ghi. Phim mẫu không được tính vì số của chúng được đặt sẵn.
- **Tạm ẩn**: phim biến mất khỏi mọi chỗ trên web, dữ liệu giữ nguyên, bấm **Hiện lại** là như cũ. Ai có sẵn link video
  trực tiếp trên Hugging Face thì vẫn mở được.
- **Sửa**: đổi tên không làm đổi đường dẫn `/phim/...`.
- **Tạm ẩn tập**: tập biến mất khỏi danh sách tập, link thẳng, tập tiếp theo, lịch sử xem và thông báo. Ẩn hết mọi tập thì web
  coi như phim chưa có tập và không hiện phim. Crawler tải lại tập đang ẩn thì tập vẫn ẩn.
- **Đổi số tập, tách phần**: đổi trên trang trước, bấm **Lưu thay đổi** mới ghi, tất cả trong một lần. Gõ số đã có tập thì tập được
  chen vào chỗ đó, các tập khác dồn đi, không ghi đè. MongoDB có transaction (Atlas, replica set) thì được hết hoặc không
  đổi gì; MongoDB một máy lẻ thì số tập vẫn trọn vẹn, nhưng mất điện đúng lúc lưu thì lịch sử xem có thể còn số cũ. Lịch sử xem,
  thông báo, bình luận, báo lỗi và job crawler đi theo tập. Tên mặc định "Tập N" đổi theo số, tên tự đặt giữ nguyên.
  Tập chuyển sang phần khác giữ ngày ra mắt đang hiện.
  Link cũ tới số tập cũ sẽ mở tập đang mang số đó. Không đổi được khi crawler đang tải đúng tập này.
- **Xoá**: không lấy lại được. Mất cả bình luận, lịch sử xem, thông báo, báo lỗi và lượt xem của phim. Video trên Hugging Face
  **không** bị xoá; danh sách file nằm trong collection `deleted_movies`. Không xoá được khi crawler đang tải tập của phim đó.
- **Chặn người dùng**: bị đăng xuất ngay và không đăng nhập được nữa; dữ liệu giữ nguyên, bỏ chặn là dùng lại như cũ. Web cho
  khách xem phim và bình luận nên người bị chặn vẫn làm được như khách, hoặc đăng ký tài khoản khác bằng email khác.

## Thêm trang mới

1. Tạo `admin/pages/<tên>.html` (chép từ `index.html`, đổi tiêu đề và file JS cuối trang) và `admin/static/<tên>.js`.
2. Thêm đường dẫn vào `PAGES` trong `admin/main.py` và một dòng vào `MENU` trong `admin/static/app.js`.

## Bảo mật

- `.env` nằm trong `.gitignore`, không commit.
- Mọi trang và API đều cần `ADMIN_USER`/`ADMIN_PASSWORD`. Chưa đặt mật khẩu thì không vào được.
- Nhập sai 10 lần trong 10 phút thì IP đó bị chặn 10 phút (tổng mọi IP: 200 lần).
