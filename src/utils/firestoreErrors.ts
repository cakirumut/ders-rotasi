import { auth } from '../firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export class StructuredFirestoreError extends Error {
  readonly code: string;
  readonly info: FirestoreErrorInfo;
  readonly originalError: unknown;

  constructor(info: FirestoreErrorInfo, code: string, originalError: unknown) {
    super(JSON.stringify(info));
    this.name = 'StructuredFirestoreError';
    this.code = code;
    this.info = info;
    this.originalError = originalError;
  }
}

export function extractFirebaseErrorCode(error: unknown): string {
  if (error instanceof StructuredFirestoreError) {
    return error.code;
  }
  if (error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string') {
    return (error as { code: string }).code;
  }
  return '';
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const user = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid ?? null,
      email: user?.email ?? null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId ?? null,
      providerInfo:
        user?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new StructuredFirestoreError(errInfo, extractFirebaseErrorCode(error), error);
}

export function formatFirestoreErrorTurkish(error: unknown, fallbackAction = 'Bulut işlemi'): string {
  const code = extractFirebaseErrorCode(error);
  const rawMessage =
    error instanceof StructuredFirestoreError
      ? error.info.error
      : error instanceof Error
        ? error.message
        : String(error);
  const lower = rawMessage.toLowerCase();

  if (code === 'resource-exhausted' || lower.includes('quota exceeded')) {
    return 'Firestore günlük ücretsiz kullanım kotası doldu. Değişiklikleriniz bu cihazda saklanmaya devam eder; kota ertesi gün yenilenir.';
  }
  if (code === 'permission-denied' || lower.includes('missing or insufficient permissions')) {
    return `${fallbackAction} yetki nedeniyle reddedildi. Google hesabınızla yeniden giriş yapıp tekrar deneyin.`;
  }
  if (code === 'unavailable' || lower.includes('offline') || lower.includes('network')) {
    return 'Bulut sunucusuna şu an ulaşılamıyor. Çevrimdışı önbellek aktif; bağlantı geldiğinde otomatik eşitlenecek.';
  }
  if (code === 'unauthenticated') {
    return 'Bulut veritabanına erişmek için Google hesabınızla giriş yapmanız gerekiyor.';
  }
  if (code === 'invalid-argument' || lower.includes('exceeds the maximum allowed size') || lower.includes('1 mb')) {
    return 'Ders verisi Firestore belge sınırını (1 MB) veya alan kısıtlarını aşıyor. Video sayısını azaltıp tekrar deneyin.';
  }
  if (rawMessage && !rawMessage.startsWith('{') && rawMessage.length <= 220) {
    return rawMessage;
  }
  return `${fallbackAction} sırasında bir hata oluştu. Lütfen internet bağlantınızı kontrol edip tekrar deneyin.`;
}
