import imageCompression from 'browser-image-compression';

export interface CompressImageOptions {
  maxSizeMB?: number;
  maxWidthOrHeight?: number;
  preferredMimeType?: 'image/webp' | 'image/jpeg';
}

/**
 * Compresses an uploaded image client-side before sending to API / Supabase Storage.
 * Defaults to 0.5MB max, 1200px max dimension, and WebP conversion for storage efficiency.
 */
export async function compressUploadImage(
  file: File,
  options?: CompressImageOptions,
): Promise<File> {
  const maxSizeMB = options?.maxSizeMB ?? 0.5;
  const maxWidthOrHeight = options?.maxWidthOrHeight ?? 1200;
  const preferredMimeType = options?.preferredMimeType ?? 'image/webp';
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'upload';

  try {
    const compressed = await imageCompression(file, {
      maxSizeMB,
      maxWidthOrHeight,
      useWebWorker: true,
      fileType: preferredMimeType,
    });
    const outType =
      (compressed as Blob).type || preferredMimeType || file.type || 'image/webp';
    const ext = outType.includes('webp') ? 'webp' : 'jpg';
    return compressed instanceof File
      ? new File([compressed], `${baseName}.${ext}`, { type: outType })
      : new File([compressed], `${baseName}.${ext}`, { type: outType });
  } catch {
    try {
      const jpegFallback = await imageCompression(file, {
        maxSizeMB,
        maxWidthOrHeight,
        useWebWorker: true,
        fileType: 'image/jpeg',
      });
      return new File([jpegFallback], `${baseName}.jpg`, {
        type: 'image/jpeg',
      });
    } catch {
      return file;
    }
  }
}
