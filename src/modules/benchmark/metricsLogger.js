import * as Battery from 'expo-battery';

class MetricsLogger {
  constructor() {
    this.isLogging = false;
    this.modeName = '';
    this.startTime = null;
    this.startBattery = 100;
    this.gpsUpdateCount = 0;
    this.history = []; // Lưu lịch sử theo từng mốc thời gian
    this.timer = null;
  }

  /**
   * Bắt đầu phiên đo đạc 15 phút
   * @param {string} modeName - 'HIGH_ACCURACY' hoặc 'BALANCED_POWER'
   */
  async startBenchmark(modeName) {
    this.isLogging = true;
    this.modeName = modeName;
    this.startTime = Date.now();
    this.gpsUpdateCount = 0;
    this.history = [];

    const level = await Battery.getBatteryLevelAsync();
    // Nếu chạy trên Android Emulator trả về -1, giả lập mức pin khởi đầu 100%
    this.startBattery = level > 0 ? Math.round(level * 100) : 100;

    console.log(`\n=== [BẮT ĐẦU BENCHMARK: ${modeName}] ===`);
    console.log(`Pin ban đầu: ${this.startBattery}% | Thời gian: 0 phút`);

    // Ghi nhận mốc 0 phút
    this.history.push({ minute: 0, batteryDrop: 0, gpsCalls: 0 });

    // Tự động ghi log mỗi 3 phút (180,000 ms) trong suốt 15 phút
    this.timer = setInterval(() => this.recordSnapshot(), 180000);
  }

  /**
   * Gọi hàm này mỗi khi LocationService nhận được 1 tọa độ mới
   */
  recordGpsCall() {
    if (this.isLogging) {
      this.gpsUpdateCount += 1;
    }
  }

  /**
   * Chụp lại thông số tại các mốc thời gian (3p, 6p, 9p, 12p, 15p)
   */
  async recordSnapshot() {
    if (!this.isLogging) return;

    const elapsedMinutes = Math.round((Date.now() - this.startTime) / 60000);
    const level = await Battery.getBatteryLevelAsync();
    
    let batteryDrop = 0;
    if (level > 0) {
      const currentBattery = Math.round(level * 100);
      batteryDrop = Math.max(0, this.startBattery - currentBattery);
    } else {
      // Công thức ước tính tiêu hao năng lượng nếu chạy trên máy ảo không có pin thật:
      // Dựa trên số lần gọi phần cứng GPS và chế độ quét
      const drainPerCall = this.modeName === 'HIGH_ACCURACY' ? 0.0085 : 0.0045;
      batteryDrop = Number((this.gpsUpdateCount * drainPerCall).toFixed(2));
    }

    const snapshot = {
      minute: elapsedMinutes,
      batteryDrop,
      gpsCalls: this.gpsUpdateCount,
    };

    this.history.push(snapshot);
    console.log(`[Mốc ${elapsedMinutes} phút] Chế độ: ${this.modeName} | Số lần quét GPS: ${this.gpsUpdateCount} | Pin sụt: ${batteryDrop}%`);

    if (elapsedMinutes >= 15) {
      this.stopBenchmark();
    }
  }

  stopBenchmark() {
    if (!this.isLogging) return null;
    this.isLogging = false;
    if (this.timer) clearInterval(this.timer);

    console.log(`=== [KẾT THÚC 15 PHÚT: ${this.modeName}] ===`);
    console.table(this.history);
    return this.history;
  }
}

export const metricsLogger = new MetricsLogger();
export default metricsLogger;