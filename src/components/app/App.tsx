import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { tools } from '../../data/tools';
import type { ToolDef } from '../../data/tools';
import { formatFileSize } from '../../lib/download';
import {
  addPersistentFile,
  clearPersistentFiles,
  getPersistentBlob,
  listPersistentFiles,
  removePersistentFile,
} from '../../lib/persistent-files';
import type { PersistentFileMeta } from '../../lib/persistent-files';
import { ToolErrorBoundary } from '../tools/shared';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { App as NativeApp } from '@capacitor/app';
import { applySystemBars } from '../../ui/native-chrome';
import { runBackGuard } from '../../ui/back-guard';
import {
  saveBytesNative,
  listNativeFolder,
  deleteNativeFile,
  shareNativeFile,
} from '../../ui/save';
import { useVirtualizer } from '@tanstack/react-virtual';
import { thumbnailQueue } from '../../lib/thumbnail-queue';
import type { ThumbnailEntry } from '../../lib/thumbnail-queue';
import { renderPageThumbnail } from '../../ui/render';
import { Filesystem } from '@capacitor/filesystem';

const isNativeApp = (): boolean => Capacitor.isNativePlatform();

/** One Files-tab row: a vaulted file, a public-disk file, or both merged. */
interface SavedFile {
  id: string;
  name: string;
  type: string;
  size: number;
  createdAt: number;
  blob: Blob | null;
  native?: { directory: 'Documents' | 'External'; uri?: string };
  persistent?: { tool: string };
}

/**
 * FileBound app shell (/app) — the installable, mobile-first face of the
 * toolkit. Screens: Home, All Tools, Files, Settings + the eight real
 * tools (lazy-loaded so the shell opens instantly). Everything runs
 * on-device; downloads made inside tools are captured (in memory only)
 * so they appear on the Files tab for this session.
 */

const CompressTool = lazy(() => import('../tools/CompressTool'));
const MergeTool = lazy(() => import('../tools/MergeTool'));
const SplitTool = lazy(() => import('../tools/SplitTool'));
const ImagesTool = lazy(() => import('../tools/ImagesTool'));
const WatermarkTool = lazy(() => import('../tools/WatermarkTool'));
const ProtectTool = lazy(() => import('../tools/ProtectTool'));
const OrganizeTool = lazy(() => import('../tools/OrganizeTool'));
const OcrTool = lazy(() => import('../tools/OcrTool'));

const TOOL_COMPONENTS: Record<string, ComponentType> = {
  compress: CompressTool,
  merge: MergeTool,
  split: SplitTool,
  'images-to-pdf': ImagesTool,
  watermark: WatermarkTool,
  protect: ProtectTool,
  'rotate-reorder': OrganizeTool,
  ocr: OcrTool,
};

type TabId = 'home' | 'tools' | 'files' | 'settings';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/* ------------------------------ icons ------------------------------ */

function Svg({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? 'h-5 w-5'}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

type IconProps = { className?: string };

function ToolIcon({ slug, className }: { slug: string; className?: string }) {
  return (
    <Svg className={className}>
      {slug === 'compress' && (
        <>
          <path d="M20 4L9.5 14.5" />
          <path d="M9.5 9.5v5h5" />
          <path d="M4 20l10.5-10.5" />
          <path d="M14.5 14.5v-5h-5" />
        </>
      )}
      {slug === 'merge' && (
        <>
          <rect x="3.5" y="3.5" width="10" height="10" rx="2.5" />
          <rect x="10.5" y="10.5" width="10" height="10" rx="2.5" />
        </>
      )}
      {slug === 'split' && (
        <>
          <rect x="4" y="4" width="16" height="16" rx="2.5" />
          <path d="M12 4v16" strokeDasharray="3 2.2" />
        </>
      )}
      {slug === 'images-to-pdf' && (
        <>
          <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="M4.5 17.5l4.5-4.5 3.5 3.5 3-3 4 4.5" />
        </>
      )}
      {slug === 'watermark' && (
        <text
          x="12"
          y="16.8"
          textAnchor="middle"
          fontSize="11.5"
          fontFamily="Georgia, 'Times New Roman', serif"
          fontWeight="600"
          fill="currentColor"
          stroke="none"
        >
          Aa
        </text>
      )}
      {slug === 'protect' && (
        <>
          <path d="M12 3l7 2.5V11c0 4.6-3 7.8-7 9.5C8 18.8 5 15.6 5 11V5.5L12 3z" />
          <circle cx="12" cy="10.4" r="1.7" />
          <path d="M12 12.1v2.6" />
        </>
      )}
      {slug === 'rotate-reorder' && (
        <>
          <path d="M20 12a8 8 0 1 1-2.34-5.66" />
          <path d="M20.2 3.2v3.8h-3.8" />
          <rect x="9.3" y="9.3" width="5.4" height="5.4" rx="1.2" />
        </>
      )}
      {slug === 'ocr' && (
        <>
          <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
          <path d="M7.5 12h9" />
        </>
      )}
    </Svg>
  );
}

const HomeIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M4 11l8-7 8 7" />
    <path d="M6 9.3V20h12V9.3" />
    <path d="M10 20v-5h4v5" />
  </Svg>
);

const GridIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <rect x="4" y="4" width="6.5" height="6.5" rx="1.8" />
    <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8" />
    <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8" />
  </Svg>
);

const FolderIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
  </Svg>
);

const SlidersIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M4 7h8M16.5 7H20M4 12h1.5M10 12h10M4 17h10M18.5 17H20" />
    <circle cx="14" cy="7" r="2.2" />
    <circle cx="7.5" cy="12" r="2.2" />
    <circle cx="16" cy="17" r="2.2" />
  </Svg>
);

const SearchIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M15.8 15.8L20.5 20.5" />
  </Svg>
);

const LockIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Svg>
);

const ChevronRightIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M9 5l7 7-7 7" />
  </Svg>
);

const BackIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M15 5l-7 7 7 7" />
  </Svg>
);

const DownloadIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M12 4v10.5" />
    <path d="M8 10.5l4 4 4-4" />
    <path d="M4.5 17.5v2A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-1.5v-2" />
  </Svg>
);

const TrashIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M4.5 6.5h15" />
    <path d="M9.5 6.5V4.8h5v1.7" />
    <path d="M6.5 6.5l1 13h9l1-13" />
    <path d="M10 10.5v5.5M14 10.5v5.5" />
  </Svg>
);

const CheckIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);

const InfoIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5" />
    <circle cx="12" cy="8" r="0.7" fill="currentColor" stroke="none" />
  </Svg>
);

const CloudIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M7 18.5h9.6a3.9 3.9 0 0 0 .8-7.7 5.4 5.4 0 0 0-10.5 1.1A4.4 4.4 0 0 0 7 18.5z" />
    <path d="M12 12v6M9.8 15.8L12 13.6l2.2 2.2" />
  </Svg>
);

const WindIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M3 8h9.5a2.8 2.8 0 1 0-2.8-2.8" />
    <path d="M2.5 12.5H16a2.8 2.8 0 1 1-2.8 2.8" />
    <path d="M3.5 17h6.5" />
  </Svg>
);

const ShareIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M13.5 3.5H20V10" />
    <path d="M20 3.5L11 12.5" />
    <path d="M19.5 13.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V7A1.5 1.5 0 0 1 6 5.5h5.5" />
  </Svg>
);

const MoonIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <path d="M20 13.5A8.5 8.5 0 1 1 10.5 4a6.8 6.8 0 0 0 9.5 9.5z" />
  </Svg>
);

const SunIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M19.1 4.9l-1.6 1.6M6.5 17.5l-1.6 1.6" />
  </Svg>
);

/* ------------------------------- strings ------------------------------- */

const STR = {
  homeTab: 'Home',
  toolsTab: 'All Tools',
  filesTab: 'Files',
  settingsTab: 'Settings',
  greetingMorning: 'Good morning',
  greetingAfternoon: 'Good afternoon',
  greetingEvening: 'Good evening',
  welcomeBack: 'Welcome back',
  yourTools: 'Your PDF tools',
  privacyPill: 'Private · Files stay on your device',
  searchPlaceholder: 'Search tools…',
  searchAria: 'Search tools',
  allTools: 'All tools',
  freeForever: '8 tools · free forever',
  noMatchPrefix: 'No tools match',
  recent: 'Recent on this device',
  seeAll: 'See all',
  homeNote: 'Free forever · Open source · No uploads, no ads',
  online: 'Online',
  offline: 'Offline',
  installBtn: 'Install app',
  filesTitle: 'Files',
  filesSubEmpty: 'Nothing here yet — files you create appear here.',
  filesSubCount: (n: number, size: string) =>
    `${n} ${n === 1 ? 'file' : 'files'} on this device · ${size}`,
  noFilesTitle: 'No files yet',
  noFilesBody:
    'Create a PDF with any tool and it will show up here — saved on this device, never uploaded.',
  browseTools: 'Browse tools',
  filesMemoryNote:
    'Saved on this device. Closing FileBound does not clear this list — your files were never uploaded.',
  filesDiskBody:
    'Create a PDF with any tool and save it — it appears here, in the FileBound folder on this device. Never uploaded.',
  filesDiskNote:
    'Saved on this device in the FileBound folder (Documents). Nothing ever leaves your device.',
  downloadAgain: (name: string) => `Download ${name} again`,
  removeAria: (name: string) => `Remove ${name} from this list`,
  settingsTitle: 'Settings',
  settingsSub: 'Everything stays on this device.',
  theme: 'Theme',
  themeSubLight: 'Light desk',
  themeSubDark: 'Dark desk',
  reduceMotion: 'Reduce motion',
  reduceMotionSub: 'Calmer transitions',
  offlineMode: 'Offline mode',
  offlineSubReady: 'Tools work without a connection',
  offlineSubLoading: 'Finishes after first load',
  ready: 'Ready',
  readyOffline: 'Ready · offline',
  installed: 'Installed',
  installedSub: 'FileBound lives on your home screen',
  onDevice: 'On device',
  installApp: 'Install FileBound',
  installSub: 'Add the app to your home screen',
  addHome: 'Add to home screen',
  addHomeSub: 'Use your browser menu → Install app',
  sessionFiles: 'Files on this device',
  sessionNone: 'Nothing saved this session',
  sessionCount: (n: number) => `${n} saved this session`,
  clear: 'Clear',
  about: 'About FileBound',
  aboutSub: 'Free & open source (AGPL-3.0)',
  privacy: 'Privacy',
  privacySub: 'Nothing ever uploads — read how',
  versionLine: 'FileBound 1.3.3 · Made to never upload',
  backAria: 'Back to all tools',
  loadingTool: 'Loading tool…',
  splashTagline: 'Your desk, in your pocket.',
  toolsSub: 'Eight tools. All free, all processed on this device.',
} as const;

/* ----------------------------- helpers ----------------------------- */

function timeAgo(ts: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(',')[1] ?? '');
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
    reader.readAsDataURL(blob);
  });
}

function FileBadge({ file, className }: { file: SavedFile; className?: string }) {
  const isPdf = file.type.includes('pdf') || file.name.toLowerCase().endsWith('.pdf');
  return (
    <span
      className={
        className ??
        'grid h-10 w-10 shrink-0 place-items-center rounded-xl text-[10px] font-bold tracking-wide ' +
          (isPdf ? 'bg-brick text-white' : 'bg-accent-tint text-accent')
      }
      aria-hidden="true"
    >
      {isPdf ? 'PDF' : 'FILE'}
    </span>
  );
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Bytes for a Files row, from whichever store owns the file. */
async function loadFileBytes(file: SavedFile): Promise<Uint8Array> {
  if (file.blob) return new Uint8Array(await file.blob.arrayBuffer());
  if (file.persistent) {
    const blob = await getPersistentBlob(file.id);
    if (blob) return new Uint8Array(await blob.arrayBuffer());
    throw new Error('vault copy missing');
  }
  if (file.native?.uri) {
    const res = await Filesystem.readFile({ path: file.native.uri });
    const data = res.data;
    if (typeof data === 'string') return base64ToBytes(data);
    if (data instanceof Blob) return new Uint8Array(await data.arrayBuffer());
    return new Uint8Array(data as Uint8Array);
  }
  throw new Error('no bytes available');
}

/**
 * First-page thumbnail for a Files row (BUG-08): requested through the
 * shared queue as the row scrolls into view; undefined state renders
 * the skeleton, ready renders the image, error falls back to the badge.
 */
function usePdfThumbnail(file: SavedFile): ThumbnailEntry | undefined {
  const isPdf = file.type.includes('pdf') || file.name.toLowerCase().endsWith('.pdf');
  const [entry, setEntry] = useState<ThumbnailEntry | undefined>(() => thumbnailQueue.get(file.id));
  useEffect(() => {
    if (!isPdf) return;
    const sync = () => setEntry(thumbnailQueue.get(file.id));
    sync();
    const unsubscribe = thumbnailQueue.subscribe(sync);
    thumbnailQueue.request(file.id, async () => {
      const bytes = await loadFileBytes(file);
      return renderPageThumbnail(bytes, 1, { targetWidth: 144 });
    });
    return unsubscribe;
  }, [file, isPdf]);
  return isPdf ? entry : undefined;
}

/* --------------------------- shared bits --------------------------- */

function PrivacyPill({}) {
  const t = STR;
  return (
    <p
      className="fb-rise inline-flex items-center gap-1.5 rounded-full bg-accent-tint px-3 py-1.5 text-xs font-semibold text-accent"
      style={{ animationDelay: '140ms' }}
    >
      <LockIcon className="h-3.5 w-3.5" />
      {t.privacyPill}
    </p>
  );
}

function SectionLabel({ title, right }: { title: string; right?: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <h2 className="text-[11px] font-bold tracking-[0.16em] text-ink/60 uppercase">{title}</h2>
      {right ? <span className="text-[11px] font-medium text-muted">{right}</span> : null}
    </div>
  );
}

function ToolListSection({ onOpenTool }: { onOpenTool: (slug: string) => void }) {
  const t = STR;
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query), 180);
    return () => window.clearTimeout(t);
  }, [query]);
  const filtered = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return tools;
    return tools.filter((tool) => {
      const haystack = `${tool.name} ${tool.tagline} ${tool.description}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [debouncedQuery]);

  return (
    <section className="mt-7">
      <div className="fb-rise relative" style={{ animationDelay: '180ms' }}>
        <SearchIcon className="pointer-events-none absolute top-1/2 left-4 h-[18px] w-[18px] -translate-y-1/2 text-muted" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.searchPlaceholder}
          aria-label={t.searchAria}
          className="w-full rounded-full border border-rule bg-card py-3 pr-4 pl-11 text-[15px] text-ink shadow-[0_1px_2px_rgba(27,30,34,0.05)] transition-colors outline-none placeholder:text-muted focus:border-accent focus:ring-2 focus:ring-accent/20"
        />
      </div>

      <div className="mt-6">
        <SectionLabel title={t.allTools} right={t.freeForever} />
      </div>

      <div className="mt-3 space-y-2.5">
        {filtered.map((tool, i) => (
          <button
            key={tool.slug}
            type="button"
            onClick={() => onOpenTool(tool.slug)}
            className="fb-rise group flex w-full items-center gap-3.5 rounded-2xl border border-rule bg-card p-3.5 text-left shadow-[0_1px_2px_rgba(27,30,34,0.05)] transition-all duration-200 hover:border-accent/50 hover:shadow-[0_8px_20px_rgba(34,80,90,0.10)] active:scale-[0.98]"
            style={{ animationDelay: `${220 + i * 55}ms` }}
          >
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent-tint text-accent transition-transform duration-200 group-hover:scale-105">
              <ToolIcon slug={tool.slug} className="h-[22px] w-[22px]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold text-ink">{tool.name}</span>
              <span className="block truncate text-[13px] text-muted">{tool.tagline}</span>
            </span>
            <ChevronRightIcon className="h-4 w-4 shrink-0 text-muted transition-all duration-200 group-hover:translate-x-0.5 group-hover:text-accent" />
          </button>
        ))}
        {filtered.length === 0 && (
          <p className="fb-rise rounded-2xl border border-dashed border-rule bg-card px-4 py-6 text-center text-sm text-ink/60">
            {t.noMatchPrefix} “{query}”.
          </p>
        )}
      </div>
    </section>
  );
}

function ToolSkeleton({}) {
  return (
    <div aria-live="polite" className="space-y-3">
      <p className="text-sm font-medium text-ink/60">{STR.loadingTool}</p>
      <div className="h-24 animate-pulse rounded-2xl border border-rule bg-card" />
      <div className="h-32 animate-pulse rounded-2xl border border-rule bg-card" />
      <div className="h-12 animate-pulse rounded-full border border-rule bg-card" />
    </div>
  );
}

/* ------------------------------ screens ------------------------------ */

interface HomeProps {
  files: SavedFile[];
  online: boolean;
  installed: boolean;
  installAvailable: boolean;
  onInstall: () => void;
  onOpenTool: (slug: string) => void;
  onOpenFiles: () => void;
}

function HomeScreen({
  files,
  online,
  installed,
  installAvailable,
  onInstall,
  onOpenTool,
  onOpenFiles,
}: HomeProps) {
  const t = STR;
  const [hour, setHour] = useState<number | null>(null);
  useEffect(() => {
    setHour(new Date().getHours());
  }, []);
  const greeting =
    hour === null
      ? t.welcomeBack
      : hour < 12
        ? t.greetingMorning
        : hour < 18
          ? t.greetingAfternoon
          : t.greetingEvening;

  return (
    <div>
      <header className="fb-rise flex items-center gap-2.5">
        <img src="/icon.svg" alt="" className="h-9 w-9 rounded-[10px] shadow-sm" />
        <span className="font-display text-lg font-semibold tracking-tight text-ink">
          FileBound
        </span>
        <span className="ml-auto flex items-center gap-2">
          {!installed && installAvailable && (
            <button
              type="button"
              onClick={onInstall}
              className="rounded-full bg-accent px-3 py-1.5 text-[11px] font-bold text-paper shadow-sm transition-transform duration-150 active:scale-95"
            >
              {t.installBtn}
            </button>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rule bg-card px-2.5 py-1 text-[11px] font-semibold text-ink/60">
            <span className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-success' : 'bg-brick'}`} />
            {online ? t.online : t.offline}
          </span>
        </span>
      </header>

      <p
        className="fb-rise mt-8 text-sm font-medium text-accent"
        style={{ animationDelay: '60ms' }}
      >
        {greeting}
      </p>
      <h1
        className="fb-rise mt-1 font-display text-[40px] leading-[1.05] font-semibold tracking-tight text-ink"
        style={{ animationDelay: '100ms' }}
      >
        {t.yourTools}
        <span className="text-accent">.</span>
      </h1>
      <div className="mt-4">
        <PrivacyPill />
      </div>

      <ToolListSection onOpenTool={onOpenTool} />

      {files.length > 0 && (
        <section className="mt-8">
          <div className="flex items-baseline justify-between">
            <SectionLabel title={t.recent} />
            <button
              type="button"
              onClick={onOpenFiles}
              className="text-xs font-semibold text-accent transition-opacity hover:opacity-70 active:opacity-50"
            >
              {t.seeAll}
            </button>
          </div>
          <div className="mt-3 space-y-2.5">
            {files.slice(0, 2).map((file, i) => (
              <div
                key={file.id}
                className="fb-rise flex items-center gap-3 rounded-2xl border border-rule bg-card p-3"
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <FileBadge
                  file={file}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brick text-[9px] font-bold tracking-wide text-white"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink" title={file.name}>
                    {file.name}
                  </p>
                  <p className="text-xs text-muted">
                    {formatFileSize(file.size)} · {timeAgo(file.createdAt)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <p
        className="fb-rise mt-10 text-center text-xs text-muted"
        style={{ animationDelay: '300ms' }}
      >
        {t.homeNote}
      </p>
    </div>
  );
}

function ToolsScreen({ onOpenTool }: { onOpenTool: (slug: string) => void }) {
  const t = STR;
  return (
    <div>
      <h1 className="fb-rise font-display text-[34px] leading-[1.05] font-semibold tracking-tight text-ink">
        {t.allTools}
      </h1>
      <p
        className="fb-rise mt-2 text-[15px] leading-relaxed text-ink/70"
        style={{ animationDelay: '60ms' }}
      >
        {t.toolsSub}
      </p>
      <ToolListSection onOpenTool={onOpenTool} />
    </div>
  );
}

interface FilesProps {
  files: SavedFile[];
  totalBytes: number;
  nativeSaved: boolean;
  onDownload: (file: SavedFile) => void;
  onRemove: (id: string) => void;
  onBrowseTools: () => void;
}

function FileRow({
  file,
  isFirst,
  onDownload,
  onRemove,
}: {
  file: SavedFile;
  isFirst: boolean;
  onDownload: (file: SavedFile) => void;
  onRemove: (id: string) => void;
}) {
  const t = STR;
  const thumb = usePdfThumbnail(file);
  return (
    <div
      className={`flex items-center gap-3 rounded-2xl border p-3.5 transition-colors ${
        isFirst ? 'border-accent/40 bg-accent-tint' : 'border-rule bg-card'
      }`}
    >
      {thumb?.state === 'ready' && thumb.url ? (
        <span
          className="h-12 w-10 shrink-0 overflow-hidden rounded-lg border border-rule bg-white"
          aria-hidden="true"
        >
          <img src={thumb.url} alt="" className="h-full w-full object-cover object-top" />
        </span>
      ) : thumb && thumb.state !== 'error' ? (
        <span
          className="h-12 w-10 shrink-0 animate-pulse rounded-lg bg-rule/60"
          aria-hidden="true"
        />
      ) : (
        <FileBadge file={file} />
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold text-ink" title={file.name}>
          {file.name}
        </p>
        <p className="text-[13px] text-muted">
          {formatFileSize(file.size)} · {timeAgo(file.createdAt)}
        </p>
      </div>
      <button
        type="button"
        onClick={() => onDownload(file)}
        aria-label={t.downloadAgain(file.name)}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-paper shadow-sm transition-all duration-150 hover:bg-accent-deep active:scale-90"
      >
        <DownloadIcon className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onRemove(file.id)}
        aria-label={t.removeAria(file.name)}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition-all duration-150 hover:text-brick active:scale-90"
      >
        <TrashIcon className="h-4 w-4" />
      </button>
    </div>
  );
}

function FilesScreen({
  files,
  totalBytes,
  nativeSaved,
  onDownload,
  onRemove,
  onBrowseTools,
}: FilesProps) {
  const t = STR;
  // Virtualized Files list (BUG-08): only visible rows mount, so even a
  // Documents folder with hundreds of saves scrolls smoothly. Rows are
  // measured dynamically; their thumbnails load through the shared
  // queue as they enter the viewport.
  const parentRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: files.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 82,
    overscan: 6,
  });
  return (
    <div>
      <h1 className="fb-rise font-display text-[34px] leading-[1.05] font-semibold tracking-tight text-ink">
        {t.filesTitle}
      </h1>
      <p
        className="fb-rise mt-2 text-[15px] leading-relaxed text-ink/70"
        style={{ animationDelay: '60ms' }}
      >
        {files.length === 0
          ? t.filesSubEmpty
          : t.filesSubCount(files.length, formatFileSize(totalBytes))}
      </p>

      {files.length === 0 ? (
        <div
          className="fb-rise mt-8 rounded-3xl border border-dashed border-rule bg-card px-5 py-10 text-center"
          style={{ animationDelay: '120ms' }}
        >
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-accent-tint text-accent">
            <FolderIcon className="h-6 w-6" />
          </span>
          <p className="mt-4 font-display text-xl font-semibold text-ink">{t.noFilesTitle}</p>
          <p className="mx-auto mt-1.5 max-w-[260px] text-sm leading-relaxed text-ink/60">
            {nativeSaved ? t.filesDiskBody : t.noFilesBody}
          </p>
          <button
            type="button"
            onClick={onBrowseTools}
            className="mt-5 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-paper shadow-sm transition-all duration-150 hover:bg-accent-deep active:scale-95"
          >
            {t.browseTools}
          </button>
        </div>
      ) : (
        <div className="mt-6">
          <div ref={parentRef} className="max-h-[64dvh] overflow-y-auto overscroll-contain">
            <div className="relative" style={{ height: `${virtualizer.getTotalSize()}px` }}>
              {virtualizer.getVirtualItems().map((virtualRow) => {
                const file = files[virtualRow.index];
                return (
                  <div
                    key={virtualRow.key}
                    data-index={virtualRow.index}
                    ref={virtualizer.measureElement}
                    className="absolute top-0 left-0 w-full pb-2.5"
                    style={{ transform: `translateY(${virtualRow.start}px)` }}
                  >
                    <FileRow
                      file={file}
                      isFirst={virtualRow.index === 0}
                      onDownload={onDownload}
                      onRemove={onRemove}
                    />
                  </div>
                );
              })}
            </div>
          </div>
          <p className="px-1 pt-2 text-center text-xs leading-relaxed text-muted">
            {nativeSaved ? t.filesDiskNote : t.filesMemoryNote}
          </p>
        </div>
      )}
    </div>
  );
}

function Switch({
  checked,
  onToggle,
  label,
}: {
  checked: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-300 ${checked ? 'bg-accent' : 'bg-rule'}`}
    >
      <span
        className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-card shadow transition-transform duration-300 ease-out ${
          checked ? 'translate-x-[22px]' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

function SettingsRow({
  icon,
  label,
  sub,
  right,
  danger,
}: {
  icon: ReactNode;
  label: string;
  sub?: string;
  right: ReactNode;
  danger?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent-tint text-accent">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={`block truncate text-[15px] font-medium ${danger ? 'text-brick' : 'text-ink'}`}
        >
          {label}
        </span>
        {sub ? <span className="block truncate text-[13px] text-muted">{sub}</span> : null}
      </span>
      {right}
    </div>
  );
}

interface SettingsProps {
  themeDark: boolean;
  onToggleTheme: () => void;
  reduceMotion: boolean;
  onToggleMotion: () => void;
  offlineReady: boolean;
  online: boolean;
  installed: boolean;
  installAvailable: boolean;
  onInstall: () => void;
  fileCount: number;
  onClearFiles: () => void;
}

function SettingsScreen(props: SettingsProps) {
  const {
    themeDark,
    onToggleTheme,
    reduceMotion,
    onToggleMotion,
    offlineReady,
    online,
    installed,
    installAvailable,
    onInstall,
    fileCount,
    onClearFiles,
  } = props;
  const t = STR;
  return (
    <div>
      <h1 className="fb-rise font-display text-[34px] leading-[1.05] font-semibold tracking-tight text-ink">
        {t.settingsTitle}
      </h1>
      <p
        className="fb-rise mt-2 text-[15px] leading-relaxed text-ink/70"
        style={{ animationDelay: '60ms' }}
      >
        {t.settingsSub}
      </p>

      <div
        className="fb-rise mt-6 divide-y divide-rule overflow-hidden rounded-3xl border border-rule bg-card shadow-[0_1px_2px_rgba(27,30,34,0.05)]"
        style={{ animationDelay: '120ms' }}
      >
        <SettingsRow
          icon={themeDark ? <SunIcon className="h-4 w-4" /> : <MoonIcon className="h-4 w-4" />}
          label={t.theme}
          sub={themeDark ? t.themeSubDark : t.themeSubLight}
          right={<Switch checked={themeDark} onToggle={onToggleTheme} label={t.theme} />}
        />
        <SettingsRow
          icon={<WindIcon className="h-4 w-4" />}
          label={t.reduceMotion}
          sub={t.reduceMotionSub}
          right={<Switch checked={reduceMotion} onToggle={onToggleMotion} label={t.reduceMotion} />}
        />
        <SettingsRow
          icon={<CloudIcon className="h-4 w-4" />}
          label={t.offlineMode}
          sub={offlineReady ? t.offlineSubReady : t.offlineSubLoading}
          right={
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${offlineReady ? 'bg-success/10 text-success' : 'bg-accent-tint text-accent'}`}
            >
              {offlineReady && <CheckIcon className="h-3 w-3" />}
              {offlineReady ? (online ? t.ready : t.readyOffline) : '…'}
            </span>
          }
        />
      </div>

      <div
        className="fb-rise mt-4 divide-y divide-rule overflow-hidden rounded-3xl border border-rule bg-card shadow-[0_1px_2px_rgba(27,30,34,0.05)]"
        style={{ animationDelay: '180ms' }}
      >
        {installed ? (
          <SettingsRow
            icon={<CheckIcon className="h-4 w-4" />}
            label={t.installed}
            sub={t.installedSub}
            right={<span className="text-sm font-semibold text-success">{t.onDevice}</span>}
          />
        ) : installAvailable ? (
          <button
            type="button"
            onClick={onInstall}
            className="block w-full text-left transition-colors hover:bg-accent-tint/60 active:bg-accent-tint"
          >
            <SettingsRow
              icon={<DownloadIcon className="h-4 w-4" />}
              label={t.installApp}
              sub={t.installSub}
              right={<ChevronRightIcon className="h-4 w-4 text-muted" />}
            />
          </button>
        ) : (
          <SettingsRow
            icon={<ShareIcon className="h-4 w-4" />}
            label={t.addHome}
            sub={t.addHomeSub}
            right={<ChevronRightIcon className="h-4 w-4 text-muted" />}
          />
        )}
        <SettingsRow
          icon={<FolderIcon className="h-4 w-4" />}
          label={t.sessionFiles}
          sub={fileCount === 0 ? t.sessionNone : t.sessionCount(fileCount)}
          right={
            fileCount > 0 ? (
              <button
                type="button"
                onClick={onClearFiles}
                className="rounded-full bg-brick/10 px-3 py-1.5 text-xs font-bold text-brick transition-transform duration-150 active:scale-95"
              >
                {t.clear}
              </button>
            ) : (
              <span className="text-sm text-muted">0</span>
            )
          }
        />
      </div>

      <div
        className="fb-rise mt-4 divide-y divide-rule overflow-hidden rounded-3xl border border-rule bg-card shadow-[0_1px_2px_rgba(27,30,34,0.05)]"
        style={{ animationDelay: '240ms' }}
      >
        <a
          href="/about/index.html"
          className="block transition-colors hover:bg-accent-tint/60 active:bg-accent-tint"
        >
          <SettingsRow
            icon={<InfoIcon className="h-4 w-4" />}
            label={t.about}
            sub={t.aboutSub}
            right={<ChevronRightIcon className="h-4 w-4 text-muted" />}
          />
        </a>
        <a
          href="/privacy/index.html"
          className="block transition-colors hover:bg-accent-tint/60 active:bg-accent-tint"
        >
          <SettingsRow
            icon={<LockIcon className="h-4 w-4" />}
            label={t.privacy}
            sub={t.privacySub}
            right={<ChevronRightIcon className="h-4 w-4 text-muted" />}
          />
        </a>
      </div>

      <p
        className="fb-rise mt-6 text-center text-xs text-muted"
        style={{ animationDelay: '300ms' }}
      >
        {t.versionLine}
      </p>
    </div>
  );
}

function ToolScreen({ tool, onBack }: { tool: ToolDef; onBack: () => void }) {
  const t = STR;
  const ToolComp = TOOL_COMPONENTS[tool.slug];
  const description =
    isNativeApp() && tool.nativeDescription ? tool.nativeDescription : tool.description;
  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        aria-label={t.backAria}
        className="fb-rise grid h-9 w-9 place-items-center rounded-full border border-rule bg-card text-ink/70 shadow-sm transition-all duration-150 hover:border-accent/50 hover:text-accent active:scale-90"
      >
        <BackIcon className="h-4 w-4" />
      </button>
      <p
        className="fb-rise mt-5 text-[11px] font-semibold tracking-[0.18em] text-accent uppercase"
        style={{ animationDelay: '50ms' }}
      >
        {tool.numeral} · {tool.tagline}
      </p>
      <h1
        className="fb-rise mt-2 font-display text-[34px] leading-[1.05] font-semibold tracking-tight text-ink"
        style={{ animationDelay: '100ms' }}
      >
        {tool.name}
      </h1>
      <p
        className="fb-rise mt-2.5 max-w-[320px] text-[15px] leading-relaxed text-ink/70"
        style={{ animationDelay: '150ms' }}
      >
        {description}
      </p>
      <div className="mt-4">
        <PrivacyPill />
      </div>
      <div className="fb-rise mt-6" style={{ animationDelay: '200ms' }}>
        {ToolComp ? (
          <ToolErrorBoundary key={tool.slug}>
            <Suspense fallback={<ToolSkeleton />}>
              <ToolComp />
            </Suspense>
          </ToolErrorBoundary>
        ) : (
          <ToolSkeleton />
        )}
      </div>
    </div>
  );
}

/* ------------------------------ tab bar ------------------------------ */

function TabBar({
  active,
  fileCount,
  onTab,
}: {
  active: TabId;
  fileCount: number;
  onTab: (tab: TabId) => void;
}) {
  const t = STR;
  const items: { id: TabId; label: string; icon: ComponentType<IconProps>; badge?: number }[] = [
    { id: 'home', label: t.homeTab, icon: HomeIcon },
    { id: 'tools', label: t.toolsTab, icon: GridIcon },
    { id: 'files', label: t.filesTab, icon: FolderIcon, badge: fileCount },
    { id: 'settings', label: t.settingsTab, icon: SlidersIcon },
  ];
  return (
    <nav
      aria-label="App"
      className="relative z-10 grid shrink-0 grid-cols-4 border-t border-rule bg-card/95 px-2 pt-2 backdrop-blur"
      style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = active === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onTab(item.id)}
            aria-current={isActive ? 'page' : undefined}
            className="group flex min-w-0 flex-col items-center gap-1 rounded-xl px-1 py-1"
          >
            <span
              className={`relative grid h-8 w-12 place-items-center rounded-full transition-all duration-300 ${
                isActive ? 'bg-accent-tint text-accent' : 'text-muted group-hover:text-ink/70'
              }`}
            >
              <Icon className="h-5 w-5" />
              {item.badge ? (
                <span
                  key={item.badge}
                  className="fb-pop absolute -top-1 right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-brick px-1 text-[9px] font-bold text-white"
                >
                  {item.badge > 9 ? '9+' : item.badge}
                </span>
              ) : null}
            </span>
            <span
              className={`text-[10px] leading-none font-semibold transition-colors duration-200 ${isActive ? 'text-accent' : 'text-muted'}`}
            >
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

/* -------------------------------- app -------------------------------- */

export default function App() {
  const [tab, setTab] = useState<TabId>('home');
  const [activeToolSlug, setActiveToolSlug] = useState<string | null>(null);
  const [toolReturnTab, setToolReturnTab] = useState<TabId>('home');
  const [persistentFiles, setPersistentFiles] = useState<PersistentFileMeta[]>([]);
  const [diskFiles, setDiskFiles] = useState<SavedFile[]>([]);

  /** Re-read the persistent vault (IndexedDB metadata; bytes on demand). */
  const refreshPersistentFiles = useCallback(async () => {
    setPersistentFiles(await listPersistentFiles());
  }, []);

  /** Re-read the real FileBound folder (Documents + app-specific fallback). */
  const refreshDiskFiles = useCallback(async () => {
    if (!isNativeApp()) return;
    try {
      const list = await listNativeFolder();
      setDiskFiles(
        list.map((f) => ({
          id: `disk-${f.directory}-${f.name}`,
          name: f.name,
          type: f.name.toLowerCase().endsWith('.pdf')
            ? 'application/pdf'
            : 'application/octet-stream',
          size: f.size,
          createdAt: f.createdAt,
          blob: null,
          native: { directory: f.directory, uri: f.uri },
        })),
      );
    } catch {
      /* keep the previous list */
    }
  }, []);

  useEffect(() => {
    void refreshDiskFiles();
    void refreshPersistentFiles();
  }, [refreshDiskFiles, refreshPersistentFiles]);

  useEffect(() => {
    if (tab === 'files') {
      void refreshDiskFiles();
      void refreshPersistentFiles();
    }
  }, [tab, refreshDiskFiles, refreshPersistentFiles]);

  /**
   * Vault files first (persistent across restarts — BUG-04); public
   * disk files not already vaulted merge in beside them. A vault
   * record wins over a same name+size disk entry to avoid duplicates.
   */
  const mergedFiles = useMemo<SavedFile[]>(() => {
    const vaulted = new Set(persistentFiles.map((pf) => `${pf.name}::${pf.size}`));
    const persistentRows: SavedFile[] = persistentFiles.map((pf) => ({
      id: pf.id,
      name: pf.name,
      type: pf.type,
      size: pf.size,
      createdAt: pf.createdAt,
      blob: null,
      persistent: { tool: pf.tool },
    }));
    const diskOnly = diskFiles.filter((f) => !vaulted.has(`${f.name}::${f.size}`));
    return [...persistentRows, ...diskOnly].sort((a, b) => b.createdAt - a.createdAt);
  }, [diskFiles, persistentFiles]);
  const [toast, setToast] = useState<{
    id: number;
    name: string;
    error?: string;
    detail?: string;
  } | null>(null);
  const [splashPhase, setSplashPhase] = useState<'show' | 'hide' | 'gone'>(() =>
    Capacitor.isNativePlatform() ? 'gone' : 'show',
  );
  const [reduceMotion, setReduceMotion] = useState(false);
  const [themeDark, setThemeDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  );
  const [online, setOnline] = useState(true);
  const [offlineReady, setOfflineReady] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  /* Scroll preservation: remember each screen's offset on the way out
     and restore it on the way back (tools return to the exact list
     position the user left). */
  const scrollPosRef = useRef(new Map<string, number>());
  const pendingScrollRef = useRef<string | null>(null);
  const rememberScroll = (key: string) => {
    scrollPosRef.current.set(key, scrollRef.current?.scrollTop ?? 0);
  };

  const activeTool = activeToolSlug ? tools.find((t) => t.slug === activeToolSlug) : undefined;
  const screenKey = activeTool ? `tool-${activeTool.slug}` : tab;
  const resolvedTab: TabId = activeTool ? 'tools' : tab;

  /* capture downloads made inside tools (in-memory copies for Files tab) */
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a[download]') as HTMLAnchorElement | null;
      if (!anchor || anchor.dataset.fbSaved === '1') return;
      const href = anchor.href;
      if (!href.startsWith('blob:')) return;
      const name = anchor.download || 'file';
      void fetch(href)
        .then((r) => r.blob())
        .then((blob) => {
          if (blob.size === 0) return;
          void addPersistentFile({
            name,
            type: blob.type || 'application/pdf',
            blob,
            tool: 'download',
          }).then(() => refreshPersistentFiles());
          setToast({ id: Date.now(), name });
        })
        .catch(() => {
          /* blob already revoked — nothing to save */
        });
    };
    document.addEventListener('click', handler, true);
    return () => document.removeEventListener('click', handler, true);
  }, [refreshPersistentFiles]);

  /* toast auto-dismiss */
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  /* Splash: on native the OS splash screen is the ONLY splash (no
     second branded hold). On web a short intro shows the logo+wordmark
     while fonts settle, then fades quickly. */
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      // The native splash is held by launchAutoHide:false (BUG-01) —
      // dismiss it now that React has painted, so there is no gap
      // between the splash lockup and the app UI.
      void SplashScreen.hide().catch(() => undefined);
      return;
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hold = reduced ? 120 : 450;
    const t1 = window.setTimeout(() => setSplashPhase('hide'), hold);
    const t2 = window.setTimeout(() => setSplashPhase('gone'), hold + 250);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  /* Native APK: the bundled copy is authoritative — drop any service
     worker / caches so a stale web cache can never shadow APK updates. */
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((rs) => rs.forEach((r) => void r.unregister()))
        .catch(() => undefined);
    }
    if ('caches' in window) {
      caches
        .keys()
        .then((ks) => ks.forEach((k) => void caches.delete(k)))
        .catch(() => undefined);
    }
  }, []);

  /* theme preference */
  useEffect(() => {
    setThemeDark(document.documentElement.classList.contains('dark'));
  }, []);

  /* system status + navigation bars follow the theme */
  useEffect(() => {
    applySystemBars(themeDark);
  }, [themeDark]);

  /* Android back button: skip splash → leave tool → home tab → exit.
     Without this listener the system back key quits the app from
     inside any tool, losing the user's place. */
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => void } | undefined;
    void NativeApp.addListener('backButton', () => {
      // A full-screen processing view gets first claim on Back: it asks
      // "cancel?" instead of abandoning the run.
      if (runBackGuard()) return;
      if (splashPhase !== 'gone') {
        setSplashPhase('gone');
        return;
      }
      if (activeToolSlug) {
        rememberScroll(`tool-${activeToolSlug}`);
        pendingScrollRef.current = toolReturnTab;
        setActiveToolSlug(null);
        setTab(toolReturnTab);
        return;
      }
      if (tab !== 'home') {
        setTab('home');
        return;
      }
      void NativeApp.exitApp();
    }).then((h) => {
      handle = h;
    });
    return () => {
      handle?.remove();
    };
  }, [activeToolSlug, tab, toolReturnTab, splashPhase]);

  /* reduce-motion preference (stored + OS media query) */
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('fb:reduce-motion');
      if (saved === '1') setReduceMotion(true);
      else if (saved !== '0' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setReduceMotion(true);
      }
    } catch {
      /* storage unavailable */
    }
  }, []);

  const toggleMotion = () => {
    setReduceMotion((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('fb:reduce-motion', next ? '1' : '0');
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  };

  const toggleTheme = () => {
    setThemeDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        window.localStorage.setItem('fb:theme', next ? 'dark' : 'light');
      } catch {
        /* storage unavailable */
      }
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', next ? '#14161A' : '#22505A');
      return next;
    });
  };

  /* online status */
  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  /* service-worker readiness */
  useEffect(() => {
    const check = () => setOfflineReady(Boolean(navigator.serviceWorker?.controller));
    check();
    navigator.serviceWorker?.addEventListener?.('controllerchange', check);
    return () => navigator.serviceWorker?.removeEventListener?.('controllerchange', check);
  }, []);

  /* install prompt (web/PWA only — inside the APK we are already installed) */
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      setInstalled(true);
      return;
    }
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) setInstalled(true);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt as EventListener);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt as EventListener);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    try {
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') setInstalled(true);
    } catch {
      /* dismissed */
    }
    setInstallPrompt(null);
  };

  /* Restore the remembered scroll offset for the incoming screen
     (0 for screens never visited). Instant jump — animating through
     the list on return would be disorienting. */
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target =
      pendingScrollRef.current === screenKey ? (scrollPosRef.current.get(screenKey) ?? 0) : 0;
    pendingScrollRef.current = null;
    const raf = requestAnimationFrame(() => {
      el.scrollTop = target;
    });
    return () => cancelAnimationFrame(raf);
  }, [screenKey]);

  const openTool = (slug: string, from: TabId) => {
    rememberScroll(from);
    pendingScrollRef.current = `tool-${slug}`;
    setToolReturnTab(from);
    setActiveToolSlug(slug);
  };

  const goTab = (next: TabId) => {
    rememberScroll(tab);
    pendingScrollRef.current = next;
    setActiveToolSlug(null);
    setTab(next);
  };

  const backFromTool = () => {
    if (activeToolSlug) rememberScroll(`tool-${activeToolSlug}`);
    pendingScrollRef.current = toolReturnTab;
    setActiveToolSlug(null);
    setTab(toolReturnTab);
  };

  const downloadSaved = async (file: SavedFile) => {
    if (file.persistent) {
      // Vault file: fetch the stored bytes, then save/share like any
      // other download. The vault record itself is untouched.
      const blob = await getPersistentBlob(file.id);
      if (!blob) {
        setToast({
          id: Date.now(),
          name: file.name,
          error: 'This file is no longer stored on this device.',
        });
        return;
      }
      if (Capacitor.isNativePlatform()) {
        try {
          const data = await blobToBase64(blob);
          const saved = await saveBytesNative(data, file.name);
          void refreshDiskFiles();
          setToast({
            id: Date.now(),
            name: saved.name,
            detail:
              saved.directory === 'External'
                ? `Couldn't write to Documents — saved in app storage (${saved.folderPath})`
                : undefined,
          });
        } catch (err) {
          setToast({
            id: Date.now(),
            name: file.name,
            error: err instanceof Error ? err.message : 'Could not save the file on this device.',
          });
        }
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      a.dataset.fbSaved = '1';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      return;
    }
    if (Capacitor.isNativePlatform()) {
      // Blob-anchor downloads are unreliable inside Android WebViews.
      // Save on-device instead — never overwriting an existing file —
      // then offer the share sheet. A failure is shown, not hidden.
      try {
        if (file.native) {
          // Already saved on disk — open the share sheet for the real
          // file instead of writing another copy.
          await shareNativeFile({
            name: file.name,
            size: file.size,
            createdAt: file.createdAt,
            directory: file.native.directory,
            uri: file.native.uri,
          });
          return;
        }
        if (!file.blob) return;
        const data = await blobToBase64(file.blob);
        const saved = await saveBytesNative(data, file.name);
        void refreshDiskFiles();
        setToast({
          id: Date.now(),
          name: saved.name,
          // App-specific storage is hidden from file managers — when the
          // Documents write fell back, tell the user where to find it.
          detail:
            saved.directory === 'External'
              ? `Couldn't write to Documents — saved in app storage (${saved.folderPath})`
              : undefined,
        });
        return;
      } catch (err) {
        setToast({
          id: Date.now(),
          name: file.name,
          error: err instanceof Error ? err.message : 'Could not save the file on this device.',
        });
        return;
      }
    }
    if (!file.blob) return;
    const url = URL.createObjectURL(file.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.dataset.fbSaved = '1';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const totalBytes = useMemo(() => mergedFiles.reduce((sum, f) => sum + f.size, 0), [mergedFiles]);

  const removeFile = (id: string) => {
    const target = mergedFiles.find((f) => f.id === id);
    if (target?.persistent) {
      void removePersistentFile(id).then(() => refreshPersistentFiles());
      return;
    }
    if (target?.native) {
      void deleteNativeFile(target.name, target.native.directory)
        .catch(() => undefined)
        .then(() => refreshDiskFiles());
    }
  };

  return (
    <div
      className={`fb-app relative mx-auto flex h-full w-full max-w-[430px] flex-col bg-paper sm:border-x sm:border-rule sm:shadow-[0_0_80px_rgba(27,30,34,0.10)] ${
        reduceMotion ? 'fb-reduced' : ''
      }`}
    >
      {splashPhase !== 'gone' && (
        <div
          aria-hidden="true"
          onClick={() => setSplashPhase('gone')}
          className={`absolute inset-0 z-30 grid cursor-pointer place-items-center bg-paper transition-opacity duration-250 ${
            splashPhase === 'hide' ? 'pointer-events-none opacity-0' : 'opacity-100'
          }`}
        >
          <div className="flex flex-col items-center px-6 text-center">
            <img
              src="/icon.svg"
              alt=""
              className="fb-splash-logo h-20 w-20 rounded-[22px] shadow-lg"
            />
            <p
              className="fb-rise mt-5 font-display text-3xl font-semibold tracking-tight text-ink"
              style={{ animationDelay: '120ms' }}
            >
              FileBound
            </p>
            <p className="fb-rise mt-1.5 text-sm text-muted" style={{ animationDelay: '220ms' }}>
              {STR.splashTagline}
            </p>
            <span className="mt-6 flex gap-1.5" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="fb-dot h-2 w-2 rounded-full bg-accent"
                  style={{ animationDelay: `${i * 160}ms` }}
                />
              ))}
            </span>
          </div>
        </div>
      )}

      {/* Opaque safe-area scrim (BUG-03): scrolled content must never
          slide under the system status bar in edge-to-edge layouts.
          Height collapses to 0 where the WebView reports no top
          inset, so this is inert on desktop browsers. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-20 bg-paper"
        style={{ height: 'env(safe-area-inset-top, 0px)' }}
      />

      <div ref={scrollRef} className="fb-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div
          key={screenKey}
          className="fb-screen-in px-5 pb-10"
          style={{
            paddingTop: 'max(1.5rem, env(safe-area-inset-top))',
            paddingLeft: 'max(1.25rem, env(safe-area-inset-left))',
            paddingRight: 'max(1.25rem, env(safe-area-inset-right))',
            paddingBottom: 'max(2.5rem, env(safe-area-inset-bottom))',
          }}
        >
          {activeTool ? (
            <ToolScreen tool={activeTool} onBack={backFromTool} />
          ) : tab === 'home' ? (
            <HomeScreen
              files={mergedFiles}
              online={online}
              installed={installed}
              installAvailable={installPrompt !== null}
              onInstall={handleInstall}
              onOpenTool={(slug) => openTool(slug, 'home')}
              onOpenFiles={() => goTab('files')}
            />
          ) : tab === 'tools' ? (
            <ToolsScreen onOpenTool={(slug) => openTool(slug, 'tools')} />
          ) : tab === 'files' ? (
            <FilesScreen
              files={mergedFiles}
              totalBytes={totalBytes}
              nativeSaved={isNativeApp()}
              onDownload={downloadSaved}
              onRemove={removeFile}
              onBrowseTools={() => goTab('tools')}
            />
          ) : (
            <SettingsScreen
              themeDark={themeDark}
              onToggleTheme={toggleTheme}
              reduceMotion={reduceMotion}
              onToggleMotion={toggleMotion}
              offlineReady={offlineReady}
              online={online}
              installed={installed}
              installAvailable={installPrompt !== null}
              onInstall={handleInstall}
              fileCount={mergedFiles.length}
              onClearFiles={() => {
                void clearPersistentFiles().then(() => void refreshPersistentFiles());
              }}
            />
          )}
        </div>
      </div>

      {/* Bottom tab bar unmounts inside tools (BUG-12) so list-heavy
          flows get the full height; Android Back and the tool's own
          back button still leave the tool. */}
      {!activeTool && <TabBar active={resolvedTab} fileCount={mergedFiles.length} onTab={goTab} />}

      {toast && (
        <div className="pointer-events-none absolute inset-x-0 bottom-24 z-20 flex justify-center px-5">
          <button
            key={toast.id}
            type="button"
            onClick={() => setToast(null)}
            className="fb-toast pointer-events-auto flex max-w-full items-center gap-2.5 rounded-full bg-ink px-4 py-2.5 text-paper shadow-xl"
          >
            <span
              className={`fb-pop grid h-5 w-5 shrink-0 place-items-center rounded-full text-white ${
                toast.error ? 'bg-brick' : 'bg-success'
              }`}
            >
              {toast.error ? (
                <span className="text-[11px] leading-none font-bold">!</span>
              ) : (
                <CheckIcon className="h-3 w-3" />
              )}
            </span>
            <span className="flex min-w-0 flex-col text-[13px] font-medium">
              <span className="truncate">
                {toast.error ? (
                  toast.error
                ) : (
                  <>
                    Saved on this device · <span className="text-paper/70">{toast.name}</span>
                  </>
                )}
              </span>
              {toast.detail ? (
                <span className="text-[11px] leading-snug text-paper/70">{toast.detail}</span>
              ) : null}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
