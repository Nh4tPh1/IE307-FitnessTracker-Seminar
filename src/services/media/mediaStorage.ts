
import { Directory, File, Paths } from 'expo-file-system';

const MEDIA_DIRECTORY = new Directory(
    Paths.document,
    'fitness-tracker-media'
);

export type MediaType = 'avatar' | 'workout';

function getExtension(uri: string): string {
    const cleanUri = uri.split('?')[0];
    const extension = cleanUri.match(/\.([a-zA-Z0-9]+)$/)?.[1];

    return extension?.toLowerCase() || 'jpg';
}

function generateFileName(type: MediaType, extension: string): string {
    return `${type}_${Date.now()}_${Math.random()
        .toString(36)
        .slice(2, 8)}.${extension}`;
}

export async function saveImage(
    sourceUri: string,
    type: MediaType
): Promise<string> {
    if (!sourceUri) {
        throw new Error('Image URI is empty.');
    }

    MEDIA_DIRECTORY.create({
        idempotent: true,
        intermediates: true,
    });

    const extension = getExtension(sourceUri);
    const fileName = generateFileName(type, extension);

    const sourceFile = new File(sourceUri);
    const destinationFile = new File(MEDIA_DIRECTORY, fileName);

    await sourceFile.copy(destinationFile);

    if (!destinationFile.exists) {
        throw new Error('Failed to save image.');
    }

    return destinationFile.uri;
}

export async function deleteImage(uri: string): Promise<void> {
    if (!uri) return;

    const file = new File(uri);

    if (file.exists) {
        file.delete();
    }
}

export function isImageAvailable(uri: string | null | undefined): boolean {
    if (!uri) return false;

    try {
        return new File(uri).exists;
    } catch {
        return false;
    }
}
