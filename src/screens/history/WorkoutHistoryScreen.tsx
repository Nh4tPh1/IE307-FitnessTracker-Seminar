import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  useInfiniteQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { InfiniteData } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import type {
  HistoryStackParamList,
  RootStackParamList,
} from '../../navigation/types';

import { useAuthStore } from '../../store/useAuthStore';
import { useTranslation } from '../../store/useSettingsStore';
import FilterBottomSheet from '../../components/FilterBottomSheet';
import SwipeableWorkoutRow from '../../components/SwipeableWorkoutRow';
import { WORKOUT_CARD_HEIGHT } from '../../components/WorkoutCard';
import type {
  WorkoutHistoryFilters,
  WorkoutRecord,
} from '../../services/database/localDb';
import {
  getWorkoutsForUser,
  restoreWorkout,
  softDeleteWorkout,
  WORKOUT_DELETE_UNDO_WINDOW_MS,
} from '../../services/database/localDb';
import {
  invalidateUserFitnessQueries,
  syncUserData,
} from '../../services/api/cloudSyncService';
import {
  colors,
  radius,
  spacing,
  typography,
} from '../../theme/tokens';

const PAGE_SIZE = 40;
const WORKOUT_ITEM_SEPARATOR_HEIGHT = spacing.md;

const DEFAULT_FILTERS: WorkoutHistoryFilters = {
  activityType: 'ALL',
  dateRange: 'ALL',
};

interface PendingWorkoutDelete {
  workoutId: string;
  expiresAt: number;
}

interface WorkoutHistoryPage {
  items: WorkoutRecord[];
  nextOffset: number | undefined;
}

const WorkoutItemSeparator = () => (
  <View style={styles.separator} />
);

export default function WorkoutHistoryScreen() {
  const { t } = useTranslation();
  const rootNav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const historyNav = useNavigation<NativeStackNavigationProp<HistoryStackParamList>>();
  const uid = useAuthStore((state) => state.user?.uid ?? '');
  const queryClient = useQueryClient();

  // Search and filter state.
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filters, setFilters] = useState<WorkoutHistoryFilters>(DEFAULT_FILTERS);
  const [filterVisible, setFilterVisible] = useState(false);

  // Pending delete and Undo state.
  const [pendingDeletes, setPendingDeletes] = useState<PendingWorkoutDelete[]>([]);
  const [currentTime, setCurrentTime] = useState(() => Date.now());

  const pendingDeleteTimers = useRef(
    new Map<string, ReturnType<typeof setTimeout>>()
  );
  const deletingIds = useRef(new Set<string>());
  const paginationLock = useRef(false);
  const isMounted = useRef(true);

  // Debounce search input by 300ms.
  useEffect(() => {
    const timeout = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);

    return () => clearTimeout(timeout);
  }, [searchInput]);

  // Track whether this screen is currently mounted.
  useEffect(() => {
    isMounted.current = true;

    return () => {
      isMounted.current = false;
    };
  }, []);

  // Update the Undo countdown while at least one delete is pending.
  useEffect(() => {
    if (pendingDeletes.length === 0) {
      return;
    }

    const interval = setInterval(() => {
      setCurrentTime(Date.now());
    }, 250);

    return () => clearInterval(interval);
  }, [pendingDeletes.length]);

  // Paginated workout query, scoped by search and active filters.
  const {
    data,
    isLoading,
    isError,
    isRefetching,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    hasNextPage,
    refetch,
    fetchNextPage,
  } = useInfiniteQuery({
    queryKey: [
      'workouts',
      uid,
      debouncedSearch,
      filters.activityType,
      filters.dateRange,
    ],
    enabled: Boolean(uid),
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const records = await getWorkoutsForUser(
        uid,
        PAGE_SIZE + 1,
        pageParam,
        {
          ...filters,
          search: debouncedSearch,
        }
      );

      const hasMore = records.length > PAGE_SIZE;

      return {
        items: records.slice(0, PAGE_SIZE),
        nextOffset: hasMore ? pageParam + PAGE_SIZE : undefined,
      };
    },
    getNextPageParam: (lastPage) => lastPage.nextOffset,
  });

  const workouts = useMemo(
    () => data?.pages.flatMap((page) => page.items) ?? [],
    [data]
  );

  // Refresh and pagination handlers.
  const handleLoadMore = useCallback(async () => {
    if (
      !uid ||
      !hasNextPage ||
      isFetching ||
      paginationLock.current
    ) {
      return;
    }

    paginationLock.current = true;

    try {
      await fetchNextPage();
    } catch (error) {
      console.error('[WorkoutHistory] Load more failed:', error);
    } finally {
      paginationLock.current = false;
    }
  }, [uid, hasNextPage, isFetching, fetchNextPage]);

  const handlePullRefresh = useCallback(async () => {
    if (!uid) return;

    await syncUserData(uid);
    await refetch();
  }, [uid, refetch]);

  useFocusEffect(
    useCallback(() => {
      if (uid) {
        void refetch();
      }
    }, [uid, refetch])
  );

  // List item helpers.
  const keyExtractor = useCallback(
    (item: WorkoutRecord) => item.id,
    []
  );

  const getItemLayout = useCallback(
    (_: ArrayLike<WorkoutRecord> | null | undefined, index: number) => ({
      length: WORKOUT_CARD_HEIGHT,
      offset:
        spacing.lg +
        index * (WORKOUT_CARD_HEIGHT + WORKOUT_ITEM_SEPARATOR_HEIGHT),
      index,
    }),
    []
  );

  // Filter Bottom Sheet handlers.
  const handleApplyFilters = useCallback(
    (newFilters: WorkoutHistoryFilters) => {
      setFilters(newFilters);
      setFilterVisible(false);
    },
    []
  );

  const handleCloseFilter = useCallback(() => {
    setFilterVisible(false);
  }, []);

  // Remove a deleted workout from the currently cached history pages.
  const removeWorkoutFromCache = useCallback(
    (workoutId: string) => {
      queryClient.setQueriesData<InfiniteData<WorkoutHistoryPage, number>>(
        { queryKey: ['workouts', uid] },
        (oldData) => {
          if (!oldData) return oldData;

          return {
            ...oldData,
            pages: oldData.pages.map((page) => ({
              ...page,
              items: page.items.filter((workout) => workout.id !== workoutId),
            })),
          };
        }
      );
    },
    [queryClient, uid]
  );

  // Finalize a delete after its Undo window expires.
  const finalizePendingDelete = useCallback(
    (workoutId: string, userId: string) => {
      pendingDeleteTimers.current.delete(workoutId);

      if (isMounted.current) {
        setPendingDeletes((current) =>
          current.filter((item) => item.workoutId !== workoutId)
        );
      }

      void syncUserData(userId)
        .catch((error) => {
          console.error('[WorkoutHistory] Delete sync failed:', error);
        })
        .finally(() => {
          invalidateUserFitnessQueries(userId);
        });
    },
    []
  );

  // Soft-delete a workout locally and start its individual Undo timer.
  const handleDeleteWorkout = useCallback(
    async (workout: WorkoutRecord) => {
      if (!uid) return;

      if (
        deletingIds.current.has(workout.id) ||
        pendingDeleteTimers.current.has(workout.id)
      ) {
        return;
      }

      deletingIds.current.add(workout.id);

      try {
        // Sử dụng cùng timestamp cho SQLite và Undo.
        const deletedAt = Date.now();

        await softDeleteWorkout(
          uid,
          workout.id,
          deletedAt
        );

        // Thời điểm kết thúc Undo.
        const expiresAt =
          deletedAt + WORKOUT_DELETE_UNDO_WINDOW_MS;

        setPendingDeletes((current) => [
          ...current.filter((item) => item.workoutId !== workout.id),
          {
            workoutId: workout.id,
            expiresAt,
          },
        ]);

        const timer = setTimeout(() => {
          finalizePendingDelete(workout.id, uid);
        }, Math.max(0, expiresAt - Date.now()));

        pendingDeleteTimers.current.set(workout.id, timer);

        removeWorkoutFromCache(workout.id);
        invalidateUserFitnessQueries(uid);
      } catch (error) {
        console.error('[WorkoutHistory] Soft delete failed:', error);
        invalidateUserFitnessQueries(uid);
      } finally {
        deletingIds.current.delete(workout.id);
      }
    },
    [uid, finalizePendingDelete, removeWorkoutFromCache]
  );

  // Restore a workout if its original Undo window has not expired.

  const handleUndoWorkout = useCallback(
    async (workoutId: string) => {
      if (!uid) return;

      const timer =
        pendingDeleteTimers.current.get(workoutId);

      const pending = pendingDeletes.find(
        (item) => item.workoutId === workoutId
      );

      if (!timer || !pending) return;

      // Không cho phép Undo sau thời hạn 5 giây.
      const remainingMs = pending.expiresAt - Date.now();

      if (remainingMs <= 0) {
        clearTimeout(timer);

        // Timer đã hết hạn, chuyển sang xác nhận xóa.
        finalizePendingDelete(workoutId, uid);
        return;
      }

      // Hủy timer cũ trong lúc thực hiện Undo.
      clearTimeout(timer);
      pendingDeleteTimers.current.delete(workoutId);

      try {
        await restoreWorkout(uid, workoutId);

        // Undo thành công.
        setPendingDeletes((current) =>
          current.filter(
            (item) => item.workoutId !== workoutId
          )
        );

        invalidateUserFitnessQueries(uid);

      } catch (error) {
        console.error(
          '[WorkoutHistory] Restore workout failed:',
          error
        );

        // Nếu Undo thất bại, tiếp tục chờ đến
        // thời điểm hết hạn ban đầu.
        const retryTimer = setTimeout(() => {
          finalizePendingDelete(workoutId, uid);
        }, remainingMs);

        pendingDeleteTimers.current.set(
          workoutId,
          retryTimer
        );
      }
    },
    [uid, pendingDeletes, finalizePendingDelete]
  );


  const handleOpenWorkoutDetail = useCallback(
    (workout: WorkoutRecord) => {
      rootNav.navigate('WorkoutDetail', { workoutId: workout.id });
    },
    [rootNav]
  );

  const renderItem = useCallback(
    ({ item }: { item: WorkoutRecord }) => (
      <SwipeableWorkoutRow
        workout={item}
        onDelete={handleDeleteWorkout}
        onPress={handleOpenWorkoutDetail}
      />
    ),
    [handleDeleteWorkout, handleOpenWorkoutDetail]
  );

  // Current Undo item and countdown shown in the Snackbar.
  const activePendingDelete = pendingDeletes[pendingDeletes.length - 1];

  const remainingSeconds = activePendingDelete
    ? Math.max(
        0,
        Math.ceil((activePendingDelete.expiresAt - currentTime) / 1000)
      )
    : 0;

  // Applied filter indicators and empty-state text.
  const activeFilterCount =
    Number(filters.activityType !== 'ALL') +
    Number(filters.dateRange !== 'ALL');

  const hasActiveCriteria =
    Boolean(debouncedSearch) || activeFilterCount > 0;

  // Keep all Hooks above conditional returns.
  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.mutedText}>{t('common.loading')}</Text>
      </View>
    );
  }

  if (isError && workouts.length === 0) {
    return (
      <View style={styles.center}>
        <Text style={typography.h3}>{t('common.errorTitle')}</Text>
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.retryBtn}
          onPress={() => void refetch()}
        >
          <Text style={styles.retryText}>{t('common.retry')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.searchBox}>
          <Ionicons
            name="search-outline"
            size={19}
            color={colors.textMuted}
          />

          <TextInput
            style={styles.searchInput}
            value={searchInput}
            onChangeText={setSearchInput}
            placeholder={t('history.searchPlaceholder')}
            placeholderTextColor={colors.textMuted}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
          />

          {searchInput.length > 0 && (
            <TouchableOpacity
              onPress={() => setSearchInput('')}
              accessibilityRole="button"
              accessibilityLabel={t('history.clearSearch')}
            >
              <Ionicons
                name="close-circle"
                size={19}
                color={colors.textMuted}
              />
            </TouchableOpacity>
          )}
        </View>

        <TouchableOpacity
          style={styles.filterButton}
          onPress={() => historyNav.navigate('Analytics')}
          accessibilityRole="button"
        >
          <Ionicons
            name="bar-chart-outline"
            size={18}
            color={colors.primary}
          />
          <Text style={styles.filterButtonText}>{t('history.analytics')}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.filterButton}
          onPress={() => setFilterVisible(true)}
          accessibilityRole="button"
        >
          <Ionicons
            name="options-outline"
            size={19}
            color={colors.primary}
          />

          <Text style={styles.filterButtonText}>{t('history.filterButton')}</Text>

          {activeFilterCount > 0 && (
            <View style={styles.filterBadge}>
              <Text style={styles.filterBadgeText}>
                {activeFilterCount}
              </Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      <FlatList
        style={styles.list}
        contentContainerStyle={
          workouts.length === 0
            ? styles.emptyContainer
            : styles.listContent
        }
        data={workouts}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ItemSeparatorComponent={WorkoutItemSeparator}
        getItemLayout={getItemLayout}
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        windowSize={7}
        updateCellsBatchingPeriod={50}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching && !isFetchingNextPage}
            onRefresh={() => {
              void handlePullRefresh();
            }}
          />
        }
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.5}
        ListFooterComponent={
          isFetchingNextPage ? (
            <ActivityIndicator
              size="small"
              color={colors.primary}
              style={{ padding: spacing.lg }}
            />
          ) : isFetchNextPageError ? (
            <TouchableOpacity
              onPress={() => void handleLoadMore()}
              style={styles.retryBtn}
            >
              <Text style={styles.retryText}>{t('common.retry')}</Text>
            </TouchableOpacity>
          ) : undefined
        }
        ListEmptyComponent={
          <View style={styles.center}>
            <Ionicons
              name="footsteps-outline"
              size={44}
              color={colors.textMuted}
            />

            <Text style={[typography.h3, { marginTop: spacing.md }]}>
              {hasActiveCriteria
                ? t('history.emptyFilteredTitle')
                : t('history.emptyTitle')}
            </Text>

            <Text style={styles.emptySub}>
              {hasActiveCriteria
                ? t('history.emptyFilteredSubtitle')
                : t('history.emptySubtitle')}
            </Text>
          </View>
        }
      />

      {activePendingDelete && (
        <View
          style={styles.undoSnackbar}
          accessibilityLiveRegion="polite"
        >
          <View style={styles.undoInfo}>
            <Text style={styles.undoTitle}>
              {pendingDeletes.length > 1
                ? t('history.deletedMultiple', { count: pendingDeletes.length })
                : t('history.deletedSingle')}
            </Text>

            <Text style={styles.undoSubtitle}>
              {remainingSeconds > 0
                ? t('history.undoCountdown', { seconds: remainingSeconds })
                : t('history.syncing')}
            </Text>
          </View>

          <TouchableOpacity
            accessibilityRole="button"
            disabled={remainingSeconds <= 0}
            style={[
              styles.undoButton,
              remainingSeconds <= 0 && styles.undoButtonDisabled,
            ]}
            onPress={() => {
              void handleUndoWorkout(activePendingDelete.workoutId);
            }}
          >
            <Text style={styles.undoButtonText}>{t('history.undoAction')}</Text>
          </TouchableOpacity>
        </View>
      )}

      <FilterBottomSheet
        visible={filterVisible}
        initialFilters={filters}
        onApply={handleApplyFilters}
        onCancel={handleCloseFilter}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  list: {
    flex: 1,
    backgroundColor: colors.background,
  },
  listContent: {
    padding: spacing.lg,
  },
  separator: {
    height: WORKOUT_ITEM_SEPARATOR_HEIGHT,
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  mutedText: {
    marginTop: spacing.sm,
    color: colors.textSecondary,
  },
  emptySub: {
    marginTop: spacing.xs,
    textAlign: 'center',
    color: colors.textSecondary,
  },
  retryBtn: {
    marginTop: spacing.md,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  retryText: {
    color: colors.onPrimary,
    fontWeight: '700',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  searchBox: {
    flex: 1,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  searchInput: {
    flex: 1,
    height: '100%',
    fontSize: 14,
    color: colors.text,
    paddingVertical: 0,
  },
  filterButton: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  filterButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  filterBadge: {
    width: 19,
    height: 19,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  filterBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.onPrimary,
  },
  undoSnackbar: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    elevation: 8,
    zIndex: 20,
  },
  undoInfo: {
    flex: 1,
    marginRight: spacing.md,
  },
  undoTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  undoSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: spacing.xs,
  },
  undoButton: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.secondaryLight,
    borderRadius: radius.md,
  },
  undoButtonDisabled: {
    opacity: 0.5,
  },
  undoButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },
});
