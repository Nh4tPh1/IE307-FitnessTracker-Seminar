import React from 'react';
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
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AuthStackParamList } from '../../navigation/types';
import {
  RegisterFormInput,
  RegisterFormValues,
  registerSchema,
} from './authSchemas';
import { useAuthStore } from '../../store/useAuthStore';
import { useTranslation } from '../../store/useSettingsStore';
import { colors, radius, spacing, typography } from '../../theme/tokens';

type Props = NativeStackScreenProps<AuthStackParamList, 'Register'>;

export default function RegisterScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const registerUser = useAuthStore((s) => s.register);
  const isAuthenticating = useAuthStore((s) => s.status === 'AUTHENTICATING');

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormInput, unknown, RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      displayName: '',
      email: '',
      password: '',
      confirmPassword: '',
      weightKg: 65,
      heightCm: 170,
      weeklyGoalKm: 20,
    },
  });

  // Render-isolated watch per Slide 06
  const passwordPreview = useWatch({ control, name: 'password' });

  const onSubmit = async (values: RegisterFormValues) => {
    try {
      await registerUser({
        email: values.email,
        password: values.password,
        displayName: values.displayName,
        weightKg: values.weightKg,
        heightCm: values.heightCm,
        weeklyGoalKm: values.weeklyGoalKm,
      });
    } catch (error) {
      const message = (error instanceof Error && error.message) || t('auth.errors.registerFailed');
      Alert.alert(t('common.errorTitle'), message);
    }
  };

  const busy = isSubmitting || isAuthenticating;

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={typography.h1}>{t('auth.registerTitle')}</Text>
        <Text style={styles.subtitle}>{t('auth.registerSubtitle')}</Text>

        <View style={styles.card}>
          <Text style={styles.label}>{t('auth.displayName')}</Text>
          <Controller
            control={control}
            name="displayName"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, errors.displayName && styles.inputError]}
                placeholder={t('auth.displayNamePlaceholder')}
                placeholderTextColor={colors.textMuted}
                enterKeyHint="next"
                onBlur={onBlur}
                onChangeText={onChange}
                value={value}
              />
            )}
          />
          {errors.displayName?.message ? (
            <Text style={styles.errorText}>{t(errors.displayName.message)}</Text>
          ) : null}

          <Text style={styles.label}>{t('auth.email')}</Text>
          <Controller
            control={control}
            name="email"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, errors.email && styles.inputError]}
                placeholder={t('auth.emailPlaceholder')}
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                keyboardType="email-address"
                enterKeyHint="next"
                onBlur={onBlur}
                onChangeText={onChange}
                value={value}
              />
            )}
          />
          {errors.email?.message ? (
            <Text style={styles.errorText}>{t(errors.email.message)}</Text>
          ) : null}

          <Text style={styles.label}>{t('auth.password')}</Text>
          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, errors.password && styles.inputError]}
                placeholder={t('auth.passwordPlaceholder')}
                placeholderTextColor={colors.textMuted}
                secureTextEntry
                enterKeyHint="next"
                onBlur={onBlur}
                onChangeText={onChange}
                value={value}
              />
            )}
          />
          {errors.password?.message ? (
            <Text style={styles.errorText}>{t(errors.password.message)}</Text>
          ) : passwordPreview.length >= 6 ? (
            <Text style={styles.okHint}>✓ ≥ 6</Text>
          ) : null}

          <Text style={styles.label}>{t('auth.confirmPassword')}</Text>
          <Controller
            control={control}
            name="confirmPassword"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, errors.confirmPassword && styles.inputError]}
                placeholder={t('auth.passwordPlaceholder')}
                placeholderTextColor={colors.textMuted}
                secureTextEntry
                enterKeyHint="next"
                onBlur={onBlur}
                onChangeText={onChange}
                value={value}
              />
            )}
          />
          {errors.confirmPassword?.message ? (
            <Text style={styles.errorText}>{t(errors.confirmPassword.message)}</Text>
          ) : null}

          <View style={styles.row}>
            <View style={styles.col}>
              <Text style={styles.label}>{t('auth.weightKg')}</Text>
              <Controller
                control={control}
                name="weightKg"
                render={({ field: { onChange, onBlur, value } }) => (
                  <TextInput
                    style={[styles.input, errors.weightKg && styles.inputError]}
                    keyboardType="numeric"
                    onBlur={onBlur}
                    onChangeText={onChange}
                    value={String(value)}
                  />
                )}
              />
              {errors.weightKg?.message ? (
                <Text style={styles.errorText}>{t(errors.weightKg.message)}</Text>
              ) : null}
            </View>
            <View style={styles.col}>
              <Text style={styles.label}>{t('auth.heightCm')}</Text>
              <Controller
                control={control}
                name="heightCm"
                render={({ field: { onChange, onBlur, value } }) => (
                  <TextInput
                    style={[styles.input, errors.heightCm && styles.inputError]}
                    keyboardType="numeric"
                    onBlur={onBlur}
                    onChangeText={onChange}
                    value={String(value)}
                  />
                )}
              />
              {errors.heightCm?.message ? (
                <Text style={styles.errorText}>{t(errors.heightCm.message)}</Text>
              ) : null}
            </View>
          </View>

          <Text style={styles.label}>{t('auth.weeklyGoalKm')}</Text>
          <Controller
            control={control}
            name="weeklyGoalKm"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, errors.weeklyGoalKm && styles.inputError]}
                keyboardType="numeric"
                enterKeyHint="done"
                onBlur={onBlur}
                onChangeText={onChange}
                value={String(value)}
              />
            )}
          />
          {errors.weeklyGoalKm?.message ? (
            <Text style={styles.errorText}>{t(errors.weeklyGoalKm.message)}</Text>
          ) : null}

          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.primaryButton, busy && styles.disabled]}
            disabled={busy}
            onPress={() => {
              void handleSubmit(onSubmit)();
            }}
          >
            {busy ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.primaryButtonText}>{t('auth.signUp')}</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityRole="button"
            style={styles.linkButton}
            disabled={busy}
            onPress={() => navigation.goBack()}
          >
            <Text style={styles.linkText}>{t('auth.hasAccount')}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  container: {
    flexGrow: 1,
    padding: spacing.xl,
    paddingTop: spacing.xxl,
  },
  subtitle: {
    marginTop: spacing.xs,
    marginBottom: spacing.lg,
    fontSize: 14,
    color: colors.textSecondary,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  col: { flex: 1 },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    marginBottom: spacing.xs,
    marginTop: spacing.md,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.background,
  },
  inputError: { borderColor: colors.danger },
  errorText: { color: colors.danger, fontSize: 12, marginTop: spacing.xs },
  okHint: { color: colors.secondary, fontSize: 12, marginTop: spacing.xs },
  primaryButton: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: spacing.xl,
  },
  primaryButtonText: { color: colors.onPrimary, fontWeight: '700', fontSize: 15 },
  linkButton: { marginTop: spacing.lg, alignItems: 'center' },
  linkText: { color: colors.primary, fontWeight: '600', fontSize: 14 },
  disabled: { opacity: 0.6 },
});
