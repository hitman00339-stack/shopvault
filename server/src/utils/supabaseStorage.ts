import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_BUCKET = 'shopvault-images';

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
 * and returns its full public `https://` URL.
 */
export async function uploadImageToSupabase(
  file: Express.Multer.File,
  folder: 'orders' | 'reviews' | 'support' | 'products',
): Promise<string> {
  const client = getSupabaseClient();
  const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
  const randomSuffix = Math.random().toString(36).slice(2, 8);
  const objectPath = `${folder}/${Date.now()}-${randomSuffix}-${safeName}`;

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
