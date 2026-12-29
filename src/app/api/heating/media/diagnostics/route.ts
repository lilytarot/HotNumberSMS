import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { adminDenied } from '@/lib/heating-auth';
import { diagnosePrivateMediaStorage, MediaStorageError } from '@/lib/media-storage';

export const runtime = 'nodejs';

export async function POST() {
  const { user, response } = await adminDenied();
  if (!user) return response;
  try {
    await prisma.museMedia.count();
  } catch (error) {
    const prismaCode = typeof error === 'object' && error && 'code' in error ? String(error.code) : 'unknown';
    const cause = prismaCode === 'P2021' || prismaCode === 'P2022' ? 'media_database_schema_missing' : 'database_unavailable';
    console.error('muse_media_admin_diagnostic_failed', { cause, prismaCode });
    return NextResponse.json({ data: { status: 'unavailable', cause, message: cause === 'media_database_schema_missing' ? 'A tabela ou colunas de mídia não existem no banco. Rode a migration Prisma.' : 'O banco de dados está indisponível.' } });
  }
  try {
    const result = await diagnosePrivateMediaStorage();
    return NextResponse.json({ data: { ...result, message: 'Storage configurado e bucket privado acessível.' } });
  } catch (error) {
    const cause = error instanceof MediaStorageError ? error.category : 'unknown';
    const operation = error instanceof MediaStorageError ? error.operation : 'unknown';
    const status = error instanceof MediaStorageError ? error.status : undefined;
    console.error('muse_media_admin_diagnostic_failed', { cause, operation, status });
    const messages: Record<string, string> = {
      missing_environment: 'Falta SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY no ambiente Production do Vercel.',
      invalid_url: 'SUPABASE_URL não é uma URL válida.',
      credentials_rejected: 'Supabase recusou a credencial. Confirme que SUPABASE_SERVICE_ROLE_KEY contém a Secret key sb_secret_… ou a service_role legada do mesmo projeto.',
      bucket_missing: 'Bucket não encontrado e não foi possível criá-lo. Confira a permissão da credencial no Supabase Storage.',
      bucket_not_private: 'O bucket existente está público. O bucket de mídia precisa ser privado.',
      network_error: 'O servidor não conseguiu alcançar o Supabase Storage.',
      timeout: 'O Supabase Storage não respondeu dentro do limite de tempo.',
      provider_rejected: 'O Supabase Storage recusou a operação. Consulte os logs do Vercel para o código interno.',
      object_missing: 'O objeto de mídia não existe no Supabase Storage.',
      unknown: 'Não foi possível diagnosticar o Supabase Storage.',
    };
    return NextResponse.json({ data: { status: 'unavailable', cause, operation, http_status: status || null, message: messages[cause] || messages.unknown } });
  }
}
