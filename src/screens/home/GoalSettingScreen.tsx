import React, { useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { usePreventRemove } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { HomeStackParamList } from '../../navigation/types';
import { invalidateUserFitnessQueries } from '../../services/api/cloudSyncService';
import { useAuthStore } from '../../store/useAuthStore';
import { useTranslation } from '../../store/useSettingsStore';
import { colors, radius, spacing, typography } from '../../theme/tokens';
import {
  GoalFormInput,
  GoalFormValues,
  goalSettingSchema,
} from '../auth/authSchemas';

type Props = NativeStackScreenProps<HomeStackParamList, 'GoalSetting'>;

const GOAL_PRESETS = [10, 20, 35, 50];

export default function GoalSettingScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const updateUserMetrics = useAuthStore((s) => s.updateUserMetrics);
  const allowLeaveRef = useRef(false);

  const {
    control,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<GoalFormInput, unknown, GoalFormValues>({
    resolver: zodResolver(goalSettingSchema),
    defaultValues: {
      displayName: user?.displayName ?? t('common.defaultName'),
      weightKg: user?.weightKg ?? 65,
      heightCm: user?.heightCm ?? 170,
      weeklyGoalKm: user?.weeklyGoalKm ?? 20,
    },
  });

  const watchedGoal = Number(watch('weeklyGoalKm'));

  // Warn if leaving with unsaved Goal changes (Slide 04 usePreventRemove)
  usePreventRemove(isDirty && !allowLeaveRef.current, ({ data }) => {
    Alert.alert(t('goals.unsavedTitle'), t('goals.unsavedBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('goals.discardChanges'),
        style: 'destructive',
        onPress: () => {
          allowLeaveRef.current = true;
          navigation.dispatch(data.action);
        },
      },
    ]);
  });

  const onSubmit = async (values: GoalFormValues) => {
    try {
      const updated = await updateUserMetrics({
        displayName: values.displayName,
        weightKg: values.weightKg,
        heightCm: values.heightCm,
        weeklyGoalKm: values.weeklyGoalKm,
      });
      if (updated) {
        invalidateUserFitnessQueries(updated.uid);
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      allowLeaveRef.current = true;
      Alert.alert(t('goals.savedTitle'), t('goals.savedBody'), [
        { text: t('common.confirm'), onPress: () => navigation.goBack() },
      ]);
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('common.errorTitle');
      Alert.alert(t('common.errorTitle'), msg);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={typography.h2}>{t('goals.title')}</Text>
        <Text style={styles.subtitle}>{t('goals.subtitle')}</Text>

        <View style={styles.card}>
          <Text style={styles.label}>{t('auth.displayName')}</Text>
          <Controller
            control={control}
            name="displayName"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, errors.displayName && styles.inputError]}
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
                placeholder={t('auth.displayNamePlaceholder')}
              />
            )}
          />
          {errors.displayName ? (
            <Text style={styles.errText}>{t(errors.displayName.message ?? 'auth.errors.nameMin')}</Text>
          ) : null}

          <Text style={styles.label}>{t('auth.weeklyGoalKm')}</Text>
          <View style={styles.presetRow}>
            {GOAL_PRESETS.map((km) => {
              const active = watchedGoal === km;
              return (
                <TouchableOpacity
                  key={km}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[styles.presetChip, active && styles.presetChipActive]}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                    setValue('weeklyGoalKm', km, { shouldDirty: true, shouldValidate: true });
                  }}
                >
                  <Text style={[styles.presetText, active && styles.presetTextActive]}>{km} km</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Controller
            control={control}
            name="weeklyGoalKm"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, errors.weeklyGoalKm && styles.inputError]}
                keyboardType="numeric"
                value={value == null ? '' : String(value)}
                onBlur={onBlur}
                onChangeText={onChange}
              />
            )}
          />
          {errors.weeklyGoalKm ? (
            <Text style={styles.errText}>
              {t(errors.weeklyGoalKm.message ?? 'auth.errors.goalRange')}
            </Text>
          ) : null}

          <View style={styles.row}>
            <View style={styles.half}>
              <Text style={styles.label}>{t('auth.weightKg')}</Text>
              <Controller
                control={control}
                name="weightKg"
                render={({ field: { onChange, onBlur, value } }) => (
                  <TextInput
                    style={[styles.input, errors.weightKg && styles.inputError]}
                    keyboardType="numeric"
                    value={value == null ? '' : String(value)}
                    onBlur={onBlur}
                    onChangeText={onChange}
                  />
                )}
              />
              {errors.weightKg ? (
                <Text style={styles.errText}>
                  {t(errors.weightKg.message ?? 'auth.errors.weightRange')}
                </Text>
              ) : null}
            </View>

            <View style={styles.half}>
              <Text style={styles.label}>{t('auth.heightCm')}</Text>
              <Controller
                control={control}
                name="heightCm"
                render={({ field: { onChange, onBlur, value } }) => (
                  <TextInput
                    style={[styles.input, errors.heightCm && styles.inputError]}
                    keyboardType="numeric"
                    value={value == null ? '' : String(value)}
                    onBlur={onBlur}
                    onChangeText={onChange}
                  />
                )}
              />
              {errors.heightCm ? (
                <Text style={styles.errText}>
                  {t(errors.heightCm.message ?? 'auth.errors.heightRange')}
                </Text>
              ) : null}
            </View>
          </View>

          <Text style={styles.metNote}>{t('goals.metImpactNote')}</Text>

          <TouchableOpacity
            accessibilityRole="button"
            disabled={isSubmitting}
            style={[styles.saveBtn, isSubmitting && styles.disabled]}
            onPress={() => {
              void handleSubmit(onSubmit)();
            }}
          >
            {isSubmitting ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.saveText}>{t('common.save')}</Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  subtitle: { fontSize: 13, color: colors.textSecondary, marginTop: spacing.xs, marginBottom: spacing.lg },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    fontSize: 15,
    color: colors.text,
  },
  inputError: { borderColor: colors.danger },
  errText: { color: colors.danger, fontSize: 12, marginTop: 4 },
  presetRow: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.sm },
  presetChip: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    alignItems: 'center',
  },
  presetChipActive: { backgroundColor: colors.primaryLight, borderColor: colors.primary },
  presetText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  presetTextActive: { color: colors.primaryDark },
  row: { flexDirection: 'row', gap: spacing.md },
  half: { flex: 1 },
  metNote: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: spacing.md,
    lineHeight: 18,
  },
  saveBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: spacing.xl,
  },
  saveText: { color: colors.onPrimary, fontSize: 15, fontWeight: '700' },
  disabled: { opacity: 0.6 },
});
