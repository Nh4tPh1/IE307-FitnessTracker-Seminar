import React, { useEffect, useState } from 'react';
import { Animated, DimensionValue, StyleSheet, View, ViewStyle } from 'react-native';
import { colors, radius, spacing, useReduceMotion } from '../theme/tokens';

interface SkeletonBlockProps {
  width?: DimensionValue;
  height?: number;
  borderRadius?: number;
  style?: ViewStyle;
}

export function SkeletonBlock({
  width = '100%',
  height = 16,
  borderRadius = radius.sm,
  style,
}: SkeletonBlockProps) {
  const reduceMotion = useReduceMotion();
  const [opacity] = useState(() => new Animated.Value(0.55));

  useEffect(() => {
    if (reduceMotion) {
      opacity.setValue(0.6);
      return undefined;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.95,
          duration: 650,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.45,
          duration: 650,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [opacity, reduceMotion]);

  return (
    <Animated.View
      style={[
        styles.block,
        { width, height, borderRadius, opacity },
        style,
      ]}
    />
  );
}

export function AnalyticsSkeleton() {
  return (
    <View testID="analytics-skeleton" style={styles.container}>
      <View style={styles.summaryRow}>
        <SkeletonBlock width="48%" height={78} borderRadius={radius.md} />
        <SkeletonBlock width="48%" height={78} borderRadius={radius.md} />
      </View>
      <View style={styles.card}>
        <SkeletonBlock width="45%" height={18} />
        <View style={styles.chartRow}>
          <SkeletonBlock width={24} height={64} />
          <SkeletonBlock width={24} height={96} />
          <SkeletonBlock width={24} height={52} />
          <SkeletonBlock width={24} height={110} />
          <SkeletonBlock width={24} height={76} />
          <SkeletonBlock width={24} height={88} />
          <SkeletonBlock width={24} height={120} />
        </View>
      </View>
      <View style={styles.card}>
        <SkeletonBlock width="55%" height={18} />
        <SkeletonBlock width="100%" height={14} style={{ marginTop: spacing.md }} />
        <SkeletonBlock width="85%" height={14} style={{ marginTop: spacing.sm }} />
        <SkeletonBlock width="70%" height={14} style={{ marginTop: spacing.sm }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    backgroundColor: colors.surfaceMuted,
  },
  container: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 140,
    marginTop: spacing.lg,
  },
});
