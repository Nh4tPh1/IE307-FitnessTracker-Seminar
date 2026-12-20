
import React, { useCallback, useMemo } from 'react';

import {
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import {
  Gesture,
  GestureDetector,
} from 'react-native-gesture-handler';

import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import WorkoutCard, {
  WORKOUT_CARD_HEIGHT,
} from './WorkoutCard';

import {
  colors,
  radius,
  spacing,
} from '../theme/tokens';

import type {
  WorkoutRecord,
} from '../services/database/localDb';

interface SwipeableWorkoutRowProps {
  workout: WorkoutRecord;
  onDelete: (workout: WorkoutRecord) => void;
  onPress?: (workout: WorkoutRecord) => void;
  disabled?: boolean;
}

const DELETE_ACTION_WIDTH = 88;
const DELETE_THRESHOLD = 65;

export default function SwipeableWorkoutRow({
  workout,
  onDelete,
  onPress,
  disabled = false,
}: SwipeableWorkoutRowProps) {
  const translateX = useSharedValue(0);

  // Callback đưa thao tác xóa về JS thread.
  const handleDelete = useCallback(() => {
    onDelete(workout);
  }, [onDelete, workout]);

  // Gesture vuốt sang trái.
  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!disabled)
        .activeOffsetX([-15, 15])
        .failOffsetY([-12, 12])

        .onUpdate((event) => {
          // Chỉ cho phép vuốt sang trái.
          // eslint-disable-next-line react-hooks/immutability
          translateX.value = Math.max(
            -DELETE_ACTION_WIDTH,
            Math.min(0, event.translationX)
          );
        })

        .onEnd((event) => {
          const shouldDelete =
            translateX.value <= -DELETE_THRESHOLD ||
            event.velocityX <= -700;

          if (shouldDelete) {
            // eslint-disable-next-line react-hooks/immutability
            translateX.value = withTiming(
              -DELETE_ACTION_WIDTH,
              { duration: 160 }
            );

            runOnJS(handleDelete)();
          } else {
            translateX.value = withSpring(0);
          }
        }),

    [disabled, handleDelete, translateX]
  );

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
    ],
  }));

  return (
    <View style={styles.container}>
      {/* Nền hành động xóa */}
      <View style={styles.deleteBackground}>
        <View style={styles.deleteAction}>
          <Ionicons
            name="trash-outline"
            size={21}
            color="#FFFFFF"
          />

          <Text style={styles.deleteText}>
            Xóa
          </Text>
        </View>
      </View>

      {/* Workout card có thể vuốt */}
      <GestureDetector gesture={panGesture}>
        <Animated.View
          style={[
            styles.cardWrapper,
            animatedStyle,
          ]}
        >
          <WorkoutCard workout={workout} onPress={onPress} />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: WORKOUT_CARD_HEIGHT,
    borderRadius: radius.lg,
    overflow: 'hidden',
    position: 'relative',
  },

  deleteBackground: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    backgroundColor: '#DC2626',
  },

  deleteAction: {
    width: DELETE_ACTION_WIDTH,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },

  deleteText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  cardWrapper: {
    width: '100%',
    height: WORKOUT_CARD_HEIGHT,
    backgroundColor: colors.surface,
  },
});
