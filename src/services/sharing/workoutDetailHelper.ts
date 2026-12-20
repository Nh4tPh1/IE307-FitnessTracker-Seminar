import { Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getDistance } from 'geolib';
import { SupportedLanguage } from '../../locales/i18n';
import { RoutePoint, WorkoutRecord } from '../database/schemaContract';
import { formatDurationClock, formatPace } from '../fitnessCalculator';

export interface SegmentBreakdown {
  index: number;
  pointCount: number;
  distanceMeters: number;
  startPoint: RoutePoint;
  endPoint: RoutePoint;
}

/** Validates deep-link or route-param workout IDs defensively. */
export function isValidWorkoutId(id: unknown): id is string {
  if (typeof id !== 'string') return false;
  const trimmed = id.trim();
  return trimmed.length >= 1 && trimmed.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(trimmed);
}

/** Computes per-segment point counts and cumulative Haversine distances for Pause/Resume splits. */
export function computeSegmentBreakdowns(segments: RoutePoint[][]): SegmentBreakdown[] {
  if (!Array.isArray(segments)) return [];

  return segments
    .filter((seg) => Array.isArray(seg) && seg.length > 0)
    .map((seg, idx) => {
      let distanceMeters = 0;
      for (let i = 1; i < seg.length; i += 1) {
        const prev = seg[i - 1];
        const curr = seg[i];
        distanceMeters += getDistance(
          { latitude: prev.latitude, longitude: prev.longitude },
          { latitude: curr.latitude, longitude: curr.longitude }
        );
      }
      return {
        index: idx + 1,
        pointCount: seg.length,
        distanceMeters,
        startPoint: seg[0],
        endPoint: seg[seg.length - 1],
      };
    });
}

export function formatWorkoutShareSummary(
  workout: WorkoutRecord,
  options: { activityLabel: string; language: SupportedLanguage; segmentCount?: number }
): string {
  const { activityLabel, language, segmentCount = 1 } = options;
  const dateText = new Date(workout.startTime).toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US');
  const distKm = (workout.distanceMeters / 1000).toFixed(2);
  const durationText = formatDurationClock(workout.durationSec);
  const paceText = formatPace(workout.avgPaceSecPerKm);
  const caloriesText = `${Math.round(workout.calories * 10) / 10} kcal`;
  const deepLink = `fitnesstracker://workout/${workout.id}`;

  if (language === 'vi') {
    return [
      `🏃 Fitness Tracker — ${activityLabel}`,
      `🕒 Thời gian bắt đầu: ${dateText}`,
      `📏 Quãng đường: ${distKm} km`,
      `⏱️ Thời lượng: ${durationText} (${workout.avgSpeedKmh} km/h)`,
      `⚡ Pace trung bình: ${paceText}`,
      `🔥 Calo tiêu thụ: ${caloriesText}`,
      `🗺️ Số chặng lộ trình: ${segmentCount}`,
      `🔗 Liên kết: ${deepLink}`,
    ].join('\n');
  }

  return [
    `🏃 Fitness Tracker — ${activityLabel}`,
    `🕒 Started: ${dateText}`,
    `📏 Distance: ${distKm} km`,
    `⏱️ Duration: ${durationText} (${workout.avgSpeedKmh} km/h)`,
    `⚡ Avg Pace: ${paceText}`,
    `🔥 Calories: ${caloriesText}`,
    `🗺️ Route segments: ${segmentCount}`,
    `🔗 Deep link: ${deepLink}`,
  ].join('\n');
}

export async function copyWorkoutSummaryToClipboard(summaryText: string): Promise<void> {
  await Clipboard.setStringAsync(summaryText);
}

export async function shareWorkoutReport(params: {
  workoutId: string;
  summaryText: string;
  photoLocalUri?: string | null;
  dialogTitle: string;
}): Promise<'shared_file' | 'shared_text'> {
  const { workoutId, summaryText, photoLocalUri, dialogTitle } = params;
  const canShareFile = await Sharing.isAvailableAsync();

  if (canShareFile) {
    if (photoLocalUri) {
      try {
        await Sharing.shareAsync(photoLocalUri, { dialogTitle });
        return 'shared_file';
      } catch {
        // Fall through to sharing a generated text summary file
      }
    }

    const safeId = workoutId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const summaryFile = new File(Paths.cache, `workout_${safeId}.txt`);
    summaryFile.create();
    await summaryFile.write(summaryText);
    await Sharing.shareAsync(summaryFile.uri, {
      dialogTitle,
      mimeType: 'text/plain',
    });
    return 'shared_file';
  }

  await Share.share({ message: summaryText, title: dialogTitle });
  return 'shared_text';
}
