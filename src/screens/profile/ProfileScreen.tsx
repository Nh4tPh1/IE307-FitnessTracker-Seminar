import React from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAuthStore } from '../../store/useAuthStore';
import { useSettingsStore, useTranslation } from '../../store/useSettingsStore';
import { isSupabaseConfigured } from '../../config/env';
import { queryClient } from '../../services/api/queryClient';
import { colors, radius, spacing, typography } from '../../theme/tokens';

export default function ProfileScreen() {
  const { t, language } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const setLanguage = useSettingsStore((s) => s.setLanguage);

  const handleSignOut = () => {
    Alert.alert(t('profile.signOut'), t('profile.signOutConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('profile.signOut'),
        style: 'destructive',
        onPress: () => signOut(() => queryClient.clear()),
      },
    ]);
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={typography.h2}>{user?.displayName ?? t('common.defaultName')}</Text>
        <Text style={styles.email}>{user?.email ?? ''}</Text>
      </View>

      <View style={styles.card}>
        <Text style={typography.h3}>{t('profile.metrics')}</Text>
        <View style={styles.metricRow}>
          <Text style={styles.label}>{t('profile.weight')}</Text>
          <Text style={styles.value}>{user?.weightKg ?? 65} kg</Text>
        </View>
        <View style={styles.metricRow}>
          <Text style={styles.label}>{t('profile.height')}</Text>
          <Text style={styles.value}>{user?.heightCm ?? 170} cm</Text>
        </View>
        <View style={styles.metricRow}>
          <Text style={styles.label}>{t('profile.goal')}</Text>
          <Text style={styles.value}>{user?.weeklyGoalKm ?? 20} km</Text>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={typography.h3}>{t('profile.language')}</Text>
        <View style={styles.langRow}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ selected: language === 'vi' }}
            style={[styles.langBtn, language === 'vi' && styles.langBtnActive]}
            onPress={() => setLanguage('vi')}
          >
            <Text style={[styles.langText, language === 'vi' && styles.langTextActive]}>
              {t('profile.langVi')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ selected: language === 'en' }}
            style={[styles.langBtn, language === 'en' && styles.langBtnActive]}
            onPress={() => setLanguage('en')}
          >
            <Text style={[styles.langText, language === 'en' && styles.langTextActive]}>
              {t('profile.langEn')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={typography.h3}>{t('profile.cloudMode')}</Text>
        <Text style={styles.cloudText}>
          {isSupabaseConfigured()
            ? t('profile.cloudConnected')
            : t('profile.cloudOfflineOnly')}
        </Text>
      </View>

      <TouchableOpacity
        accessibilityRole="button"
        style={styles.logoutBtn}
        onPress={handleSignOut}
      >
        <Text style={styles.logoutText}>{t('profile.signOut')}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  email: { fontSize: 13, color: colors.textSecondary, marginTop: 4 },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.md,
  },
  label: { fontSize: 14, color: colors.textSecondary },
  value: { fontSize: 14, fontWeight: '700', color: colors.text },
  langRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  langBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  langBtnActive: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  langText: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  langTextActive: { color: colors.primaryDark },
  cloudText: { marginTop: spacing.sm, fontSize: 13, color: colors.textSecondary },
  logoutBtn: {
    marginTop: spacing.md,
    backgroundColor: colors.dangerLight,
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  logoutText: { color: colors.danger, fontWeight: '700', fontSize: 15 },
});
