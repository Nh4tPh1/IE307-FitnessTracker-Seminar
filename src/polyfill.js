/**
 * Polyfill for React Native / Hermes environment in Expo SDK 58
 * 
 * Khắc phục lỗi: [runtime not ready]: TypeError: Cannot read property 'EventEmitter' of undefined
 * Nguyên nhân: Trong Hermes trên Android, `window` là undefined khiến hàm `ensureNativeModulesAreInstalled()`
 * của expo-modules-core thoát sớm (return early) trước khi kịp khởi tạo `globalThis.expo.EventEmitter`.
 */

// 1. Polyfill window để tránh hàm kiểm tra native của Expo bỏ qua TurboModules
if (typeof window === 'undefined') {
  global.window = globalThis;
}

// 2. Thử kích hoạt native TurboModule nếu đang chạy trên runtime có hỗ trợ
try {
  const { TurboModuleRegistry } = require('react-native');
  const expoCore = TurboModuleRegistry.get('ExpoModulesCore');
  if (expoCore && typeof expoCore.installModules === 'function') {
    expoCore.installModules();
  }
} catch (e) {
  // Bỏ qua nếu môi trường không có TurboModule
}

// 3. Định nghĩa class EventEmitter chuẩn dùng làm fallback khi native JSI chưa kịp mount
class EventEmitterPolyfill {
  listeners = new Map();

  addListener(eventName, listener) {
    if (!this.listeners.has(eventName)) {
      this.listeners.set(eventName, new Set());
    }
    this.listeners.get(eventName).add(listener);
    return {
      remove: () => {
        this.removeListener(eventName, listener);
      },
    };
  }

  removeListener(eventName, listener) {
    this.listeners.get(eventName)?.delete(listener);
  }

  removeAllListeners(eventName) {
    if (eventName) {
      this.listeners.get(eventName)?.clear();
    } else {
      this.listeners.clear();
    }
  }

  emit(eventName, ...args) {
    const set = this.listeners.get(eventName);
    if (set) {
      set.forEach((listener) => {
        try {
          listener(...args);
        } catch (error) {
          console.error(error);
        }
      });
    }
  }

  listenerCount(eventName) {
    return this.listeners.get(eventName)?.size ?? 0;
  }

  startObserving() {}
  stopObserving() {}
}

class NativeModulePolyfill extends EventEmitterPolyfill {}
class SharedObjectPolyfill extends EventEmitterPolyfill {
  release() {}
}
class SharedRefPolyfill extends SharedObjectPolyfill {
  nativeRefType = 'unknown';
}

// 4. Đảm bảo globalThis.expo và globalThis.expo.EventEmitter luôn tồn tại
if (!globalThis.expo) {
  globalThis.expo = {
    EventEmitter: EventEmitterPolyfill,
    NativeModule: NativeModulePolyfill,
    SharedObject: SharedObjectPolyfill,
    SharedRef: SharedRefPolyfill,
    modules: {},
  };
} else {
  if (!globalThis.expo.EventEmitter) {
    globalThis.expo.EventEmitter = EventEmitterPolyfill;
  }
  if (!globalThis.expo.NativeModule) {
    globalThis.expo.NativeModule = NativeModulePolyfill;
  }
  if (!globalThis.expo.SharedObject) {
    globalThis.expo.SharedObject = SharedObjectPolyfill;
  }
  if (!globalThis.expo.SharedRef) {
    globalThis.expo.SharedRef = SharedRefPolyfill;
  }
  if (!globalThis.expo.modules) {
    globalThis.expo.modules = {};
  }
}
