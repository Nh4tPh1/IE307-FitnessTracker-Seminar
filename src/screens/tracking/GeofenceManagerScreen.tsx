
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import FitnessMapView, {
  GeofenceOverlay,
} from '../../components/FitnessMapView';

import type { LatLngPoint } from '../../components/mapGeoJson';

import { UIT_GEOFENCE } from '../../config/geofenceConfig';

import { restoreSession } from '../../services/api/authService';
import {
  invalidateUserFitnessQueries,
  syncUserData,
} from '../../services/api/cloudSyncService';
import { useTranslation } from '../../store/useSettingsStore';
import { colors, radius, spacing } from '../../theme/tokens';

import {
  getGeofencesForUser,
  upsertGeofence,
  toggleGeofenceEnabled,
  deleteGeofence,
} from '../../services/database/localDb';

import type { GeofenceRecord } from '../../services/database/localDb';

import {
  multiGeofenceManager,
} from '../../modules/geofencing/geofenceEngine';

import {
  BACKGROUND_GEOFENCE_TASK,
  syncNativeGeofenceRegions,
} from '../../modules/background/backgroundTask';

import * as TaskManager from 'expo-task-manager';

// =====================================================
// FORM VALIDATION - ZOD
// =====================================================

const geofenceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'geofences.nameRequired')
    .max(60, 'geofences.nameMax'),

  radius: z
    .number()
    .min(50, 'geofences.radiusMin')
    .max(500, 'geofences.radiusMax'),

  enabled: z.boolean(),
  notifyOnEnter: z.boolean(),
  notifyOnExit: z.boolean(),
});

type GeofenceFormValues = z.infer<
  typeof geofenceSchema
>;

const DEFAULT_FORM_VALUES: GeofenceFormValues = {
  name: '',
  radius: 150,
  enabled: true,
  notifyOnEnter: true,
  notifyOnExit: true,
};

const DEFAULT_HYSTERESIS_METERS = 15;
const DEFAULT_DWELL_TIME_MS = 30000;

// =====================================================
// SCREEN
// =====================================================

export default function GeofenceManagerScreen() {
  const [userId, setUserId] = useState<string | null>(null);

  const [geofences, setGeofences] = useState<
    GeofenceRecord[]
  >([]);

  const [selectedCoordinate, setSelectedCoordinate] =
    useState<LatLngPoint | null>(null);

  const [editingId, setEditingId] = useState<string | null>(
    null
  );

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const {
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<GeofenceFormValues>({
    resolver: zodResolver(geofenceSchema),
    defaultValues: DEFAULT_FORM_VALUES,
  });

  const selectedRadius = watch('radius');

  // ===================================================
  // INITIAL LOAD
  // ===================================================

  useEffect(() => {
    let mounted = true;

    async function initialize() {
      try {
        const session = await restoreSession();

        if (!session?.uid) {
          throw new Error(
            'Không tìm thấy phiên đăng nhập. Vui lòng đăng nhập lại.'
          );
        }

        const uid = session.uid;

        const records = await getGeofencesForUser(uid);

        if (!mounted) return;

        setUserId(uid);
        setGeofences(records);

        // Đồng bộ các Geofence vào Manager.
        multiGeofenceManager.setGeofences(records);
      } catch (error) {
        if (mounted) {
          Alert.alert(
            'Không thể tải Geofence',
            error instanceof Error
              ? error.message
              : 'Đã xảy ra lỗi không xác định.'
          );
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    initialize();

    return () => {
      mounted = false;
    };
  }, []);

  // ===================================================
  // MAP OVERLAYS
  // ===================================================

  const mapGeofences = useMemo<GeofenceOverlay[]>(() => {
    const overlays: GeofenceOverlay[] = geofences
      .filter((item) => item.id !== editingId)
      .map((item) => ({
        id: item.id,
        name: item.name,
        latitude: item.latitude,
        longitude: item.longitude,
        radius: item.radius,
        hysteresisMeters: item.hysteresisMeters,
        activeInside:
          multiGeofenceManager.getGeofenceState(item.id)
            ?.confirmedInside ?? false,
      }));

    // Vẽ vòng tròn xem trước tại vị trí vừa chọn.
    if (selectedCoordinate) {
      const previewRadius =
        Number.isFinite(selectedRadius)
          ? Math.min(500, Math.max(50, selectedRadius))
          : 150;

      overlays.push({
        id: 'geofence-draft',
        name: editingId
          ? 'Draft'
          : 'New',
        latitude: selectedCoordinate.latitude,
        longitude: selectedCoordinate.longitude,
        radius: previewRadius,
        hysteresisMeters: DEFAULT_HYSTERESIS_METERS,
        activeInside: false,
      });
    }

    return overlays;
  }, [
    geofences,
    editingId,
    selectedCoordinate,
    selectedRadius,
  ]);

  // ===================================================
  // RELOAD SQLITE AND SYNC MANAGER
  // ===================================================

  async function refreshGeofences() {
    if (!userId) return;

    const records = await getGeofencesForUser(userId);

    setGeofences(records);

    // Giữ trạng thái Monitor nếu cấu hình không thay đổi.
    multiGeofenceManager.setGeofences(records);

    // Chỉ cập nhật Native Geofencing nếu task đang chạy.
    try {
      const nativeTaskRegistered =
        await TaskManager.isTaskRegisteredAsync(
          BACKGROUND_GEOFENCE_TASK
        );

      if (nativeTaskRegistered) {
        await syncNativeGeofenceRegions();
      }
    } catch (error) {
      // Lỗi đồng bộ Native không làm mất dữ liệu SQLite.
      console.warn(
        '[Geofence Manager] Native sync error:',
        error instanceof Error ? error.message : error
      );
    }
  }

  // ===================================================
  // CREATE / UPDATE
  // ===================================================

  function generateGeofenceId() {
    return `gf_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 8)}`;
  }

  const { t } = useTranslation();

  const onSubmit = handleSubmit(async (values) => {
    if (!userId) {
      Alert.alert(t('common.errorTitle'), t('geofences.errorNoUser'));
      return;
    }

    if (!selectedCoordinate) {
      Alert.alert(
        t('geofences.errorNoLocationTitle'),
        t('geofences.errorNoLocationBody')
      );
      return;
    }

    setSaving(true);

    try {
      const existing = editingId
        ? geofences.find((item) => item.id === editingId)
        : undefined;

      const record: GeofenceRecord = {
        id: editingId ?? generateGeofenceId(),
        userId,

        name: values.name.trim(),

        latitude: selectedCoordinate.latitude,
        longitude: selectedCoordinate.longitude,

        radius: values.radius,

        hysteresisMeters:
          existing?.hysteresisMeters ??
          DEFAULT_HYSTERESIS_METERS,

        dwellTimeMs:
          existing?.dwellTimeMs ??
          DEFAULT_DWELL_TIME_MS,

        enabled: values.enabled,
        notifyOnEnter: values.notifyOnEnter,
        notifyOnExit: values.notifyOnExit,

        synced: 0,
      };

      await upsertGeofence(record);

      await refreshGeofences();
      void syncUserData(userId).then(() => invalidateUserFitnessQueries(userId));

      reset(DEFAULT_FORM_VALUES);
      setSelectedCoordinate(null);
      setEditingId(null);

      Alert.alert(
        t('geofences.saveSuccessTitle'),
        existing
          ? t('geofences.updatedBody')
          : t('geofences.createdBody')
      );
    } catch (error) {
      Alert.alert(
        t('geofences.saveErrorTitle'),
        error instanceof Error
          ? error.message
          : t('common.errorTitle')
      );
    } finally {
      setSaving(false);
    }
  });

  // ===================================================
  // EDIT
  // ===================================================

  function handleEdit(geofence: GeofenceRecord) {
    setEditingId(geofence.id);

    setSelectedCoordinate({
      latitude: geofence.latitude,
      longitude: geofence.longitude,
    });

    reset({
      name: geofence.name,
      radius: geofence.radius,
      enabled: geofence.enabled,
      notifyOnEnter: geofence.notifyOnEnter,
      notifyOnExit: geofence.notifyOnExit,
    });
  }

  function cancelEditing() {
    setEditingId(null);
    setSelectedCoordinate(null);
    reset(DEFAULT_FORM_VALUES);
  }

  // ===================================================
  // ENABLE / DISABLE
  // ===================================================

  async function handleToggleEnabled(
    geofence: GeofenceRecord,
    enabled: boolean
  ) {
    if (!userId) return;

    try {
      await toggleGeofenceEnabled(
        userId,
        geofence.id,
        enabled
      );

      await refreshGeofences();
      void syncUserData(userId).then(() => invalidateUserFitnessQueries(userId));
    } catch (error) {
      Alert.alert(
        t('geofences.toggleErrorTitle'),
        error instanceof Error
          ? error.message
          : t('common.errorTitle')
      );
    }
  }

  // ===================================================
  // NOTIFICATION SETTINGS
  // ===================================================

  async function handleToggleNotification(
    geofence: GeofenceRecord,
    field: 'notifyOnEnter' | 'notifyOnExit',
    enabled: boolean
  ) {
    try {
      await upsertGeofence({
        ...geofence,
        [field]: enabled,
        synced: 0,
      });

      await refreshGeofences();
      if (userId) {
        void syncUserData(userId).then(() => invalidateUserFitnessQueries(userId));
      }
    } catch (error) {
      Alert.alert(
        t('geofences.notifyErrorTitle'),
        error instanceof Error
          ? error.message
          : t('common.errorTitle')
      );
    }
  }

  // ===================================================
  // DELETE
  // ===================================================

  function handleDelete(geofence: GeofenceRecord) {
    Alert.alert(
      t('geofences.deleteConfirmTitle'),
      t('geofences.deleteConfirmBody', { name: geofence.name }),
      [
        {
          text: t('common.cancel'),
          style: 'cancel',
        },
        {
          text: t('geofences.deleteAction'),
          style: 'destructive',
          onPress: async () => {
            if (!userId) return;

            try {
              await deleteGeofence(
                userId,
                geofence.id
              );

              if (editingId === geofence.id) {
                cancelEditing();
              }

              await refreshGeofences();
              void syncUserData(userId).then(() => invalidateUserFitnessQueries(userId));

            } catch (error) {
              Alert.alert(
                t('geofences.deleteErrorTitle'),
                error instanceof Error
                  ? error.message
                  : t('common.errorTitle')
              );
            }
          },
        },
      ]
    );
  }

  // ===================================================
  // RENDER
  // ===================================================

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>
          {t('geofences.loading')}
        </Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>
          {t('geofences.title')}
        </Text>

        <Text style={styles.headerSubtitle}>
          {t('geofences.subtitle')}
        </Text>
      </View>

      {/* ================= MAP ================= */}

      <View style={styles.mapContainer}>
        <FitnessMapView
          initialCenter={
            geofences[0]
              ? {
                  latitude: geofences[0].latitude,
                  longitude: geofences[0].longitude,
                }
              : {
                  latitude: UIT_GEOFENCE.latitude,
                  longitude: UIT_GEOFENCE.longitude,
                }
          }
          geofences={mapGeofences}
          showsUserLocation={true}
          onMapLongPress={(coordinate) => {
            setSelectedCoordinate(coordinate);
          }}
        />

        <View style={styles.mapHint}>
          <Text style={styles.mapHintText}>
            {t('geofences.mapHint')}
          </Text>
        </View>
      </View>

      <ScrollView
        style={styles.content}
        contentContainerStyle={styles.contentContainer}
        keyboardShouldPersistTaps="handled"
      >
        {/* ================= SELECTED LOCATION ================= */}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            {t('geofences.selectedLocation')}
          </Text>

          {selectedCoordinate ? (
            <Text style={styles.coordinateText}>
              Latitude: {selectedCoordinate.latitude.toFixed(6)}
              {'\n'}
              Longitude: {selectedCoordinate.longitude.toFixed(6)}
            </Text>
          ) : (
            <Text style={styles.hintText}>
              {t('geofences.noLocation')}
            </Text>
          )}
        </View>

        {/* ================= FORM ================= */}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            {editingId
              ? t('geofences.editTitle')
              : t('geofences.createTitle')}
          </Text>

          {/* Name */}

          <Text style={styles.label}>
            {t('geofences.nameLabel')}
          </Text>

          <Controller
            control={control}
            name="name"
            render={({ field }) => (
              <TextInput
                style={styles.input}
                placeholder={t('geofences.namePlaceholder')}
                placeholderTextColor={colors.textMuted}
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                maxLength={60}
              />
            )}
          />

          {errors.name ? (
            <Text style={styles.errorText}>
              {t(errors.name.message ?? 'geofences.nameRequired')}
            </Text>
          ) : null}

          {/* Radius */}

          <Text style={styles.label}>
            {t('geofences.radiusLabel')}
          </Text>

          <Controller
            control={control}
            name="radius"
            render={({ field }) => (
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={Number.isFinite(field.value) ? String(field.value) : ''}
                onChangeText={(text) => {
                  field.onChange(
                    text.trim() === ''
                      ? Number.NaN
                      : Number(text)
                  );
                }}
                onBlur={field.onBlur}
              />
            )}
          />

          {errors.radius ? (
            <Text style={styles.errorText}>
              {t(errors.radius.message ?? 'geofences.radiusMin')}
            </Text>
          ) : null}

          <Text style={styles.hintText}>
            {t('geofences.currentRadius', {
              radius: Number.isFinite(selectedRadius) ? selectedRadius : 150,
            })}
          </Text>

          {/* Enabled */}

          <Controller
            control={control}
            name="enabled"
            render={({ field }) => (
              <SettingSwitch
                label={t('geofences.enableLabel')}
                description={t('geofences.enableDesc')}
                value={field.value}
                onValueChange={field.onChange}
              />
            )}
          />

          {/* Notify Enter */}

          <Controller
            control={control}
            name="notifyOnEnter"
            render={({ field }) => (
              <SettingSwitch
                label={t('geofences.enterLabel')}
                description={t('geofences.enterDesc')}
                value={field.value}
                onValueChange={field.onChange}
              />
            )}
          />

          {/* Notify Exit */}

          <Controller
            control={control}
            name="notifyOnExit"
            render={({ field }) => (
              <SettingSwitch
                label={t('geofences.exitLabel')}
                description={t('geofences.exitDesc')}
                value={field.value}
                onValueChange={field.onChange}
              />
            )}
          />

          <TouchableOpacity
            style={[
              styles.primaryButton,
              (!selectedCoordinate || saving) &&
                styles.disabledButton,
            ]}
            disabled={!selectedCoordinate || saving}
            onPress={() => onSubmit()}
          >
            {saving ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.primaryButtonText}>
                {editingId
                  ? t('geofences.updateButton')
                  : t('geofences.saveButton')}
              </Text>
            )}
          </TouchableOpacity>

          {editingId ? (
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={cancelEditing}
            >
              <Text style={styles.cancelButtonText}>
                {t('geofences.cancelEdit')}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* ================= GEOFENCE LIST ================= */}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            {t('geofences.listTitle', { count: geofences.length })}
          </Text>

          {geofences.length === 0 ? (
            <Text style={styles.hintText}>
              {t('geofences.emptyList')}
            </Text>
          ) : (
            geofences.map((item) => (
              <View key={item.id} style={styles.geofenceCard}>
                <View style={styles.cardHeader}>
                  <View style={styles.cardInfo}>
                    <Text style={styles.geofenceName}>
                      {item.name}
                    </Text>

                    <Text style={styles.geofenceDetails}>
                      {t('geofences.radiusValue', { radius: item.radius })}
                    </Text>
                  </View>

                  <Switch
                    value={item.enabled}
                    onValueChange={(value) =>
                      handleToggleEnabled(item, value)
                    }
                    trackColor={{
                      false: colors.border,
                      true: colors.primaryLight,
                    }}
                    thumbColor={
                      item.enabled ? colors.primary : colors.surfaceMuted
                    }
                  />
                </View>

                <SettingSwitch
                  label={t('geofences.enterLabel')}
                  value={item.notifyOnEnter}
                  onValueChange={(value) =>
                    handleToggleNotification(
                      item,
                      'notifyOnEnter',
                      value
                    )
                  }
                />

                <SettingSwitch
                  label={t('geofences.exitLabel')}
                  value={item.notifyOnExit}
                  onValueChange={(value) =>
                    handleToggleNotification(
                      item,
                      'notifyOnExit',
                      value
                    )
                  }
                />

                <View style={styles.cardActions}>
                  <TouchableOpacity
                    style={styles.editButton}
                    onPress={() => handleEdit(item)}
                  >
                    <Text style={styles.editButtonText}>
                      {t('geofences.editAction')}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.deleteButton}
                    onPress={() => handleDelete(item)}
                  >
                    <Text style={styles.deleteButtonText}>
                      {t('geofences.deleteAction')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// =====================================================
// REUSABLE SWITCH
// =====================================================

function SettingSwitch({
  label,
  description,
  value,
  onValueChange,
}: {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.settingRow}>
      <View style={styles.settingTextContainer}>
        <Text style={styles.settingLabel}>
          {label}
        </Text>

        {description ? (
          <Text style={styles.settingDescription}>
            {description}
          </Text>
        ) : null}
      </View>

      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{
          false: colors.border,
          true: colors.primaryLight,
        }}
        thumbColor={value ? colors.primary : colors.surfaceMuted}
      />
    </View>
  );
}

// =====================================================
// STYLES
// =====================================================

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },

  loadingText: {
    marginTop: spacing.md,
    color: colors.textSecondary,
  },

  header: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },

  headerTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text,
  },

  headerSubtitle: {
    marginTop: spacing.xs,
    fontSize: 13,
    color: colors.textSecondary,
  },

  mapContainer: {
    height: 300,
    position: 'relative',
  },

  mapHint: {
    position: 'absolute',
    bottom: spacing.md,
    alignSelf: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 14,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
  },

  mapHintText: {
    color: colors.onPrimary,
    fontSize: 12,
    fontWeight: '600',
  },

  content: {
    flex: 1,
  },

  contentContainer: {
    padding: 14,
    paddingBottom: 35,
  },

  section: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 15,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },

  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 14,
  },

  coordinateText: {
    fontSize: 13,
    lineHeight: 21,
    color: colors.primary,
    fontWeight: '600',
  },

  hintText: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 20,
  },

  label: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 7,
    marginTop: 10,
  },

  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.surface,
  },

  errorText: {
    color: colors.danger,
    fontSize: 12,
    marginTop: 5,
  },

  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceMuted,
  },

  settingTextContainer: {
    flex: 1,
    paddingRight: 10,
  },

  settingLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },

  settingDescription: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 3,
  },

  primaryButton: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
  },

  disabledButton: {
    opacity: 0.45,
  },

  primaryButtonText: {
    color: colors.onPrimary,
    fontSize: 15,
    fontWeight: '800',
  },

  cancelButton: {
    paddingVertical: spacing.md,
    alignItems: 'center',
  },

  cancelButtonText: {
    color: colors.textSecondary,
    fontWeight: '600',
  },

  geofenceCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },

  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  cardInfo: {
    flex: 1,
    paddingRight: 10,
  },

  geofenceName: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },

  geofenceDetails: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: spacing.xs,
  },

  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: spacing.md,
    gap: 10,
  },

  editButton: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: radius.sm,
  },

  editButtonText: {
    color: colors.primaryDark,
    fontWeight: '700',
  },

  deleteButton: {
    backgroundColor: colors.dangerLight,
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: radius.sm,
  },

  deleteButtonText: {
    color: colors.danger,
    fontWeight: '700',
  },
});
