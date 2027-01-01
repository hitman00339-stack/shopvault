import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import crypto from 'crypto';

export const SUPABASE_BUCKET = 'shopvault-images';
export const SUPABASE_INVOICES_BUCKET =
  process.env.SUPABASE_INVOICES_BUCKET?.trim() || 'shopvault-invoices';
export const MAX_STORAGE_UPLOAD_BYTES = 2 * 1024 * 1024; // 2MB hard reject

let supabaseClient: SupabaseClient | null = null;

function getSupabaseClient(): SupabaseClient {
  if (!supabaseClient) {
    const supabaseUrl = process.env.SUPABASE_URL?.trim();
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error(
        'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured for file uploads.',
      );
    }

    supabaseClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });
  }
  return supabaseClient;
}

/**
 * Uploads an in-memory Multer file buffer to Supabase Storage bucket `shopvault-images`
 * and returns its full public `https://` URL. Enforces a 2MB hard cap.
 */
export async function uploadImageToSupabase(
  file: Express.Multer.File,
  folder: 'orders' | 'reviews' | 'support' | 'products' | 'wa-campaigns',
): Promise<string> {
  const byteSize = file.buffer?.byteLength ?? file.size ?? 0;
  if (!file.buffer || byteSize <= 0) {
    throw new Error('Uploaded file buffer is empty.');
  }
  if (byteSize > MAX_STORAGE_UPLOAD_BYTES) {
    const err = new Error(
      'Uploaded image exceeds 2MB maximum size limit. Please compress and retry.',
    ) as Error & { status?: number };
    err.status = 413;
    throw err;
  }

  const client = getSupabaseClient();
  const safeBase = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
  const uniqueId = crypto.randomBytes(6).toString('hex');
  const objectPath = `${folder}/${Date.now()}-${uniqueId}-${safeBase}`;

  const { error } = await client.storage
    .from(SUPABASE_BUCKET)
    .upload(objectPath, file.buffer, {
      contentType: file.mimetype || 'application/octet-stream',
      upsert: false,
    });

  if (error) {
    throw new Error(`Supabase Storage upload failed: ${error.message}`);
  }

  const { data } = client.storage
    .from(SUPABASE_BUCKET)
    .getPublicUrl(objectPath);

  if (!data?.publicUrl || !data.publicUrl.startsWith('https://')) {
    throw new Error('Supabase Storage did not return a valid public HTTPS URL.');
  }

  return data.publicUrl;
}

/**
 * Uploads a generated PDF invoice buffer to Supabase Storage bucket `shopvault-invoices`
 * and returns its public `https://` URL. Upserts cleanly for order invoice regeneration.
 */
export async function uploadPdfToSupabase(
  buffer: Buffer,
  filename: string,
): Promise<string> {
  if (!buffer || buffer.byteLength <= 0) {
    throw new Error('Invoice PDF buffer is empty.');
  }
  const client = getSupabaseClient();
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_') || 'invoice.pdf';
  const objectPath = safeName;

  const { error } = await client.storage
    .from(SUPABASE_INVOICES_BUCKET)
    .upload(objectPath, buffer, {
      contentType: 'application/pdf',
      upsert: true,
    });

  if (error) {
    throw new Error(`Supabase invoice upload failed: ${error.message}`);
  }

  const { data } = client.storage
    .from(SUPABASE_INVOICES_BUCKET)
    .getPublicUrl(objectPath);

  if (!data?.publicUrl || !data.publicUrl.startsWith('https://')) {
    throw new Error('Supabase Storage did not return a valid invoice HTTPS URL.');
  }

  return data.publicUrl;
}

/**
 * Removes orphan uploaded files older than `olderThanDays` that are not referenced in DB.
 */
export async function cleanupOldSupabaseUploads(
  olderThanDays = 60,
  referencedUrls: Set<string>,
): Promise<number> {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceRoleKey) return 0;

  const client = getSupabaseClient();
  const cutoffMs = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
  const folders: Array<'orders' | 'reviews' | 'support' | 'products'> = [
    'orders',
    'reviews',
    'support',
    'products',
  ];
  let removedCount = 0;

  for (const folder of folders) {
    try {
      const { data: items, error } = await client.storage
        .from(SUPABASE_BUCKET)
        .list(folder, { limit: 200 });
      if (error || !Array.isArray(items) || items.length === 0) continue;

      const toDelete: string[] = [];
      for (const item of items) {
        if (!item.name || item.name === '.emptyFolderPlaceholder') continue;
        const createdMs = item.created_at
          ? new Date(item.created_at).getTime()
          : NaN;
        if (!Number.isFinite(createdMs) || createdMs > cutoffMs) continue;

        const objectPath = `${folder}/${item.name}`;
        const { data: pub } = client.storage
          .from(SUPABASE_BUCKET)
          .getPublicUrl(objectPath);
        const publicUrl = pub?.publicUrl ?? '';
        if (
          publicUrl &&
          !referencedUrls.has(publicUrl) &&
          !referencedUrls.has(objectPath)
        ) {
          toDelete.push(objectPath);
        }
      }

      if (toDelete.length > 0) {
        const { error: delErr } = await client.storage
          .from(SUPABASE_BUCKET)
          .remove(toDelete);
        if (!delErr) {
          removedCount += toDelete.length;
        }
      }
    } catch (err) {
      console.warn(`Supabase storage cleanup warning for ${folder}:`, err);
    }
  }

  return removedCount;
}
