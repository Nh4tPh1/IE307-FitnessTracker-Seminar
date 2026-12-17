
import React, { useEffect, useState } from 'react';

import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  colors,
  radius,
  spacing,
} from '../theme/tokens';

import type {
  WorkoutActivityFilter,
  WorkoutDateRangeFilter,
  WorkoutHistoryFilters,
} from '../services/database/localDb';

interface FilterBottomSheetProps {
  visible: boolean;
  initialFilters: WorkoutHistoryFilters;
  onApply: (filters: WorkoutHistoryFilters) => void;
  onCancel: () => void;
}

const ACTIVITY_OPTIONS: {
  label: string;
  value: WorkoutActivityFilter;
}[] = [
  { label: 'Tất cả', value: 'ALL' },
  { label: 'Đi bộ', value: 'WALK' },
  { label: 'Chạy bộ', value: 'RUN' },
  { label: 'Đạp xe', value: 'BIKE' },
];

const DATE_OPTIONS: {
  label: string;
  value: WorkoutDateRangeFilter;
}[] = [
  { label: 'Tất cả thời gian', value: 'ALL' },
  { label: '7 ngày gần đây', value: 'LAST_7_DAYS' },
  { label: '30 ngày gần đây', value: 'LAST_30_DAYS' },
  { label: '90 ngày gần đây', value: 'LAST_90_DAYS' },
];

export default function FilterBottomSheet({
  visible,
  initialFilters,
  onApply,
  onCancel,
}: FilterBottomSheetProps) {
  // Trạng thái nháp, chưa ảnh hưởng đến màn hình chính.
  const [draftFilters, setDraftFilters] =
    useState<WorkoutHistoryFilters>(initialFilters);

  // Mỗi lần mở Sheet, lấy trạng thái filter đang được áp dụng.
  useEffect(() => {
    if (visible) {
      setDraftFilters(initialFilters);
    }
  }, [visible, initialFilters]);

  const handleApply = () => {
    onApply(draftFilters);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={styles.overlay}>
        {/* Chạm ra ngoài để đóng mà không áp dụng */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel="Đóng bộ lọc"
        />

        <View style={styles.sheet}>
          <View style={styles.handle} />

          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.title}>Bộ lọc lịch sử</Text>

            <Pressable
              onPress={onCancel}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Đóng"
            >
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.content}
          >
            {/* Lọc môn tập */}
            <Text style={styles.sectionTitle}>
              Môn tập
            </Text>

            <View style={styles.optionsContainer}>
              {ACTIVITY_OPTIONS.map((option) => {
                const selected =
                  draftFilters.activityType === option.value;

                return (
                  <Pressable
                    key={option.value}
                    onPress={() => {
                      setDraftFilters((current) => ({
                        ...current,
                        activityType: option.value,
                      }));
                    }}
                    style={[
                      styles.option,
                      selected && styles.optionSelected,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text
                      style={[
                        styles.optionText,
                        selected && styles.optionTextSelected,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Lọc thời gian */}
            <Text style={styles.sectionTitle}>
              Khoảng thời gian
            </Text>

            <View style={styles.dateOptions}>
              {DATE_OPTIONS.map((option) => {
                const selected =
                  draftFilters.dateRange === option.value;

                return (
                  <Pressable
                    key={option.value}
                    onPress={() => {
                      setDraftFilters((current) => ({
                        ...current,
                        dateRange: option.value,
                      }));
                    }}
                    style={[
                      styles.dateOption,
                      selected && styles.dateOptionSelected,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text
                      style={[
                        styles.dateOptionText,
                        selected && styles.optionTextSelected,
                      ]}
                    >
                      {option.label}
                    </Text>

                    {selected && (
                      <Text style={styles.checkmark}>✓</Text>
                    )}
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>

          {/* Footer */}
          <View style={styles.footer}>
            <Pressable
              style={styles.cancelButton}
              onPress={onCancel}
              accessibilityRole="button"
            >
              <Text style={styles.cancelText}>Hủy</Text>
            </Pressable>

            <Pressable
              style={styles.applyButton}
              onPress={handleApply}
              accessibilityRole="button"
            >
              <Text style={styles.applyText}>Áp dụng</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },

  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
    maxHeight: '80%',
  },

  handle: {
    width: 40,
    height: 4,
    borderRadius: 4,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: spacing.md,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },

  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },

  closeText: {
    fontSize: 20,
    color: colors.textSecondary,
  },

  content: {
    paddingBottom: spacing.md,
  },

  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.md,
    marginTop: spacing.sm,
  },

  optionsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },

  option: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },

  optionSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },

  optionText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },

  optionTextSelected: {
    color: colors.onPrimary,
  },

  dateOptions: {
    gap: spacing.sm,
  },

  dateOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },

  dateOptionSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.secondaryLight,
  },

  dateOptionText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },

  checkmark: {
    color: colors.primary,
    fontWeight: '700',
    fontSize: 16,
  },

  footer: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.lg,
  },

  cancelButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },

  cancelText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },

  applyButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },

  applyText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.onPrimary,
  },
});
