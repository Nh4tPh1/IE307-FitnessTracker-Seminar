import React, { useCallback } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { MainTabParamList } from '../../navigation/types';
import { useAuthStore } from '../../store/useAuthStore';
import { useTranslation } from '../../store/useSettingsStore';
import { useTrackingStore } from '../../store/useTrackingStore';
import { ACTIVITY_LIST, ActivityType } from '../../config/activityTypes';
import {
  getDashboardSummary,
  getRecentGeofenceEvents,
} from '../../services/database/localDb';
import { formatDurationClock } from '../../services/fitnessCalculator';
import { colors, radius, spacing, typography } from '../../theme/tokens';

type Props = BottomTabScreenProps<MainTabParamList, 'Home'>;

export default function HomeDashboardScreen({ navigation }: Props) {
  const { t, language } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const setActivityType = useTrackingStore((s) => s.setActivityType);

  const hour = new Date().getHours();
  const greetingKey =
    hour < 12
      ? 'home.greetingMorning'
      : hour < 18
      ? 'home.greetingAfternoon'
      : 'home.greetingEvening';

  const uid = user?.uid ?? '';

  const {
    data,
    isRefetching,
    refetch,
  } = useQuery({
    queryKey: ['dashboard', uid],
    enabled: Boolean(uid),
    queryFn: async () => {
      const [summary, events] = await Promise.all([
        getDashboardSummary(uid),
        getRecentGeofenceEvents(uid, 5),
      ]);
      return { summary, events };
    },
  });

  useFocusEffect(
    useCallback(() => {
      if (uid) {
        refetch();
      }
    }, [uid, refetch])
  );

  const weeklyGoalKm = user?.weeklyGoalKm ?? 20;
  const weeklyKm = (data?.summary.weeklyDistanceMeters ?? 0) / 1000;
  const progressPct = Math.min(100, Math.round((weeklyKm / Math.max(1, weeklyGoalKm)) * 100));

  const todayKm = ((data?.summary.todayDistanceMeters ?? 0) / 1000).toFixed(2);
  const todayKcal = (data?.summary.todayCalories ?? 0).toFixed(0);
  const todayDur = formatDurationClock(data?.summary.todayDurationSec ?? 0);
  const todaySessions = data?.summary.todaySessions ?? 0;

  const handleQuickStart = (type: ActivityType) => {
    setActivityType(type);
    navigation.navigate('Tracking', { activityType: type });
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={isRefetching}
          onRefresh={() => {
            void refetch();
          }}
        />
      }
    >
      {user?.isOfflineMode ? (
        <View style={styles.offlineBanner}>
          <Ionicons name="cloud-offline-outline" size={16} color={colors.warning} />
          <Text style={styles.offlineText}>{t('common.offlineBanner')}</Text>
        </View>
      ) : null}

      <View style={styles.greetingRow}>
        <View style={styles.greetingText}>
          <Text style={styles.greetingLabel}>{t(greetingKey)},</Text>
          <Text style={typography.h1} numberOfLines={2}>
            {user?.displayName ?? t('common.defaultName')}
          </Text>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.trackShortcut}
          onPress={() => navigation.navigate('Tracking')}
        >
          <Ionicons name="navigate" size={18} color={colors.onPrimary} />
          <Text style={styles.trackShortcutText}>{t('home.openTracking')}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={typography.h3}>{t('home.weeklyGoal')}</Text>
          <Text style={styles.goalValue}>
            {weeklyKm.toFixed(2)} / {weeklyGoalKm} km ({progressPct}%)
          </Text>
        </View>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
        </View>
      </View>

      <Text style={styles.sectionTitle}>{t('home.todayStats')}</Text>
      <View style={styles.grid}>
        <View style={styles.statBox}>
          <Text style={styles.statVal}>{todayKm} km</Text>
          <Text style={styles.statLbl}>{t('home.distance')}</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={styles.statVal}>{todayKcal} kcal</Text>
          <Text style={styles.statLbl}>{t('home.calories')}</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={styles.statVal}>{todayDur}</Text>
          <Text style={styles.statLbl}>{t('home.duration')}</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={styles.statVal}>{todaySessions}</Text>
          <Text style={styles.statLbl}>{t('home.sessions')}</Text>
        </View>
      </View>

      <Text style={styles.sectionTitle}>{t('home.quickStart')}</Text>
      <View style={styles.quickRow}>
        {ACTIVITY_LIST.map((item) => (
          <TouchableOpacity
            key={item.type}
            accessibilityRole="button"
            style={styles.quickBtn}
            onPress={() => handleQuickStart(item.type)}
          >
            <Ionicons name={item.icon} size={22} color={item.accentColor} />
            <Text style={styles.quickBtnText}>{t(item.labelKey)}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={styles.sectionTitle}>{t('home.recentGeofences')}</Text>
      <View style={styles.card}>
        {!data?.events.length ? (
          <Text style={styles.emptyText}>{t('home.noEvents')}</Text>
        ) : (
          data.events.map((ev) => (
            <View key={ev.id} style={styles.eventRow}>
              <View style={styles.eventBadge}>
                <Text style={styles.eventBadgeText}>{t(`home.event${ev.eventType}`)}</Text>
              </View>
              <View style={styles.eventInfo}>
                <Text style={styles.eventName} numberOfLines={1}>{ev.geofenceName}</Text>
                <Text style={styles.eventTime}>
                  {new Date(ev.timestamp).toLocaleString(language)}
                </Text>
              </View>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.warningLight,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    marginBottom: spacing.md,
  },
  offlineText: { fontSize: 12, fontWeight: '600', color: colors.warningDark, flex: 1 },
  greetingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.lg,
    gap: spacing.md,
  },
  greetingText: { flex: 1 },
  greetingLabel: { fontSize: 13, color: colors.textSecondary },
  trackShortcut: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.full,
  },
  trackShortcutText: { color: colors.onPrimary, fontWeight: '700', fontSize: 12 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  goalValue: { fontSize: 13, fontWeight: '700', color: colors.primary },
  progressTrack: {
    height: 10,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.secondary,
    borderRadius: radius.full,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  statBox: {
    width: '48.5%',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statVal: { fontSize: 18, fontWeight: '700', color: colors.text },
  statLbl: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  quickRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  quickBtn: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  quickBtnText: { fontSize: 13, fontWeight: '600', color: colors.text },
  emptyText: { fontSize: 13, color: colors.textMuted },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceMuted,
  },
  eventBadge: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  eventBadgeText: { fontSize: 11, fontWeight: '700', color: colors.primaryDark },
  eventInfo: { flex: 1 },
  eventName: { fontSize: 13, fontWeight: '600', color: colors.text },
  eventTime: { fontSize: 11, color: colors.textMuted },
});
