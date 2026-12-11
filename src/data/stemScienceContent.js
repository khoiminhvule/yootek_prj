export const KHTN_SCIENCE_TOPICS = [
  {
    id: "pm25-size",
    title: "Bụi mịn PM2.5 là gì?",
    subtitle: "Bụi này nhỏ đến mức nào?",
    icon: "wind",
    accent: "sky",
    summary:
      "PM2.5 là những hạt bụi cực nhỏ, nhỏ hơn sợi tóc của bạn khoảng 30 lần. Mắt thường không nhìn thấy, nhưng khi hít vào, chúng có thể len sâu vào phổi.",
    visualKind: "size-compare",
    visualTitle: "Bảng so sánh (1 µm = một phần nghìn milimét):",
    visualItems: [
      { label: "Sợi tóc người", value: "khoảng 70 µm", pct: 100, tone: "neutral" },
      { label: "Bụi thô PM10 (phấn hoa, bụi đường)", value: "nhỏ hơn 10 µm", pct: 34, tone: "warn" },
      { label: "Bụi mịn PM2.5 (khói xe, khói đốt rơm rạ)", value: "nhỏ hơn 2,5 µm", pct: 12, tone: "danger" }
    ],
    keyPoints: [
      {
        label: "Bụi mịn đến từ đâu?",
        text: "Từ khói xe máy, ô tô, bụi công trình xây dựng, khói đốt rác và đốt rơm rạ."
      },
      {
        label: "Em tự bảo vệ mình thế nào?",
        text: "Đeo khẩu trang khi bụi nhiều, đóng cửa lúc ngoài đường đông xe, và dùng máy lọc không khí có màng lọc HEPA (loại màng giữ lại được cả bụi rất nhỏ)."
      }
    ]
  },
  {
    id: "co2-classroom",
    title: "Khí CO₂ trong phòng kín",
    subtitle: "Mỗi lần thở ra, ta thải ra khí CO₂",
    icon: "cloud",
    accent: "violet",
    summary:
      "Khi thở ra, chúng ta thải ra khí CO₂, loại khí không màu, không mùi. Lớp có 35–45 bạn mà đóng kín cửa thì CO₂ tăng rất nhanh. Khi vượt khoảng 1.000 ppm, ta dễ thấy mệt, buồn ngủ và khó tập trung.",
    extraNote: "(ppm là đơn vị đo: 1.000 ppm nghĩa là cứ 1 triệu phần không khí thì có 1.000 phần là CO₂.)",
    visualKind: "co2-levels",
    visualTitle: "Các mức CO₂:",
    visualItems: [
      { label: "400–600 ppm", value: "Trong lành như ngoài trời", pct: 28, tone: "good" },
      { label: "600–1.000 ppm", value: "Bình thường trong lớp học", pct: 52, tone: "mod" },
      { label: "1.000–1.500 ppm", value: "Hơi bí, bắt đầu khó tập trung", pct: 78, tone: "warn" },
      { label: "Trên 1.500 ppm", value: "Ngột ngạt, cần mở cửa và bật quạt ngay!", pct: 100, tone: "danger" }
    ],
    keyPoints: [
      {
        label: "Vì sao ta không nhận ra ngay?",
        text: "CO₂ không có mùi nên ta không \"ngửi\" thấy được. Ta chỉ thấy hơi đau đầu hoặc buồn ngủ mà không biết là do không khí trong phòng đã cũ. Cảm biến sẽ \"ngửi\" giúp chúng ta."
      },
      {
        label: "Cách làm đơn giản",
        text: "Mở cửa sổ, cửa ra vào vào giờ ra chơi, hoặc bật quạt thông gió khi cảm biến báo CO₂ cao. Chỉ nên mở cửa khi không khí ngoài trời đang tốt (AQI màu xanh)."
      }
    ]
  },
  {
    id: "aqi-scale",
    title: "Thang đo chất lượng không khí AQI",
    subtitle: "Đọc nhanh không khí hôm nay bằng màu sắc",
    icon: "activity",
    accent: "emerald",
    summary:
      "AQI giống như \"điểm số\" của không khí: số càng cao thì không khí càng ô nhiễm. Thang này chia thành 4 mức màu từ Tốt đến Nguy hại, giúp ta biết hôm nay có nên tập thể dục ngoài trời hay không.",
    visualKind: "aqi-scale",
    visualItems: [
      { range: "0–50", label: "Tốt", note: "Thoải mái học tập và vui chơi ngoài trời", tone: "good" },
      { range: "51–100", label: "Trung bình", note: "Tạm ổn, bạn nào hay ho hoặc hắt hơi nên chú ý", tone: "mod" },
      { range: "101–150", label: "Kém", note: "Hạn chế chạy nhảy mạnh ngoài trời, bật quạt lọc", tone: "warn" },
      { range: "Trên 150", label: "Nguy hại", note: "Ở trong nhà, đóng cửa; nếu ra ngoài thì đeo khẩu trang lọc bụi", tone: "danger" }
    ],
    keyPoints: [
      {
        label: "Xem màu mỗi ngày",
        text: "Nhìn màu AQI trước giờ thể dục hoặc ra chơi để nhà trường chọn hoạt động phù hợp."
      },
      {
        label: "Mốc dùng trong bài thực hành",
        text: "Để dễ quan sát, chúng ta chọn mốc báo động là PM2.5 bằng 100 và 150 µg/m³, CO₂ bằng 1.000 và 1.500 ppm. (µg/m³ là lượng bụi có trong mỗi mét khối không khí.)"
      }
    ]
  },
  {
    id: "microclimate-hysteresis",
    title: "Nhiệt độ, độ ẩm và quạt thông minh",
    subtitle: "Vì sao quạt cần một \"vùng chờ\"?",
    icon: "thermometer",
    accent: "amber",
    summary:
      "Lớp học dễ chịu khi nhiệt độ khoảng 24–28°C và độ ẩm 50–70% (độ ẩm là lượng hơi nước trong không khí). Khi cho quạt tự động chạy, ta cần một \"vùng chờ\" (tên khoa học là vùng trễ) để quạt không bật rồi tắt liên tục.",
    extraNote:
      "Hãy nghĩ đến điều hòa: nếu nó bật ở 28°C và tắt cũng đúng ở 28°C, thì nhiệt độ chỉ nhích lên xuống một chút là điều hòa nhấp nháy liên tục. Vì vậy ta cho nó bật ở mức cao và chỉ tắt khi đã mát hẳn.",
    visualKind: "hysteresis-band",
    visualTitle: "Quy tắc của quạt trong trạm:",
    visualItems: [
      { label: "Bật quạt", value: "khi PM2.5 > 100, CO₂ > 1.000 hoặc nhiệt độ > 32°C", tone: "warn" },
      {
        label: "Giữ nguyên (vùng chờ)",
        value: "khi PM2.5 từ 80 đến 100, quạt đang bật thì cứ bật, đang tắt thì cứ tắt",
        tone: "mod"
      },
      { label: "Tắt quạt", value: "khi PM2.5 < 80, CO₂ < 850 và nhiệt độ < 30°C", tone: "good" }
    ],
    keyPoints: [
      {
        label: "Quạt và màng lọc HEPA khác nhau thế nào?",
        text: "Quạt thông gió đẩy khí CO₂ và không khí nóng ra ngoài. Còn muốn giảm bụi mịn PM2.5 thì cần thêm màng lọc HEPA để giữ bụi lại."
      },
      {
        label: "Lợi ích của vùng chờ",
        text: "Quạt đỡ ồn, đỡ hỏng và tiết kiệm điện hơn."
      }
    ]
  }
];

export const STEM_QUIZ_QUESTIONS = [
  {
    id: "q1-pm25",
    question: "Câu 1. Bụi mịn PM2.5 nhỏ cỡ nào so với sợi tóc của em (khoảng 70 µm)?",
    options: [
      "Lớn gấp đôi sợi tóc",
      "Nhỏ hơn sợi tóc khoảng 30 lần",
      "To bằng sợi tóc",
      "To bằng hạt cát nhỏ"
    ],
    correctIndex: 1,
    explanation: "70 chia cho 2,5 được khoảng 28, tức là nhỏ hơn khoảng 30 lần."
  },
  {
    id: "q2-co2",
    question: "Câu 2. Vì sao ngồi lâu trong lớp đông người, đóng kín cửa thì ta thấy mệt và buồn ngủ?",
    options: [
      "Vì khí CO₂ có mùi hắc rất khó chịu",
      "Vì bóng đèn trong phòng hút hết khí oxy",
      "Vì mọi người thở ra CO₂, phòng kín không có gió để đẩy ra nên CO₂ tăng cao",
      "Vì độ ẩm không khí giảm xuống 0%"
    ],
    correctIndex: 2,
    explanation: "CO₂ không có mùi. Phòng kín khiến CO₂ ở lại và tăng lên, nên ta thấy mệt và buồn ngủ."
  },
  {
    id: "q3-aqi",
    question: "Câu 3. Trạm đo được PM2.5 = 185 µg/m³ và AQI chuyển sang màu đỏ (Nguy hại). Em nên làm gì?",
    options: [
      "Chạy bộ ngoài sân trường thật lâu cho khỏe",
      "Ở trong nhà, đóng cửa; nếu ra ngoài thì đeo khẩu trang lọc bụi",
      "Mở hết cửa sổ hướng ra đường đông xe cộ",
      "Không cần để ý vì bầu trời vẫn sáng"
    ],
    correctIndex: 1,
    explanation: "AQI màu đỏ nghĩa là không khí ngoài trời đang rất xấu, nên cần ở trong nhà và đóng cửa."
  },
  {
    id: "q4-hysteresis",
    question:
      "Câu 4. Quạt được cài đặt: \"bụi trên 100 thì bật, từ 100 trở xuống thì tắt\", không có vùng chờ. Khi bụi cứ lên xuống quanh mức 100, quạt sẽ ra sao?",
    options: [
      "Bật tắt liên tục, gây ồn và nhanh hỏng",
      "Quạt quay nhanh gấp 10 lần bình thường",
      "Màn hình LCD tự tắt",
      "Cảm biến ngừng đo CO₂"
    ],
    correctIndex: 0,
    explanation: "Bụi dao động quanh mốc 100 thì quạt sẽ bật tắt liên tục. Vùng chờ sinh ra để tránh chuyện này."
  }
];
