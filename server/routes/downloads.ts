import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Router, type Request, type Response } from 'express';
import { getAppDownloadsConfig, saveAppDownloadsConfig } from '../tenantUtils.ts';
import type { AppDownloadsConfig } from '../../src/shared/types.ts';

type DownloadKind = 'android' | 'windows' | 'guide';

interface CachedMeta {
  kind: DownloadKind;
  sourceUrl: string;
  filename: string;
  contentType: string;
  size: number;
  etag: string;
  lastModified: string;
  detectedVersion: string;
  fetchedAt: number;
  checkedAt: number;
}

interface UpstreamProbeResult {
  etag: string;
  lastModified: string;
  contentLength: number;
  contentType: string;
  upstreamFilename: string;
  detectedVersion: string;
}

const REVALIDATE_TTL_MS = 5 * 60 * 1000;
const PROBE_TIMEOUT_MS = 15_000;
const FETCH_TIMEOUT_MS = 90_000;
const inFlightDownloads = new Map<string, Promise<{ filePath: string; meta: CachedMeta }>>();
let inFlightVersionSync: Promise<AppDownloadsConfig> | null = null;
let lastVersionSyncAt = 0;

function normalizeKind(raw: string): DownloadKind | null {
  const lower = String(raw || '').trim().toLowerCase();
  if (lower === 'android' || lower === 'android.apk') return 'android';
  if (lower === 'windows' || lower === 'windows.exe') return 'windows';
  if (lower === 'guide' || lower === 'guide.pdf') return 'guide';
  return null;
}

function getDownloadsCacheDir(): string {
  const customDb = process.env.KLYO_DB_PATH?.trim();
  const baseDir = customDb ? path.dirname(path.resolve(customDb)) : path.resolve(process.cwd(), 'data');
  const dir = path.join(baseDir, 'downloads');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function sanitizeVersionTag(version: string): string {
  const cleaned = version.trim().replace(/[^a-zA-Z0-9._-]/g, '');
  return cleaned ? `-${cleaned}` : '';
}

function parseContentDispositionFilename(headerValue: string | null): string {
  if (!headerValue) return '';
  const utfMatch = headerValue.match(/filename\*=UTF-8''([^;\n]+)/i);
  if (utfMatch?.[1]) {
    try {
      return decodeURIComponent(utfMatch[1].trim().replace(/^["']|["']$/g, ''));
    } catch {
      return utfMatch[1].trim();
    }
  }
  const plainMatch = headerValue.match(/filename=["']?([^"';\n]+)["']?/i);
  return plainMatch?.[1]?.trim() || '';
}

function extractVersionFromFilename(filename: string): string {
  if (!filename) return '';
  const match = filename.match(/(?:^|[^0-9])(v?\d+\.\d+(?:\.\d+){0,2})/i);
  if (!match?.[1]) return '';
  const raw = match[1];
  return raw.toLowerCase().startsWith('v') ? `v${raw.slice(1)}` : `v${raw}`;
}

function buildBrandedFilename(kind: DownloadKind, version: string): string {
  if (kind === 'android') return `KLYO-Android${sanitizeVersionTag(version)}.apk`;
  if (kind === 'windows') return `KLYO-Windows${sanitizeVersionTag(version)}.exe`;
  return 'KLYO-Guide.pdf';
}

function resolveDownloadSpec(
  kind: DownloadKind,
  cfg: AppDownloadsConfig
): { sourceUrl: string; version: string; filename: string; defaultContentType: string } | null {
  if (kind === 'android') {
    const sourceUrl = String(cfg.android_apk_url || '').trim();
    if (!sourceUrl) return null;
    const version = String(cfg.android_apk_version || '').trim();
    return {
      sourceUrl,
      version,
      filename: buildBrandedFilename('android', version),
      defaultContentType: 'application/vnd.android.package-archive',
    };
  }
  if (kind === 'windows') {
    const sourceUrl = String(cfg.windows_exe_url || '').trim();
    if (!sourceUrl) return null;
    const version = String(cfg.windows_exe_version || '').trim();
    return {
      sourceUrl,
      version,
      filename: buildBrandedFilename('windows', version),
      defaultContentType: 'application/vnd.microsoft.portable-executable',
    };
  }
  const sourceUrl = String(cfg.guide_pdf_url || '').trim();
  if (!sourceUrl) return null;
  return {
    sourceUrl,
    version: '',
    filename: 'KLYO-Guide.pdf',
    defaultContentType: 'application/pdf',
  };
}

function readCacheEntry(cacheDir: string, kind: DownloadKind, urlHash: string): { filePath: string; meta: CachedMeta; metaPath: string } | null {
  const binPath = path.join(cacheDir, `${kind}-${urlHash}.bin`);
  const metaPath = path.join(cacheDir, `${kind}-${urlHash}.meta.json`);
  if (!fs.existsSync(binPath) || !fs.existsSync(metaPath)) return null;

  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as CachedMeta;
    const stat = fs.statSync(binPath);
    if (!stat.isFile() || stat.size <= 0) return null;
    return { filePath: binPath, meta, metaPath };
  } catch {
    return null;
  }
}

function cleanupOldKindFiles(cacheDir: string, kind: DownloadKind, keepHash: string): void {
  try {
    for (const entry of fs.readdirSync(cacheDir)) {
      if (entry.startsWith(`${kind}-`) && !entry.startsWith(`${kind}-${keepHash}.`)) {
        fs.unlinkSync(path.join(cacheDir, entry));
      }
    }
  } catch {
    // non-fatal cache cleanup
  }
}

async function probeUpstreamMeta(sourceUrl: string): Promise<UpstreamProbeResult | null> {
  try {
    const response = await fetch(sourceUrl, {
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      headers: {
        Accept: '*/*',
        'User-Agent': 'KLYO-Portal-Downloader/1.0',
      },
    });
    if (!response.ok) return null;
    const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (contentType.includes('text/html')) return null;

    const upstreamFilename = parseContentDispositionFilename(response.headers.get('content-disposition'));
    return {
      etag: (response.headers.get('etag') || '').trim(),
      lastModified: (response.headers.get('last-modified') || '').trim(),
      contentLength: Number(response.headers.get('content-length') || 0),
      contentType,
      upstreamFilename,
      detectedVersion: extractVersionFromFilename(upstreamFilename),
    };
  } catch {
    return null;
  }
}

function doesProbeMatchCache(probe: UpstreamProbeResult, meta: CachedMeta): boolean {
  if (probe.contentLength > 0 && probe.contentLength !== meta.size) return false;
  if (probe.etag && meta.etag) {
    return probe.etag === meta.etag;
  }
  if (probe.lastModified && meta.lastModified) {
    return probe.lastModified === meta.lastModified;
  }
  return false;
}

async function persistDetectedVersion(kind: DownloadKind, detectedVersion: string): Promise<void> {
  if (!detectedVersion || (kind !== 'android' && kind !== 'windows')) return;
  try {
    const cfg = await getAppDownloadsConfig();
    if (kind === 'android' && cfg.android_apk_version !== detectedVersion) {
      await saveAppDownloadsConfig({ ...cfg, android_apk_version: detectedVersion });
    } else if (kind === 'windows' && cfg.windows_exe_version !== detectedVersion) {
      await saveAppDownloadsConfig({ ...cfg, windows_exe_version: detectedVersion });
    }
  } catch {
    // non-fatal DB update
  }
}

async function ensureCachedAsset(
  kind: DownloadKind,
  sourceUrl: string,
  fallbackFilename: string,
  defaultContentType: string,
  forceCheck = false
): Promise<{ filePath: string; meta: CachedMeta }> {
  const cacheDir = getDownloadsCacheDir();
  const urlHash = crypto.createHash('sha256').update(sourceUrl).digest('hex').slice(0, 12);

  const existing = readCacheEntry(cacheDir, kind, urlHash);
  if (existing) {
    const ageSinceCheck = Date.now() - Number(existing.meta.checkedAt || existing.meta.fetchedAt || 0);
    if (!forceCheck && ageSinceCheck <= REVALIDATE_TTL_MS) {
      return { filePath: existing.filePath, meta: existing.meta };
    }

    const probe = await probeUpstreamMeta(sourceUrl);
    if (probe && doesProbeMatchCache(probe, existing.meta)) {
      const updatedVersion = probe.detectedVersion || existing.meta.detectedVersion;
      const updatedMeta: CachedMeta = {
        ...existing.meta,
        detectedVersion: updatedVersion,
        filename: updatedVersion ? buildBrandedFilename(kind, updatedVersion) : existing.meta.filename,
        checkedAt: Date.now(),
      };
      try {
        fs.writeFileSync(existing.metaPath, JSON.stringify(updatedMeta), 'utf8');
      } catch {
        // ignore meta refresh write error
      }
      if (updatedVersion) {
        await persistDetectedVersion(kind, updatedVersion);
      }
      return { filePath: existing.filePath, meta: updatedMeta };
    }
    if (!probe && existing) {
      // Upstream temporarily unreachable; serve existing validated cache safely
      return { filePath: existing.filePath, meta: existing.meta };
    }
  }

  const flightKey = `${kind}:${urlHash}`;
  const existingFlight = inFlightDownloads.get(flightKey);
  if (existingFlight) return existingFlight;

  const job = (async () => {
    const tmpPath = path.join(cacheDir, `${kind}-${urlHash}.${Date.now()}.tmp`);
    const binPath = path.join(cacheDir, `${kind}-${urlHash}.bin`);
    const metaPath = path.join(cacheDir, `${kind}-${urlHash}.meta.json`);

    try {
      const response = await fetch(sourceUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          Accept: '*/*',
          'User-Agent': 'KLYO-Portal-Downloader/1.0',
        },
      });

      if (!response.ok || !response.body) {
        throw new Error(`Upstream returned HTTP ${response.status}`);
      }

      const rawContentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (rawContentType.includes('text/html')) {
        throw new Error('La source distante a renvoyé une page HTML au lieu du fichier attendu.');
      }

      const contentType = rawContentType && rawContentType !== 'application/octet-stream'
        ? rawContentType
        : defaultContentType;

      const upstreamFilename = parseContentDispositionFilename(response.headers.get('content-disposition'));
      const detectedVersion = extractVersionFromFilename(upstreamFilename);
      const finalFilename = detectedVersion ? buildBrandedFilename(kind, detectedVersion) : fallbackFilename;

      const writeStream = fs.createWriteStream(tmpPath);
      const nodeReadable = Readable.fromWeb(response.body as unknown as import('node:stream/web').ReadableStream);
      await pipeline(nodeReadable, writeStream);

      const stat = fs.statSync(tmpPath);
      if (stat.size <= 0) {
        throw new Error('Fichier téléchargé vide.');
      }

      const expectedLen = Number(response.headers.get('content-length') || 0);
      if (expectedLen > 0 && stat.size !== expectedLen) {
        throw new Error(`Taille incomplète (${stat.size}/${expectedLen} octets).`);
      }

      const nowMs = Date.now();
      const meta: CachedMeta = {
        kind,
        sourceUrl,
        filename: finalFilename,
        contentType,
        size: stat.size,
        etag: (response.headers.get('etag') || '').trim(),
        lastModified: (response.headers.get('last-modified') || '').trim(),
        detectedVersion,
        fetchedAt: nowMs,
        checkedAt: nowMs,
      };

      fs.renameSync(tmpPath, binPath);
      fs.writeFileSync(metaPath, JSON.stringify(meta), 'utf8');
      cleanupOldKindFiles(cacheDir, kind, urlHash);

      if (detectedVersion) {
        await persistDetectedVersion(kind, detectedVersion);
      }

      return { filePath: binPath, meta };
    } catch (err) {
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // ignore
        }
      }
      throw err;
    } finally {
      inFlightDownloads.delete(flightKey);
    }
  })();

  inFlightDownloads.set(flightKey, job);
  return job;
}

export async function syncAppVersionsFromUpstream(options?: {
  force?: boolean;
  warmFiles?: boolean;
}): Promise<AppDownloadsConfig> {
  const force = Boolean(options?.force);
  const warmFiles = Boolean(options?.warmFiles);

  const current = await getAppDownloadsConfig();
  if (process.env.KLYO_DISABLE_WARM_CACHE === 'true') {
    return current;
  }
  if (!force && Date.now() - lastVersionSyncAt < REVALIDATE_TTL_MS) {
    return current;
  }
  if (inFlightVersionSync) {
    return inFlightVersionSync;
  }

  inFlightVersionSync = (async () => {
    try {
      const cfg = await getAppDownloadsConfig();
      const [apkProbe, exeProbe] = await Promise.all([
        /^https?:\/\//i.test(cfg.android_apk_url || '') ? probeUpstreamMeta(cfg.android_apk_url) : Promise.resolve(null),
        /^https?:\/\//i.test(cfg.windows_exe_url || '') ? probeUpstreamMeta(cfg.windows_exe_url) : Promise.resolve(null),
      ]);

      let changed = false;
      const next: AppDownloadsConfig = { ...cfg };

      if (apkProbe?.detectedVersion && apkProbe.detectedVersion !== cfg.android_apk_version) {
        next.android_apk_version = apkProbe.detectedVersion;
        changed = true;
      }
      if (exeProbe?.detectedVersion && exeProbe.detectedVersion !== cfg.windows_exe_version) {
        next.windows_exe_version = exeProbe.detectedVersion;
        changed = true;
      }

      const saved = changed ? await saveAppDownloadsConfig(next) : cfg;
      lastVersionSyncAt = Date.now();

      if (warmFiles) {
        const kinds: DownloadKind[] = ['android', 'windows', 'guide'];
        void Promise.all(
          kinds.map((kind) => {
            const spec = resolveDownloadSpec(kind, saved);
            if (!spec || !/^https?:\/\//i.test(spec.sourceUrl)) return Promise.resolve();
            return ensureCachedAsset(kind, spec.sourceUrl, spec.filename, spec.defaultContentType, force).catch(
              () => undefined
            );
          })
        );
      }

      return saved;
    } finally {
      inFlightVersionSync = null;
    }
  })();

  return inFlightVersionSync;
}

export async function warmDownloadsCache(): Promise<void> {
  await syncAppVersionsFromUpstream({ force: true, warmFiles: true });
}

async function handleDownloadRequest(req: Request, res: Response, headOnly: boolean): Promise<void> {
  const kind = normalizeKind(req.params.kind);
  if (!kind) {
    res.status(404).json({ error: 'Fichier introuvable.', code: 'not_found' });
    return;
  }

  const cfg = await getAppDownloadsConfig();
  const spec = resolveDownloadSpec(kind, cfg);
  if (!spec) {
    res.status(404).json({ error: 'Aucun lien configuré pour ce fichier.', code: 'not_configured' });
    return;
  }

  try {
    const { filePath, meta } = await ensureCachedAsset(
      kind,
      spec.sourceUrl,
      spec.filename,
      spec.defaultContentType
    );

    res.setHeader('Content-Type', meta.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${meta.filename}"`);
    res.setHeader('Content-Length', String(meta.size));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (headOnly) {
      res.status(200).end();
      return;
    }

    res.sendFile(filePath, (err) => {
      if (err && !res.headersSent) {
        res.status(500).json({ error: 'Erreur lors de la lecture du fichier.', code: 'stream_error' });
      }
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Téléchargement indisponible.';
    res.status(502).json({
      error: `Impossible de récupérer le fichier pour le moment (${msg}).`,
      code: 'download_unavailable',
    });
  }
}

const router = Router();

router.head('/:kind', (req, res) => {
  void handleDownloadRequest(req, res, true);
});

router.get('/:kind', (req, res) => {
  void handleDownloadRequest(req, res, false);
});

export default router;
