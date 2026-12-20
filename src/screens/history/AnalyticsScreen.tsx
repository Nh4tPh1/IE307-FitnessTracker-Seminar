import React, { useEffect, useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { AnalyticsSkeleton } from '../../components/SkeletonLoader';
import { ACTIVITY_TYPES } from '../../config/activityTypes';
import {
  AnalyticsMetric,
  AnalyticsPeriod,
  buildDailySeries,
  buildWeeklySeries,
  computeActivityBreakdown,
  getBucketMetricValue,
  summarizeWorkouts,
} from '../../services/analytics/analyticsHelper';
import { getWorkoutsForUser, WorkoutRecord } from '../../services/database/localDb';
import { formatDurationClock } from '../../services/fitnessCalculator';
import { useAuthStore } from '../../store/useAuthStore';
import { useTranslation } from '../../store/useSettingsStore';
import { colors, radius, spacing, typography } from '../../theme/tokens';

const LOADING_TIMEOUT_MS = 8000;

export interface AnalyticsScreenProps {
  fetchWorkouts?: (userId: string) => Promise<WorkoutRecord[]>;
}

export default function AnalyticsScreen({ fetchWorkouts }: AnalyticsScreenProps = {}) {
  const { t, language } = useTranslation();
  const uid = useAuthStore((s) => s.user?.uid ?? '');

  const [period, setPeriod] = useState<AnalyticsPeriod>('7d');
  const [metric, setMetric] = useState<AnalyticsMetric>('distance');
  const [timedOut, setTimedOut] = useState(false);
  const [initialNow] = useState(() => Date.now());

  const queryFn = fetchWorkouts
    ? () => fetchWorkouts(uid)
    : () => getWorkoutsForUser(uid, 500, 0, { activityType: 'ALL', dateRange: 'ALL' });

  const {
    data: workouts = [],
    isLoading,
    isError,
    dataUpdatedAt,
    refetch,
  } = useQuery({
    queryKey: ['analytics', uid],
    enabled: Boolean(uid),
    queryFn,
  });

  useEffect(() => {
    if (!isLoading) {
      return undefined;
    }
    const timer = setTimeout(() => setTimedOut(true), LOADING_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [isLoading]);

  const totals = useMemo(() => summarizeWorkouts(workouts), [workouts]);
  const anchorNow = dataUpdatedAt || initialNow;

  const buckets = useMemo(() => {
    if (period === '4w') {
      return buildWeeklySeries(workouts, anchorNow, language);
    }
    return buildDailySeries(workouts, anchorNow, language);
  }, [workouts, period, language, anchorNow]);

  const breakdown = useMemo(() => computeActivityBreakdown(workouts), [workouts]);

  const maxBarValue = useMemo(() => {
    let maxVal = 0;
    for (const b of buckets) {
      const v = getBucketMetricValue(b, metric);
      if (v > maxVal) maxVal = v;
    }
    return maxVal > 0 ? maxVal : 1;
  }, [buckets, metric]);

  if (isLoading && !timedOut) {
    return (
      <ScrollView style={styles.container}>
        <AnalyticsSkeleton />
      </ScrollView>
    );
  }

  if (isError || (isLoading && timedOut)) {
    return (
      <View style={styles.center}>
        <Ionicons name="cloud-offline-outline" size={44} color={colors.danger} />
        <Text style={[typography.h3, { marginTop: spacing.md }]}>{t('common.errorTitle')}</Text>
        <Text style={styles.emptySub}>{t('analytics.errorHint')}</Text>
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.retryBtn}
          onPress={() => {
            setTimedOut(false);
            void refetch();
          }}
        >
          <Text style={styles.retryText}>{t('common.retry')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (totals.totalSessions === 0) {
    return (
      <View style={styles.center}>
        <Ionicons name="bar-chart-outline" size={48} color={colors.textMuted} />
        <Text style={[typography.h3, { marginTop: spacing.md }]}>
          {t('analytics.emptyTitle')}
        </Text>
        <Text style={styles.emptySub}>{t('analytics.emptySubtitle')}</Text>
      </View>
    );
  }

  const metricUnit =
    metric === 'distance' ? 'km' : metric === 'calories' ? 'kcal' : t('analytics.minutesShort');

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Summary Totals Grid */}
      <View style={styles.summaryGrid}>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryValue}>{totals.totalDistanceKm.toFixed(2)} km</Text>
          <Text style={styles.summaryLabel}>{t('analytics.totalDistance')}</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryValue}>{totals.totalCalories} kcal</Text>
          <Text style={styles.summaryLabel}>{t('analytics.totalCalories')}</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryValue}>{formatDurationClock(totals.totalDurationSec)}</Text>
          <Text style={styles.summaryLabel}>{t('analytics.totalDuration')}</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryValue}>{totals.totalSessions}</Text>
          <Text style={styles.summaryLabel}>{t('analytics.totalSessions')}</Text>
        </View>
      </View>

      {/* Period & Metric Bar Chart */}
      <View style={styles.card}>
        <View style={styles.chartHeader}>
          <Text style={typography.h3}>
            {period === '7d' ? t('analytics.chartTitle7d') : t('analytics.chartTitle4w')}
          </Text>
          <View style={styles.segmentGroup}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ selected: period === '7d' }}
              style={[styles.segmentBtn, period === '7d' && styles.segmentBtnActive]}
              onPress={() => setPeriod('7d')}
            >
              <Text style={[styles.segmentText, period === '7d' && styles.segmentTextActive]}>
                {t('analytics.period7d')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ selected: period === '4w' }}
              style={[styles.segmentBtn, period === '4w' && styles.segmentBtnActive]}
              onPress={() => setPeriod('4w')}
            >
              <Text style={[styles.segmentText, period === '4w' && styles.segmentTextActive]}>
                {t('analytics.period4w')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.metricTabs}>
          {(['distance', 'calories', 'duration'] as AnalyticsMetric[]).map((mKey) => {
            const active = metric === mKey;
            return (
              <TouchableOpacity
                key={mKey}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.metricTab, active && styles.metricTabActive]}
                onPress={() => setMetric(mKey)}
              >
                <Text style={[styles.metricTabText, active && styles.metricTabTextActive]}>
                  {t(`analytics.metric_${mKey}`)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.chartCanvas}>
          {buckets.map((b) => {
            const rawVal = getBucketMetricValue(b, metric);
            const heightPct = rawVal > 0 ? Math.max(8, Math.round((rawVal / maxBarValue) * 100)) : 4;
            const displayVal =
              metric === 'distance'
                ? rawVal > 0
                  ? rawVal.toFixed(1)
                  : ''
                : rawVal > 0
                ? String(Math.round(rawVal))
                : '';

            return (
              <View key={b.key} style={styles.barCol}>
                <Text style={styles.barValue} numberOfLines={1}>
                  {displayVal}
                </Text>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      { height: `${heightPct}%` },
                      rawVal === 0 && styles.barEmpty,
                    ]}
                  />
                </View>
                <Text style={styles.barLabel} numberOfLines={1}>
                  {b.label}
                </Text>
              </View>
            );
          })}
        </View>
        <Text style={styles.unitHint}>
          {t('analytics.unitLabel')}: {metricUnit}
        </Text>
      </View>

      {/* Activity Mix Breakdown */}
      <View style={styles.card}>
        <Text style={[typography.h3, { marginBottom: spacing.md }]}>
          {t('analytics.activityBreakdown')}
        </Text>
        <View style={styles.breakdownList}>
          {breakdown.map((item) => {
            const meta = ACTIVITY_TYPES[item.type];
            return (
              <View key={item.type} style={styles.breakdownItem}>
                <View style={styles.breakdownTop}>
                  <View style={styles.breakdownTitleRow}>
                    <Ionicons name={meta.icon} size={16} color={meta.accentColor} />
                    <Text style={styles.breakdownName}>{t(meta.labelKey)}</Text>
                  </View>
                  <Text style={styles.breakdownStats}>
                    {item.sessions} · {item.distanceKm.toFixed(1)} km ({item.percent}%)
                  </Text>
                </View>
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${item.percent}%`, backgroundColor: meta.accentColor },
                    ]}
                  />
                </View>
              </View>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
    backgroundColor: colors.background,
  },
  emptySub: { marginTop: spacing.xs, textAlign: 'center', color: colors.textSecondary },
  retryBtn: {
    marginTop: spacing.md,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  retryText: { color: colors.onPrimary, fontWeight: '700' },

  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  summaryCard: {
    width: '48.5%',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  summaryValue: { fontSize: 18, fontWeight: '800', color: colors.primaryDark },
  summaryLabel: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chartHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  segmentGroup: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    padding: 3,
  },
  segmentBtn: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  segmentBtnActive: { backgroundColor: colors.surface },
  segmentText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  segmentTextActive: { color: colors.primaryDark, fontWeight: '700' },

  metricTabs: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.md,
  },
  metricTab: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  metricTabActive: { backgroundColor: colors.primaryLight, borderColor: colors.primary },
  metricTabText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  metricTabTextActive: { color: colors.primaryDark, fontWeight: '700' },

  chartCanvas: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 150,
    marginTop: spacing.lg,
    gap: spacing.xs,
  },
  barCol: { flex: 1, alignItems: 'center', height: '100%' },
  barValue: { fontSize: 10, fontWeight: '700', color: colors.textSecondary, height: 16 },
  barTrack: {
    flex: 1,
    width: '72%',
    justifyContent: 'flex-end',
    backgroundColor: colors.background,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  barFill: {
    width: '100%',
    backgroundColor: colors.primary,
    borderRadius: radius.sm,
  },
  barEmpty: { backgroundColor: colors.surfaceMuted },
  barLabel: { fontSize: 11, color: colors.textMuted, marginTop: 4 },
  unitHint: { fontSize: 11, color: colors.textMuted, marginTop: spacing.sm, textAlign: 'right' },

  breakdownList: { gap: spacing.md },
  breakdownItem: { gap: 6 },
  breakdownTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  breakdownTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  breakdownName: { fontSize: 13, fontWeight: '700', color: colors.text },
  breakdownStats: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  progressTrack: {
    height: 8,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: radius.full },
});
