import React, { useCallback } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { RootStackParamList } from '../../navigation/types';
import { useAuthStore } from '../../store/useAuthStore';
import { useTranslation } from '../../store/useSettingsStore';
import { ACTIVITY_TYPES } from '../../config/activityTypes';
import { getWorkoutsForUser, WorkoutRecord } from '../../services/database/localDb';
import { syncUserData } from '../../services/api/cloudSyncService';
import { formatDurationClock, formatPace } from '../../services/fitnessCalculator';
import { colors, radius, spacing, typography } from '../../theme/tokens';

export default function WorkoutHistoryScreen() {
  const { t, language } = useTranslation();
  const rootNav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const uid = useAuthStore((s) => s.user?.uid ?? '');

  const {
    data: workouts = [],
    isLoading,
    isError,
    isRefetching,
    refetch,
  } = useQuery({
    queryKey: ['workouts', uid],
    enabled: Boolean(uid),
    queryFn: () => getWorkoutsForUser(uid, 100),
  });

  const handlePullRefresh = useCallback(async () => {
    if (!uid) return;
    await syncUserData(uid);
    await refetch();
  }, [uid, refetch]);

  useFocusEffect(
    useCallback(() => {
      if (uid) {
        refetch();
      }
    }, [uid, refetch])
  );

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.mutedText}>{t('common.loading')}</Text>
      </View>
    );
  }

  if (isError) {
    return (
      <View style={styles.center}>
        <Text style={typography.h3}>{t('common.errorTitle')}</Text>
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.retryBtn}
          onPress={() => refetch()}
        >
          <Text style={styles.retryText}>{t('common.retry')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const renderItem = ({ item }: { item: WorkoutRecord }) => {
    const meta = ACTIVITY_TYPES[item.activityType] ?? ACTIVITY_TYPES.RUN;
    return (
      <TouchableOpacity
        accessibilityRole="button"
        activeOpacity={0.85}
        style={styles.card}
        onPress={() => rootNav.navigate('WorkoutDetail', { workoutId: item.id })}
      >
        <View style={styles.cardTop}>
          <View style={styles.activityTag}>
            <Ionicons name={meta.icon} size={16} color={meta.accentColor} />
            <Text style={styles.activityText}>{t(meta.labelKey)}</Text>
          </View>
          <View style={[styles.syncBadge, item.synced ? styles.synced : styles.localOnly]}>
            <Text style={styles.syncText}>
              {item.synced ? t('history.synced') : t('history.localOnly')}
            </Text>
          </View>
        </View>
        <Text style={styles.dateText}>{new Date(item.startTime).toLocaleString(language)}</Text>
        <View style={styles.metricsRow}>
          <Text style={styles.metric}>{(item.distanceMeters / 1000).toFixed(2)} km</Text>
          <Text style={styles.metric}>{formatDurationClock(item.durationSec)}</Text>
          <Text style={styles.metric}>{item.calories.toFixed(0)} kcal</Text>
          <Text style={styles.metric}>{formatPace(item.avgPaceSecPerKm)}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <FlatList
      style={styles.list}
      contentContainerStyle={workouts.length === 0 ? styles.emptyContainer : styles.listContent}
      data={workouts}
      keyExtractor={(item) => item.id}
      renderItem={renderItem}
      refreshControl={
        <RefreshControl
          refreshing={isRefetching}
          onRefresh={() => {
            void handlePullRefresh();
          }}
        />
      }
      ListEmptyComponent={
        <View style={styles.center}>
          <Ionicons name="footsteps-outline" size={44} color={colors.textMuted} />
          <Text style={[typography.h3, { marginTop: spacing.md }]}>
            {t('history.emptyTitle')}
          </Text>
          <Text style={styles.emptySub}>{t('history.emptySubtitle')}</Text>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, backgroundColor: colors.background },
  listContent: { padding: spacing.lg, gap: spacing.md },
  emptyContainer: { flexGrow: 1, justifyContent: 'center', padding: spacing.xl },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.xl },
  mutedText: { marginTop: spacing.sm, color: colors.textSecondary },
  emptySub: { marginTop: spacing.xs, textAlign: 'center', color: colors.textSecondary },
  retryBtn: {
    marginTop: spacing.md,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  retryText: { color: colors.onPrimary, fontWeight: '700' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  activityTag: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  activityText: { fontSize: 14, fontWeight: '700', color: colors.text },
  syncBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  synced: { backgroundColor: colors.secondaryLight },
  localOnly: { backgroundColor: colors.surfaceMuted },
  syncText: { fontSize: 11, fontWeight: '600', color: colors.textSecondary },
  dateText: { fontSize: 12, color: colors.textMuted, marginTop: spacing.xs },
  metricsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    justifyContent: 'space-between',
    marginTop: spacing.md,
  },
  metric: { fontSize: 13, fontWeight: '700', color: colors.primaryDark },
});
