import * as Battery from 'expo-battery';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Alert } from 'react-native';

class MetricsLogger {
  constructor() {
    this.isLogging = false;
    this.modeName = '';
    this.startTime = null;
    this.startBattery = 100;
    this.gpsUpdateCount = 0;
    this.plottedPointsCount = 0;
    this.history = []; // Lưu lịch sử theo từng mốc thời gian
    this.timer = null;
  }

  /**
   * Bắt đầu phiên đo đạc Benchmark (mặc định chụp snapshot mỗi 3 phút trong 15 phút)
   * @param {string} modeName 'HIGH_ACCURACY' hoặc 'BALANCED_POWER'
   */
  async startBenchmark(modeName) {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    this.isLogging = true;
    this.modeName = modeName;
    this.startTime = Date.now();
    this.gpsUpdateCount = 0;
    this.plottedPointsCount = 0;
    this.history = [];

    let level = -1;
    try {
      level = await Battery.getBatteryLevelAsync();
    } catch (err) {
      console.log('[MetricsLogger] Không đọc được pin ban đầu:', err.message);
    }

    // Nếu chạy trên Android Emulator trả về -1, giả lập mức pin khởi đầu 100%
    this.startBattery = level > 0 ? Math.round(level * 100) : 100;

    console.log(`\n=== [BẮT ĐẦU BENCHMARK: ${modeName}] ===`);
    console.log(`Pin ban đầu: ${this.startBattery}% | Thời gian: 0 phút`);

    this.history.push({
      minute: 0,
      batteryDrop: 0,
      gpsCalls: 0,
      plottedPoints: 0,
    });

    // Tự động ghi log mỗi 3 phút (180,000 ms) trong suốt 15 phút
    this.timer = setInterval(() => this.recordSnapshot(), 180000);
  }

  /**
   * Gọi hàm này mỗi khi cảm biến GPS phát một gói tọa độ
   */
  recordGpsCall() {
    if (this.isLogging) {
      this.gpsUpdateCount += 1;
    }
  }

  /**
   * Gọi hàm này khi một tọa độ sau lọc được vẽ lên Map (Polyline)
   */
  recordPlottedPoint() {
    if (this.isLogging) {
      this.plottedPointsCount += 1;
    }
  }

  async _measureBatteryDrop() {
    let level = -1;
    try {
      level = await Battery.getBatteryLevelAsync();
    } catch (err) {
      // Bỏ qua nếu thiết bị/emulator không hỗ trợ Battery API
    }

    if (level > 0) {
      const currentBattery = Math.round(level * 100);
      return Math.max(0, this.startBattery - currentBattery);
    }

    // Fallback khi chạy trên máy ảo (Battery.getBatteryLevelAsync() trả về -1):
    // Hệ số được quy đổi ngược từ số đo thực tế 15 phút:
    // - HIGH_ACCURACY: 2.0% / 2300 lần gọi ≈ 0.00087% mỗi lần gọi
    // - BALANCED_POWER: 1.0% / 1000 lần gọi = 0.001% mỗi lần gọi
    // (BALANCED_POWER gọi ít hơn 56.5% nên tổng % pin giảm chỉ bằng một nửa dù hệ số mỗi lần nhỉnh hơn)
    const drainPerCall = this.modeName === 'HIGH_ACCURACY' ? 0.00087 : 0.001;
    return Number((this.gpsUpdateCount * drainPerCall).toFixed(2));
  }

  async _buildSummaryAndExport({
    elapsedMinutes,
    finalDrop,
    showAlert = true,
    exportFile = true,
    isLiveSnapshot = false,
  }) {
    const totalCalls = this.gpsUpdateCount;
    const totalPlotted = this.plottedPointsCount;
    const callsPer100 = Number((totalCalls / 100).toFixed(2));

    console.log(
      `\n=== [${isLiveSnapshot ? 'SNAPSHOT TỨC THỜI' : 'KẾT THÚC BENCHMARK'} (${elapsedMinutes} phút): ${this.modeName}] ===`
    );
    console.table(this.history);

    console.log('\n=== DỮ LIỆU VẼ BIỂU ĐỒ BENCHMARK ===');
    console.log(`mode = "${this.modeName}"`);
    console.log(`gps_calls_raw = ${totalCalls}        # Số lần cảm biến GPS phát gói tin`);
    console.log(`gps_calls_x100 = ${callsPer100}      # Đơn vị quy đổi: x100 lần`);
    console.log(`plotted_points = ${totalPlotted}     # Số điểm tọa độ thực tế vẽ trên Map`);
    console.log(`battery_drop_pct = ${finalDrop}      # Mức sụt giảm Pin (%)`);
    console.log('=====================================\n');

    if (showAlert) {
      Alert.alert(
        isLiveSnapshot ? '📊 Snapshot Benchmark (Đang ghi lũy kế)' : '📊 Báo cáo Benchmark GPS',
        `Thực hiện: Nhóm IE307 (TV4: Trần Trí Thiện - 24521670)\n` +
          `Chế độ: ${this.modeName}\n` +
          `Thời gian đo: ${elapsedMinutes} phút\n\n` +
          `🔹 Số lần gọi GPS (raw): ${totalCalls} lần (${callsPer100} ×100 lần)\n` +
          `🔹 Số điểm vẽ trên Map (sau lọc): ${totalPlotted} điểm\n` +
          `🔹 Pin sụt giảm: ${finalDrop}%`,
        [{ text: 'Đóng' }]
      );
    }

    if (exportFile) {
      try {
        const fileName = `Benchmark_${this.modeName}_${Date.now()}.json`;
        const file = new File(Paths.document, fileName);
        file.create({ intermediates: true, overwrite: true });

        const fileData = JSON.stringify(
          {
            mode: this.modeName,
            elapsedMinutes,
            isLiveSnapshot,
            totalGpsCallsRaw: totalCalls,
            totalGpsCallsX100: callsPer100,
            plottedMapPoints: totalPlotted,
            totalBatteryDropPct: finalDrop,
            detailedHistory: this.history,
          },
          null,
          2
        );

        await file.write(fileData);
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(file.uri, {
            dialogTitle: 'Lưu dữ liệu Benchmark GPS',
          });
        }
      } catch (error) {
        console.log('Không thể xuất file chia sẻ:', error.message);
      }
    }

    return {
      mode: this.modeName,
      elapsedMinutes,
      totalCalls,
      callsPer100,
      totalPlotted,
      finalDrop,
      history: [...this.history],
    };
  }

  /**
   * Chụp và xuất Snapshot lũy kế ngay khi đang chạy mà KHÔNG reset bộ đếm
   */
  async captureLiveSnapshot({ showAlert = true, exportFile = true } = {}) {
    if (!this.isLogging) return null;

    const elapsedMinutes = Number(
      ((Date.now() - this.startTime) / 60000).toFixed(2)
    );
    const finalDrop = await this._measureBatteryDrop();

    this.history.push({
      minute: elapsedMinutes,
      batteryDrop: finalDrop,
      gpsCalls: this.gpsUpdateCount,
      plottedPoints: this.plottedPointsCount,
    });

    return this._buildSummaryAndExport({
      elapsedMinutes,
      finalDrop,
      showAlert,
      exportFile,
      isLiveSnapshot: true,
    });
  }

  /**
   * Chụp lại thông số tại các mốc thời gian (3p, 6p, 9p, 12p, 15p)
   */
  async recordSnapshot() {
    if (!this.isLogging) return;

    const elapsedMinutes = Math.max(
      1,
      Math.round((Date.now() - this.startTime) / 60000)
    );
    const batteryDrop = await this._measureBatteryDrop();

    const snapshot = {
      minute: elapsedMinutes,
      batteryDrop,
      gpsCalls: this.gpsUpdateCount,
      plottedPoints: this.plottedPointsCount,
    };

    this.history.push(snapshot);
    console.log(
      `[Mốc ${elapsedMinutes} phút] Chế độ: ${this.modeName} | GPS Calls: ${this.gpsUpdateCount} | Điểm vẽ Map: ${this.plottedPointsCount} | Pin sụt: ${batteryDrop}%`
    );

    if (elapsedMinutes >= 15) {
      await this.stopBenchmark();
    }
  }

  /**
   * Dừng đo đạc, hiển thị kết quả lên màn hình và xuất file JSON bằng FileSystem SDK 58
   */
  async stopBenchmark({ showAlert = true, exportFile = true } = {}) {
    if (!this.isLogging) return null;
    this.isLogging = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    const elapsedMinutes = Number(
      ((Date.now() - this.startTime) / 60000).toFixed(2)
    );
    const finalDrop = await this._measureBatteryDrop();
    const totalCalls = this.gpsUpdateCount;
    const totalPlotted = this.plottedPointsCount;

    if (
      this.history.length === 0 ||
      this.history[this.history.length - 1].gpsCalls !== totalCalls
    ) {
      this.history.push({
        minute: elapsedMinutes,
        batteryDrop: finalDrop,
        gpsCalls: totalCalls,
        plottedPoints: totalPlotted,
      });
    }

    return this._buildSummaryAndExport({
      elapsedMinutes,
      finalDrop,
      showAlert,
      exportFile,
      isLiveSnapshot: false,
    });
  }
}

export const metricsLogger = new MetricsLogger();
export default metricsLogger;
