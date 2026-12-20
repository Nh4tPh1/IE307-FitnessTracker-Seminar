
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ACTIVITY_TYPES } from '../config/activityTypes';
import { useTranslation } from '../store/useSettingsStore';
import { WorkoutRecord } from '../services/database/localDb';
import {
  formatDurationClock,
  formatPace,
} from '../services/fitnessCalculator';
import {
  colors,
  radius,
  spacing,
} from '../theme/tokens';

// Chiều cao cố định để FlatList có thể sử dụng getItemLayout.
export const WORKOUT_CARD_HEIGHT = 128;

interface WorkoutCardProps {
  workout: WorkoutRecord;
  onPress?: (workout: WorkoutRecord) => void;
}

function WorkoutCardComponent({ workout, onPress }: WorkoutCardProps) {
  const { t, language } = useTranslation();

  const meta =
    ACTIVITY_TYPES[workout.activityType] ?? ACTIVITY_TYPES.RUN;

  return (
    <TouchableOpacity
      accessibilityRole="button"
      activeOpacity={0.85}
      disabled={!onPress}
      style={styles.card}
      onPress={() => onPress?.(workout)}
    >
      {/* Loại hoạt động và trạng thái đồng bộ */}
      <View style={styles.cardTop}>
        <View style={styles.activityTag}>
          <Ionicons
            name={meta.icon}
            size={16}
            color={meta.accentColor}
          />
          <Text
            style={styles.activityText}
            numberOfLines={1}
          >
            {t(meta.labelKey)}
          </Text>
        </View>

        <View
          style={[
            styles.syncBadge,
            workout.synced ? styles.synced : styles.localOnly,
          ]}
        >
          <Text style={styles.syncText} numberOfLines={1}>
            {workout.synced
              ? t('history.synced')
              : t('history.localOnly')}
          </Text>
        </View>
      </View>

      {/* Thời gian bắt đầu */}
      <Text style={styles.dateText} numberOfLines={1}>
        {new Date(workout.startTime).toLocaleString(language)}
      </Text>

      {/* Các chỉ số buổi tập */}
      <View style={styles.metricsRow}>
        <Text style={styles.metric} numberOfLines={1}>
          {(workout.distanceMeters / 1000).toFixed(2)} km
        </Text>

        <Text style={styles.metric} numberOfLines={1}>
          {formatDurationClock(workout.durationSec)}
        </Text>

        <Text style={styles.metric} numberOfLines={1}>
          {workout.calories.toFixed(0)} kcal
        </Text>

        <Text style={styles.metric} numberOfLines={1}>
          {formatPace(workout.avgPaceSecPerKm)}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

// Tránh render lại card khi props workout không thay đổi.
const WorkoutCard = React.memo(WorkoutCardComponent);

WorkoutCard.displayName = 'WorkoutCard';

export default WorkoutCard;

const styles = StyleSheet.create({
  card: {
    height: WORKOUT_CARD_HEIGHT,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
  },

  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  activityTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
    marginRight: spacing.sm,
  },

  activityText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
    flexShrink: 1,
  },

  syncBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
    flexShrink: 0,
  },

  synced: {
    backgroundColor: colors.secondaryLight,
  },

  localOnly: {
    backgroundColor: colors.surfaceMuted,
  },

  syncText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },

  dateText: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: spacing.xs,
  },

  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    gap: spacing.xs,
  },

  metric: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
    textAlign: 'center',
  },
});
