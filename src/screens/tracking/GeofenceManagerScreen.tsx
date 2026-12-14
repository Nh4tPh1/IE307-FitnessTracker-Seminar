
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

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
    .min(1, 'Vui lòng nhập tên Geofence.')
    .max(60, 'Tên Geofence tối đa 60 ký tự.'),

  radius: z
    .number()
    .min(50, 'Bán kính tối thiểu là 50m.')
    .max(500, 'Bán kính tối đa là 500m.'),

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
          ? 'Vùng đang chỉnh sửa'
          : 'Vùng mới',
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

  const onSubmit = handleSubmit(async (values) => {
    if (!userId) {
      Alert.alert('Lỗi', 'Không tìm thấy người dùng.');
      return;
    }

    if (!selectedCoordinate) {
      Alert.alert(
        'Chưa chọn vị trí',
        'Hãy chạm giữ trên bản đồ để chọn tâm Geofence.'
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

      reset(DEFAULT_FORM_VALUES);
      setSelectedCoordinate(null);
      setEditingId(null);

      Alert.alert(
        'Thành công',
        existing
          ? 'Geofence đã được cập nhật.'
          : 'Geofence mới đã được tạo.'
      );
    } catch (error) {
      Alert.alert(
        'Không thể lưu Geofence',
        error instanceof Error
          ? error.message
          : 'Đã xảy ra lỗi.'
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
    } catch (error) {
      Alert.alert(
        'Không thể thay đổi trạng thái',
        error instanceof Error
          ? error.message
          : 'Đã xảy ra lỗi.'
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
    } catch (error) {
      Alert.alert(
        'Không thể cập nhật thông báo',
        error instanceof Error
          ? error.message
          : 'Đã xảy ra lỗi.'
      );
    }
  }

  // ===================================================
  // DELETE
  // ===================================================

  function handleDelete(geofence: GeofenceRecord) {
    Alert.alert(
      'Xóa Geofence',
      `Bạn có chắc chắn muốn xóa "${geofence.name}" không?`,
      [
        {
          text: 'Hủy',
          style: 'cancel',
        },
        {
          text: 'Xóa',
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

            } catch (error) {
              Alert.alert(
                'Không thể xóa Geofence',
                error instanceof Error
                  ? error.message
                  : 'Đã xảy ra lỗi.'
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
        <ActivityIndicator size="large" color="#0066CC" />
        <Text style={styles.loadingText}>
          Đang tải danh sách Geofence...
        </Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>
          Quản lý Geofence
        </Text>

        <Text style={styles.headerSubtitle}>
          Tạo và quản lý các vùng địa lý của bạn
        </Text>
      </View>

      {/* ================= MAP ================= */}

      <View style={styles.mapContainer}>
        <FitnessMapView
          initialCenter={{
            latitude: UIT_GEOFENCE.latitude,
            longitude: UIT_GEOFENCE.longitude,
          }}
          geofences={mapGeofences}
          showsUserLocation={true}
          onMapLongPress={(coordinate) => {
            setSelectedCoordinate(coordinate);
          }}
        />

        <View style={styles.mapHint}>
          <Text style={styles.mapHintText}>
            Nhấn giữ trên bản đồ để chọn tâm Geofence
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
            Vị trí Geofence
          </Text>

          {selectedCoordinate ? (
            <Text style={styles.coordinateText}>
              Latitude: {selectedCoordinate.latitude.toFixed(6)}
              {'\n'}
              Longitude: {selectedCoordinate.longitude.toFixed(6)}
            </Text>
          ) : (
            <Text style={styles.hintText}>
              Chưa chọn vị trí. Hãy chạm giữ trên bản đồ.
            </Text>
          )}
        </View>

        {/* ================= FORM ================= */}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            {editingId
              ? 'Chỉnh sửa Geofence'
              : 'Tạo Geofence mới'}
          </Text>

          {/* Name */}

          <Text style={styles.label}>
            Tên Geofence
          </Text>

          <Controller
            control={control}
            name="name"
            render={({ field }) => (
              <TextInput
                style={styles.input}
                placeholder="Ví dụ: Nhà riêng, Trường học..."
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                maxLength={60}
              />
            )}
          />

          {errors.name ? (
            <Text style={styles.errorText}>
              {errors.name.message}
            </Text>
          ) : null}

          {/* Radius */}

          <Text style={styles.label}>
            Bán kính (50–500 mét)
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
              {errors.radius.message}
            </Text>
          ) : null}

          <Text style={styles.hintText}>
            Bán kính hiện tại: {Number.isFinite(selectedRadius) ? selectedRadius : 150}m
          </Text>

          {/* Enabled */}

          <Controller
            control={control}
            name="enabled"
            render={({ field }) => (
              <SettingSwitch
                label="Bật theo dõi Geofence"
                description="Cho phép hệ thống kiểm tra vùng này."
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
                label="Thông báo khi đi vào"
                description="Gửi thông báo khi người dùng vào vùng."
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
                label="Thông báo khi đi ra"
                description="Gửi thông báo khi người dùng rời vùng."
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
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryButtonText}>
                {editingId
                  ? 'Cập nhật Geofence'
                  : 'Lưu Geofence'}
              </Text>
            )}
          </TouchableOpacity>

          {editingId ? (
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={cancelEditing}
            >
              <Text style={styles.cancelButtonText}>
                Hủy chỉnh sửa
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* ================= GEOFENCE LIST ================= */}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            Danh sách Geofence ({geofences.length})
          </Text>

          {geofences.length === 0 ? (
            <Text style={styles.hintText}>
              Chưa có Geofence nào. Hãy tạo vùng đầu tiên của bạn.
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
                      Bán kính: {item.radius}m
                    </Text>
                  </View>

                  <Switch
                    value={item.enabled}
                    onValueChange={(value) =>
                      handleToggleEnabled(item, value)
                    }
                    trackColor={{
                      false: '#CBD5E1',
                      true: '#93C5FD',
                    }}
                    thumbColor={
                      item.enabled ? '#0066CC' : '#F4F4F5'
                    }
                  />
                </View>

                <SettingSwitch
                  label="Thông báo khi đi vào"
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
                  label="Thông báo khi đi ra"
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
                      Chỉnh sửa
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.deleteButton}
                    onPress={() => handleDelete(item)}
                  >
                    <Text style={styles.deleteButtonText}>
                      Xóa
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
          false: '#CBD5E1',
          true: '#93C5FD',
        }}
        thumbColor={value ? '#0066CC' : '#F4F4F5'}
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
    backgroundColor: '#F5F7FA',
  },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F5F7FA',
  },

  loadingText: {
    marginTop: 12,
    color: '#64748B',
  },

  header: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
  },

  headerTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#172B4D',
  },

  headerSubtitle: {
    marginTop: 4,
    fontSize: 13,
    color: '#64748B',
  },

  mapContainer: {
    height: 300,
    position: 'relative',
  },

  mapHint: {
    position: 'absolute',
    bottom: 12,
    alignSelf: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },

  mapHintText: {
    color: '#FFFFFF',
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
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 15,
    marginBottom: 14,
  },

  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#172B4D',
    marginBottom: 14,
  },

  coordinateText: {
    fontSize: 13,
    lineHeight: 21,
    color: '#0066CC',
    fontWeight: '600',
  },

  hintText: {
    color: '#64748B',
    fontSize: 13,
    lineHeight: 20,
  },

  label: {
    fontSize: 14,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 7,
    marginTop: 10,
  },

  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: '#172B4D',
    backgroundColor: '#FFFFFF',
  },

  errorText: {
    color: '#DC2626',
    fontSize: 12,
    marginTop: 5,
  },

  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },

  settingTextContainer: {
    flex: 1,
    paddingRight: 10,
  },

  settingLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#334155',
  },

  settingDescription: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 3,
  },

  primaryButton: {
    backgroundColor: '#0066CC',
    borderRadius: 11,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
  },

  disabledButton: {
    opacity: 0.45,
  },

  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },

  cancelButton: {
    paddingVertical: 12,
    alignItems: 'center',
  },

  cancelButtonText: {
    color: '#64748B',
    fontWeight: '600',
  },

  geofenceCard: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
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
    color: '#172B4D',
  },

  geofenceDetails: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 4,
  },

  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 12,
    gap: 10,
  },

  editButton: {
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 8,
  },

  editButtonText: {
    color: '#0369A1',
    fontWeight: '700',
  },

  deleteButton: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 8,
  },

  deleteButtonText: {
    color: '#DC2626',
    fontWeight: '700',
  },
});
