import type express from 'express';

export interface PlaylistAuthDeps {
  getAllowedUid: () => string | undefined;
  verifyIdToken: (token: string) => Promise<{ uid: string }>;
}

export function extractBearerToken(authorizationHeader: string | string[] | undefined): string | null {
  if (typeof authorizationHeader !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  const token = match?.[1]?.trim();
  return token && token.length > 0 ? token : null;
}

export function createPlaylistAuthMiddleware(deps: PlaylistAuthDeps) {
  return async function playlistAuthMiddleware(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ): Promise<void> {
    const allowedUid = deps.getAllowedUid()?.trim();
    if (!allowedUid) {
      res.status(403).json({
        error: 'Erişim kapalı: ALLOWED_UID ortam değişkeni tanımlı değil.',
      });
      return;
    }

    const idToken = extractBearerToken(req.headers.authorization);
    if (!idToken) {
      res.status(401).json({
        error: 'Oturum doğrulaması gerekli. Lütfen Google hesabınızla giriş yapın.',
      });
      return;
    }

    try {
      const decoded = await deps.verifyIdToken(idToken);
      if (!decoded?.uid || decoded.uid !== allowedUid) {
        res.status(403).json({
          error: 'Bu işlem için yetkiniz bulunmuyor.',
        });
        return;
      }
      next();
    } catch {
      res.status(401).json({
        error: 'Geçersiz veya süresi dolmuş oturum. Lütfen tekrar giriş yapın.',
      });
    }
  };
}
