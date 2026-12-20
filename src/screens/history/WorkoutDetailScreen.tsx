import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  LayoutAnimation,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  UIManager,
  View,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import FitnessMapView, { FitnessMapRef } from '../../components/FitnessMapView';
import { ACTIVITY_TYPES } from '../../config/activityTypes';
import { UIT_GEOFENCE } from '../../config/geofenceConfig';
import { RootStackParamList } from '../../navigation/types';
import { getWorkoutById } from '../../services/database/localDb';
import { parseRouteSegments } from '../../services/database/schemaContract';
import { formatDurationClock, formatPace } from '../../services/fitnessCalculator';
import {
  computeSegmentBreakdowns,
  copyWorkoutSummaryToClipboard,
  formatWorkoutShareSummary,
  isValidWorkoutId,
  shareWorkoutReport,
} from '../../services/sharing/workoutDetailHelper';
import { useAuthStore } from '../../store/useAuthStore';
import { useTranslation } from '../../store/useSettingsStore';
import { colors, radius, spacing, typography, useReduceMotion } from '../../theme/tokens';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type Props = NativeStackScreenProps<RootStackParamList, 'WorkoutDetail'>;

export default function WorkoutDetailScreen({ navigation, route }: Props) {
  const { t, language } = useTranslation();
  const reduceMotion = useReduceMotion();
  const uid = useAuthStore((s) => s.user?.uid ?? '');
  const mapRef = useRef<FitnessMapRef>(null);

  const [segmentsExpanded, setSegmentsExpanded] = useState(true);
  const [copiedBanner, setCopiedBanner] = useState(false);
  const [sharingBusy, setSharingBusy] = useState(false);

  const rawId = route.params?.workoutId;
  const validId = isValidWorkoutId(rawId) ? rawId.trim() : '';

  const {
    data: workout,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['workout-detail', uid, validId],
    enabled: Boolean(uid && validId),
    queryFn: () => getWorkoutById(uid, validId),
  });

  const routeSegments = useMemo(
    () => (workout ? parseRouteSegments(workout.routeSegmentsJson) : []),
    [workout]
  );

  const segmentsBreakdown = useMemo(
    () => computeSegmentBreakdowns(routeSegments),
    [routeSegments]
  );

  const startCoord = useMemo(() => {
    for (const seg of routeSegments) {
      if (seg.length > 0) return seg[0];
    }
    return null;
  }, [routeSegments]);

  useEffect(() => {
    if (routeSegments.length === 0) return undefined;
    const timer = setTimeout(() => {
      mapRef.current?.fitRoute(routeSegments);
    }, 350);
    return () => clearTimeout(timer);
  }, [routeSegments]);

  const handleToggleSegments = () => {
    if (!reduceMotion) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setSegmentsExpanded((prev) => !prev);
  };

  const handleBackToHistory = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate('Main', { screen: 'History' });
  };

  if (!validId) {
    return (
      <View style={styles.center}>
        <Ionicons name="alert-circle-outline" size={48} color={colors.warning} />
        <Text style={[typography.h3, styles.centerTitle]}>{t('detail.notFoundTitle')}</Text>
        <Text style={styles.centerBody}>{t('detail.notFoundBody')}</Text>
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.primaryBtn}
          onPress={handleBackToHistory}
        >
          <Text style={styles.primaryBtnText}>{t('detail.backToHistory')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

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
          style={styles.primaryBtn}
          onPress={() => {
            void refetch();
          }}
        >
          <Text style={styles.primaryBtnText}>{t('common.retry')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!workout) {
    return (
      <View style={styles.center}>
        <Ionicons name="trail-sign-outline" size={48} color={colors.textMuted} />
        <Text style={[typography.h3, styles.centerTitle]}>{t('detail.notFoundTitle')}</Text>
        <Text style={styles.centerBody}>{t('detail.notFoundBody')}</Text>
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.primaryBtn}
          onPress={handleBackToHistory}
        >
          <Text style={styles.primaryBtnText}>{t('detail.backToHistory')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const meta = ACTIVITY_TYPES[workout.activityType] ?? ACTIVITY_TYPES.RUN;
  const activityLabel = t(meta.labelKey);
  const summaryText = formatWorkoutShareSummary(workout, {
    activityLabel,
    language,
    segmentCount: segmentsBreakdown.length,
  });

  const handleCopySummary = async () => {
    try {
      await copyWorkoutSummaryToClipboard(summaryText);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setCopiedBanner(true);
      setTimeout(() => setCopiedBanner(false), 2500);
    } catch (error) {
      Alert.alert(
        t('common.errorTitle'),
        error instanceof Error ? error.message : t('common.errorFallback')
      );
    }
  };

  const handleShareWorkout = async () => {
    if (sharingBusy) return;
    setSharingBusy(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      await shareWorkoutReport({
        workoutId: workout.id,
        summaryText,
        photoLocalUri: workout.photoLocalUri,
        dialogTitle: t('detail.shareTitle'),
      });
    } catch (error) {
      Alert.alert(
        t('common.errorTitle'),
        error instanceof Error ? error.message : t('common.errorFallback')
      );
    } finally {
      setSharingBusy(false);
    }
  };

  const initialCenter = startCoord ?? {
    latitude: UIT_GEOFENCE.latitude,
    longitude: UIT_GEOFENCE.longitude,
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Map Replay */}
      <View style={styles.mapCard}>
        <FitnessMapView
          ref={mapRef}
          initialCenter={initialCenter}
          routeSegments={routeSegments}
          startCoord={startCoord}
          showsUserLocation={false}
        />
        {routeSegments.length > 0 ? (
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.fitBtn}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              mapRef.current?.fitRoute(routeSegments);
            }}
          >
            <Ionicons name="scan-outline" size={16} color={colors.text} />
            <Text style={styles.fitBtnText}>{t('detail.fitRoute')}</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.noRouteOverlay}>
            <Text style={styles.noRouteText}>{t('detail.noRoute')}</Text>
          </View>
        )}
      </View>

      {/* Main Summary Card */}
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <View style={styles.activityPill}>
            <Ionicons name={meta.icon} size={18} color={meta.accentColor} />
            <Text style={styles.activityText}>{activityLabel}</Text>
          </View>
          <View style={[styles.syncBadge, workout.synced ? styles.synced : styles.localOnly]}>
            <Text style={styles.syncText}>
              {workout.synced ? t('history.synced') : t('history.localOnly')}
            </Text>
          </View>
        </View>

        <Text style={styles.dateText}>
          {new Date(workout.startTime).toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US')}
        </Text>

        <View style={styles.heroDistanceRow}>
          <Text style={styles.heroDistance}>{(workout.distanceMeters / 1000).toFixed(2)}</Text>
          <Text style={styles.heroUnit}>km</Text>
        </View>

        <View style={styles.statsGrid}>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>{t('tracking.time')}</Text>
            <Text style={styles.statValue}>{formatDurationClock(workout.durationSec)}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>{t('tracking.pace')}</Text>
            <Text style={styles.statValue}>{formatPace(workout.avgPaceSecPerKm)}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>{t('tracking.speed')}</Text>
            <Text style={styles.statValue}>{workout.avgSpeedKmh} km/h</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>{t('tracking.calories')}</Text>
            <Text style={styles.statValue}>{workout.calories.toFixed(0)} kcal</Text>
          </View>
        </View>

        <Text style={styles.gpsModeText}>
          {t('detail.gpsModeLabel')}: {workout.gpsMode}
        </Text>
      </View>

      {/* Action Buttons: Share & Copy */}
      <View style={styles.actionsRow}>
        <TouchableOpacity
          accessibilityRole="button"
          style={[styles.actionBtn, styles.copyBtn]}
          onPress={() => {
            void handleCopySummary();
          }}
        >
          <Ionicons name="copy-outline" size={18} color={colors.primaryDark} />
          <Text style={styles.copyBtnText}>
            {copiedBanner ? t('detail.copied') : t('detail.copySummary')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          accessibilityRole="button"
          disabled={sharingBusy}
          style={[styles.actionBtn, styles.shareBtn, sharingBusy && styles.disabled]}
          onPress={() => {
            void handleShareWorkout();
          }}
        >
          <Ionicons name="share-social-outline" size={18} color={colors.onPrimary} />
          <Text style={styles.shareBtnText}>{t('detail.shareWorkout')}</Text>
        </TouchableOpacity>
      </View>

      {/* Optional Check-in Photo via expo-image */}
      {workout.photoLocalUri ? (
        <View style={styles.card}>
          <Text style={[typography.h3, { marginBottom: spacing.sm }]}>
            {t('detail.photoTitle')}
          </Text>
          <Image
            source={{ uri: workout.photoLocalUri }}
            style={styles.checkinPhoto}
            contentFit="cover"
            transition={200}
          />
        </View>
      ) : null}

      {/* Collapsible Segment Breakdown (LayoutAnimation) */}
      <View style={styles.card}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ expanded: segmentsExpanded }}
          style={styles.collapseHeader}
          onPress={handleToggleSegments}
        >
          <Text style={typography.h3}>
            {t('detail.segmentsTitle', { count: segmentsBreakdown.length })}
          </Text>
          <Ionicons
            name={segmentsExpanded ? 'chevron-up' : 'chevron-down'}
            size={20}
            color={colors.textSecondary}
          />
        </TouchableOpacity>

        {segmentsExpanded ? (
          segmentsBreakdown.length === 0 ? (
            <Text style={styles.mutedText}>{t('detail.noRoute')}</Text>
          ) : (
            <View style={styles.segmentsList}>
              {segmentsBreakdown.map((seg) => (
                <View key={seg.index} style={styles.segmentRow}>
                  <View style={styles.segmentBadge}>
                    <Text style={styles.segmentBadgeText}>#{seg.index}</Text>
                  </View>
                  <View style={styles.segmentInfo}>
                    <Text style={styles.segmentTitle}>
                      {t('detail.segmentItem', { index: seg.index })}
                    </Text>
                    <Text style={styles.segmentSub}>
                      {t('detail.pointsCount', { count: seg.pointCount })}
                    </Text>
                  </View>
                  <Text style={styles.segmentDist}>
                    {(seg.distanceMeters / 1000).toFixed(2)} km
                  </Text>
                </View>
              ))}
            </View>
          )
        ) : null}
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
  centerTitle: { marginTop: spacing.md, textAlign: 'center' },
  centerBody: {
    marginTop: spacing.xs,
    textAlign: 'center',
    color: colors.textSecondary,
    lineHeight: 20,
  },
  mutedText: { marginTop: spacing.sm, color: colors.textSecondary, fontSize: 13 },
  primaryBtn: {
    marginTop: spacing.lg,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  primaryBtnText: { color: colors.onPrimary, fontWeight: '700', fontSize: 14 },

  mapCard: {
    height: 250,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
  },
  fitBtn: {
    position: 'absolute',
    right: spacing.sm,
    bottom: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radius.full,
    elevation: 4,
  },
  fitBtnText: { fontSize: 12, fontWeight: '700', color: colors.text },
  noRouteOverlay: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.sm,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.md,
  },
  noRouteText: { color: colors.onPrimary, fontSize: 12, textAlign: 'center' },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  activityPill: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  activityText: { fontSize: 15, fontWeight: '700', color: colors.text },
  syncBadge: { paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.full },
  synced: { backgroundColor: colors.secondaryLight },
  localOnly: { backgroundColor: colors.surfaceMuted },
  syncText: { fontSize: 11, fontWeight: '600', color: colors.textSecondary },
  dateText: { fontSize: 12, color: colors.textMuted, marginTop: spacing.xs },

  heroDistanceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 6,
    marginVertical: spacing.md,
  },
  heroDistance: {
    fontSize: 42,
    fontWeight: '800',
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
  heroUnit: { fontSize: 16, fontWeight: '700', color: colors.textSecondary },

  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  statBox: {
    width: '48.5%',
    backgroundColor: colors.background,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statLabel: { fontSize: 11, color: colors.textMuted, fontWeight: '600' },
  statValue: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  gpsModeText: { marginTop: spacing.md, fontSize: 12, color: colors.textSecondary },

  actionsRow: { flexDirection: 'row', gap: spacing.sm },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  copyBtn: { backgroundColor: colors.primaryLight },
  copyBtnText: { color: colors.primaryDark, fontWeight: '700', fontSize: 13 },
  shareBtn: { backgroundColor: colors.primary },
  shareBtnText: { color: colors.onPrimary, fontWeight: '700', fontSize: 13 },
  disabled: { opacity: 0.6 },

  checkinPhoto: {
    width: '100%',
    height: 200,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
  },

  collapseHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  segmentsList: { marginTop: spacing.md, gap: spacing.sm },
  segmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceMuted,
  },
  segmentBadge: {
    backgroundColor: colors.primaryLight,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBadgeText: { fontSize: 12, fontWeight: '700', color: colors.primaryDark },
  segmentInfo: { flex: 1 },
  segmentTitle: { fontSize: 13, fontWeight: '700', color: colors.text },
  segmentSub: { fontSize: 11, color: colors.textMuted },
  segmentDist: { fontSize: 13, fontWeight: '700', color: colors.primary },
});
