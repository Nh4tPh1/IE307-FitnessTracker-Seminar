
import React, { useCallback, useEffect, useState } from 'react';
import {
    Alert,
    Image,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useAuthStore } from '../../store/useAuthStore';
import { useSettingsStore, useTranslation } from '../../store/useSettingsStore';
import { isSentryConfigured, isSupabaseConfigured } from '../../config/env';
import { queryClient } from '../../services/api/queryClient';
import {
    flushMonitoringEvents,
    isMonitoringActive,
    reportControlledTestError,
} from '../../services/monitoring/sentry';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import {
    deleteImage,
    isImageAvailable,
    saveImage,
} from '../../services/media/mediaStorage';
import { colors, radius, spacing, typography } from '../../theme/tokens';

function BoundaryProbe({ shouldThrow }: { shouldThrow: boolean }) {
    if (shouldThrow) {
        throw new Error('Controlled FitnessTracker render boundary failure');
    }
    return null;
}

async function saveAvatarFromUri(sourceUri: string): Promise<void> {
    const { user, updateUserAvatar } = useAuthStore.getState();

    if (!user) {
        throw new Error('No authenticated user.');
    }

    const previousUri = user.avatarLocalUri ?? null;
    const savedUri = await saveImage(sourceUri, 'avatar');

    try {
        const updatedUser = await updateUserAvatar(savedUri);

        if (!updatedUser) {
            throw new Error('Unable to update profile avatar.');
        }

        if (previousUri && previousUri !== savedUri) {
            try {
                await deleteImage(previousUri);
            } catch {
                // Keep the successfully updated avatar even if old-file cleanup fails.
            }
        }
    } catch (error) {
        try {
            await deleteImage(savedUri);
        } catch {
            // Ignore cleanup errors and preserve the original error.
        }

        throw error;
    }
}

export default function ProfileScreen() {
    const { t, language } = useTranslation();
    const user = useAuthStore((s) => s.user);
    const signOut = useAuthStore((s) => s.signOut);
    const setLanguage = useSettingsStore((s) => s.setLanguage);

    const [sentryStatusText, setSentryStatusText] = useState<string | null>(null);
    const [throwProbe, setThrowProbe] = useState(false);
    const [avatarBusy, setAvatarBusy] = useState(false);

    const isVietnamese = language === 'vi';
    const avatarUri = isImageAvailable(user?.avatarLocalUri)
        ? user?.avatarLocalUri
        : null;

    const showAvatarError = useCallback(() => {
        Alert.alert(
            isVietnamese ? 'Không thể cập nhật ảnh' : 'Unable to update photo',
            isVietnamese
                ? 'Đã xảy ra lỗi khi lưu ảnh đại diện. Vui lòng thử lại.'
                : 'An error occurred while saving your profile photo. Please try again.'
        );
    }, [isVietnamese]);

    const processImageUri = useCallback(async (uri: string) => {
        setAvatarBusy(true);

        try {
            await saveAvatarFromUri(uri);
        } catch {
            showAvatarError();
        } finally {
            setAvatarBusy(false);
        }
    }, [showAvatarError]);

    const handlePickerResult = async (
        result: ImagePicker.ImagePickerResult
    ) => {
        if (result.canceled) return;

        const selectedAsset = result.assets?.[0];

        if (selectedAsset?.uri) {
            await processImageUri(selectedAsset.uri);
        }
    };

    // Recover the result if Android recreated the Activity while the picker was open.
    useEffect(() => {
        let active = true;

        const recoverPendingImage = async () => {
            try {
                const pendingResult = await ImagePicker.getPendingResultAsync();

                if (!active || !pendingResult) return;

                if (!('canceled' in pendingResult)) {
                    if (active) {
                        showAvatarError();
                    }
                    return;
                }

                if (!pendingResult.canceled) {
                    const asset = pendingResult.assets?.[0];

                    if (asset?.uri && active) {
                        await processImageUri(asset.uri);
                    }
                }
            } catch {
                if (active) {
                    showAvatarError();
                }
            }
        };

        void recoverPendingImage();

        return () => {
            active = false;
        };
    }, [processImageUri, showAvatarError]);

    const handleChooseAvatar = async () => {
        if (avatarBusy) return;

        try {
            const permission =
                await ImagePicker.requestMediaLibraryPermissionsAsync();

            if (!permission.granted) {
                Alert.alert(
                    isVietnamese ? 'Cần quyền truy cập ảnh' : 'Photo permission required',
                    isVietnamese
                        ? 'Vui lòng cấp quyền truy cập thư viện ảnh trong phần Cài đặt.'
                        : 'Please allow photo library access in your device settings.'
                );
                return;
            }

            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: 'images',
                allowsEditing: true,
                aspect: [1, 1],
                quality: 0.85,
            });

            await handlePickerResult(result);
        } catch {
            showAvatarError();
        }
    };

    const handleTakeAvatar = async () => {
        if (avatarBusy) return;

        try {
            const permission = await ImagePicker.requestCameraPermissionsAsync();

            if (!permission.granted) {
                Alert.alert(
                    isVietnamese ? 'Cần quyền sử dụng camera' : 'Camera permission required',
                    isVietnamese
                        ? 'Vui lòng cấp quyền camera trong phần Cài đặt.'
                        : 'Please allow camera access in your device settings.'
                );
                return;
            }

            const result = await ImagePicker.launchCameraAsync({
                mediaTypes: 'images',
                allowsEditing: true,
                aspect: [1, 1],
                quality: 0.85,
            });

            await handlePickerResult(result);
        } catch {
            showAvatarError();
        }
    };

    const handleAvatarMenu = () => {
        if (avatarBusy) return;

        Alert.alert(
            isVietnamese ? 'Ảnh đại diện' : 'Profile photo',
            isVietnamese ? 'Chọn cách cập nhật ảnh đại diện' : 'Choose how to update your profile photo',
            [
                {
                    text: isVietnamese ? 'Chọn từ thư viện' : 'Choose from library',
                    onPress: () => {
                        void handleChooseAvatar();
                    },
                },
                {
                    text: isVietnamese ? 'Chụp ảnh mới' : 'Take a photo',
                    onPress: () => {
                        void handleTakeAvatar();
                    },
                },
                {
                    text: t('common.cancel'),
                    style: 'cancel',
                },
            ]
        );
    };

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

    const handleSendControlledError = () => {
        const res = reportControlledTestError();
        if (res.sentToRemote && res.eventId) {
            setSentryStatusText(
                `${t('profile.sentryEventLabel')}: ${res.eventId} (short: ${res.eventId.slice(0, 8)})`
            );
        } else {
            setSentryStatusText(t('profile.sentryLocalOnly'));
        }
    };

    const handleFlushSentry = async () => {
        await flushMonitoringEvents();
        setSentryStatusText(t('profile.sentryFlushedOk'));
    };

    const sentryReady = isSentryConfigured() && isMonitoringActive();

    return (
        <ScrollView style={styles.container} contentContainerStyle={styles.content}>
            <View style={styles.card}>
                <View style={styles.avatarSection}>
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={
                            isVietnamese ? 'Thay đổi ảnh đại diện' : 'Change profile photo'
                        }
                        disabled={avatarBusy}
                        onPress={handleAvatarMenu}
                        style={styles.avatarButton}
                    >
                        {avatarUri ? (
                            <Image source={{ uri: avatarUri }} style={styles.avatarImage} />
                        ) : (
                            <View style={styles.avatarPlaceholder}>
                                <Text style={styles.avatarPlaceholderText}>
                                    {(user?.displayName ?? 'U').charAt(0).toUpperCase()}
                                </Text>
                            </View>
                        )}
                        <View style={styles.cameraBadge}>
                            <Text style={styles.cameraBadgeText}>+</Text>
                        </View>
                    </TouchableOpacity>

                    <Text style={styles.avatarHint}>
                        {avatarBusy
                            ? isVietnamese
                                ? 'Đang lưu ảnh...'
                                : 'Saving photo...'
                            : isVietnamese
                                ? 'Nhấn vào ảnh để thay đổi'
                                : 'Tap photo to change'}
                    </Text>
                </View>

                <Text style={[typography.h2, styles.profileName]}>
                    {user?.displayName ?? t('common.defaultName')}
                </Text>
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

            <View style={styles.card}>
                <Text style={typography.h3}>{t('profile.diagnosticsTitle')}</Text>
                <Text style={styles.cloudText}>
                    {sentryReady ? t('profile.sentryActive') : t('profile.sentryInactive')}
                </Text>

                <ErrorBoundary scope="profile-probe" onReset={() => setThrowProbe(false)}>
                    <BoundaryProbe shouldThrow={throwProbe} />
                    <View style={styles.diagActions}>
                        <TouchableOpacity
                            accessibilityRole="button"
                            style={styles.diagBtnPrimary}
                            onPress={handleSendControlledError}
                        >
                            <Text style={styles.diagBtnPrimaryText}>{t('profile.sentrySendTest')}</Text>
                        </TouchableOpacity>

                        <View style={styles.diagRow}>
                            <TouchableOpacity
                                accessibilityRole="button"
                                style={styles.diagBtnSecondary}
                                onPress={() => {
                                    void handleFlushSentry();
                                }}
                            >
                                <Text style={styles.diagBtnSecondaryText}>{t('profile.sentryFlush')}</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                accessibilityRole="button"
                                style={styles.diagBtnSecondary}
                                onPress={() => setThrowProbe(true)}
                            >
                                <Text style={styles.diagBtnSecondaryText}>{t('profile.sentryTestBoundary')}</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </ErrorBoundary>

                {sentryStatusText ? (
                    <Text selectable style={styles.diagResult}>
                        {sentryStatusText}
                    </Text>
                ) : null}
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
    avatarSection: {
        alignItems: 'center',
        marginBottom: spacing.md,
    },
    avatarButton: {
        width: 112,
        height: 112,
        borderRadius: 56,
        position: 'relative',
    },
    avatarImage: {
        width: 112,
        height: 112,
        borderRadius: 56,
    },
    avatarPlaceholder: {
        width: 112,
        height: 112,
        borderRadius: 56,
        backgroundColor: colors.primaryLight,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: colors.primary,
    },
    avatarPlaceholderText: {
        fontSize: 42,
        fontWeight: '700',
        color: colors.primaryDark,
    },
    cameraBadge: {
        position: 'absolute',
        right: 0,
        bottom: 0,
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: colors.primary,
        borderWidth: 2,
        borderColor: colors.surface,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cameraBadgeText: {
        color: '#FFFFFF',
        fontSize: 22,
        fontWeight: '700',
        lineHeight: 25,
    },
    avatarHint: {
        marginTop: spacing.sm,
        color: colors.textSecondary,
        fontSize: 12,
    },
    profileName: {
        textAlign: 'center',
    },
    email: { fontSize: 13, color: colors.textSecondary, marginTop: 4, textAlign: 'center' },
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
    diagActions: { marginTop: spacing.md, gap: spacing.sm },
    diagRow: { flexDirection: 'row', gap: spacing.sm },
    diagBtnPrimary: {
        backgroundColor: colors.primary,
        paddingVertical: 11,
        borderRadius: radius.md,
        alignItems: 'center',
    },
    diagBtnPrimaryText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
    diagBtnSecondary: {
        flex: 1,
        backgroundColor: colors.surfaceMuted,
        paddingVertical: 10,
        paddingHorizontal: spacing.sm,
        borderRadius: radius.md,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: colors.border,
    },
    diagBtnSecondaryText: { color: colors.text, fontWeight: '600', fontSize: 12 },
    diagResult: {
        marginTop: spacing.sm,
        padding: spacing.sm,
        backgroundColor: colors.primaryLight,
        color: colors.primaryDark,
        borderRadius: radius.sm,
        fontSize: 12,
        fontWeight: '600',
    },
    logoutBtn: {
        marginTop: spacing.md,
        backgroundColor: colors.dangerLight,
        paddingVertical: 14,
        borderRadius: radius.md,
        alignItems: 'center',
    },
    logoutText: { color: colors.danger, fontWeight: '700', fontSize: 15 },
});
