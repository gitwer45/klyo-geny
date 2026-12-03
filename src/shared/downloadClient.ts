export type ClientDownloadKind = 'android' | 'windows' | 'guide';

export function getSameOriginDownloadPath(kind: ClientDownloadKind): string {
  return `/api/downloads/${kind}`;
}

export function getPublicDownloadUrl(kind: ClientDownloadKind): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/api/downloads/${kind}`;
  }
  return `/api/downloads/${kind}`;
}

export function getDownloadFilename(kind: ClientDownloadKind, version?: string): string {
  const cleanVer = (version || '').trim().replace(/[^a-zA-Z0-9._-]/g, '');
  const tag = cleanVer ? `-${cleanVer}` : '';
  if (kind === 'android') return `KLYO-Android${tag}.apk`;
  if (kind === 'windows') return `KLYO-Windows${tag}.exe`;
  return 'KLYO-Guide.pdf';
}

export async function triggerInPageDownload(
  kind: ClientDownloadKind,
  version?: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const path = getSameOriginDownloadPath(kind);
  const filename = getDownloadFilename(kind, version);

  try {
    const check = await fetch(path, {
      method: 'HEAD',
      cache: 'no-store',
    });
    if (!check.ok) {
      let errMsg = 'Téléchargement temporairement indisponible.';
      try {
        const getTry = await fetch(path, { method: 'GET', cache: 'no-store' });
        const data = (await getTry.json()) as { error?: string };
        if (data?.error) errMsg = data.error;
      } catch {
        // ignore JSON parse fallback
      }
      return { ok: false, error: errMsg };
    }
  } catch {
    return { ok: false, error: 'Connexion impossible pour préparer le fichier.' };
  }

  const link = document.createElement('a');
  link.href = path;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    link.remove();
  }, 1500);

  return { ok: true };
}
