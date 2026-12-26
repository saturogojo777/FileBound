import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { tools } from '../../data/tools';
import type { ToolDef } from '../../data/tools';
import { formatFileSize } from '../../lib/download';
import { SavedFilesStore } from '../../lib/files-store';
import type { SavedFile } from '../../lib/files-store';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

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

const GlobeIcon = ({ className }: IconProps) => (
  <Svg className={className}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.5 12h17" />
    <path d="M12 3.5c2.5 2.3 3.8 5.2 3.8 8.5s-1.3 6.2-3.8 8.5c-2.5-2.3-3.8-5.2-3.8-8.5s1.3-6.2 3.8-8.5z" />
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

function greetingForHour(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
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

/* --------------------------- shared bits --------------------------- */

function PrivacyPill() {
  return (
    <p
      className="fb-rise inline-flex items-center gap-1.5 rounded-full bg-accent-tint px-3 py-1.5 text-xs font-semibold text-accent"
      style={{ animationDelay: '140ms' }}
    >
      <LockIcon className="h-3.5 w-3.5" />
      Private · Files stay on your device
    </p>
  );
}

function SectionLabel({ title, right }: { title: string; right?: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <h2 className="text-[11px] font-bold tracking-[0.16em] text-ink/60 uppercase">{title}</h2>
      {right ? <span className="text-[11px] font-medium text-ink/40">{right}</span> : null}
    </div>
  );
}

function ToolListSection({ onOpenTool }: { onOpenTool: (slug: string) => void }) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tools;
    return tools.filter((t) => `${t.name} ${t.tagline} ${t.description}`.toLowerCase().includes(q));
  }, [query]);

  return (
    <section className="mt-7">
      <div className="fb-rise relative" style={{ animationDelay: '180ms' }}>
        <SearchIcon className="pointer-events-none absolute top-1/2 left-4 h-[18px] w-[18px] -translate-y-1/2 text-ink/35" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search tools…"
          aria-label="Search tools"
          className="w-full rounded-full border border-rule bg-card py-3 pr-4 pl-11 text-[15px] text-ink shadow-[0_1px_2px_rgba(27,30,34,0.05)] transition-colors outline-none placeholder:text-ink/35 focus:border-accent focus:ring-2 focus:ring-accent/20"
        />
      </div>

      <div className="mt-6">
        <SectionLabel title="All tools" right="8 tools · free forever" />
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
              <span className="block truncate text-[13px] text-ink/55">{tool.tagline}</span>
            </span>
            <ChevronRightIcon className="h-4 w-4 shrink-0 text-ink/30 transition-all duration-200 group-hover:translate-x-0.5 group-hover:text-accent" />
          </button>
        ))}
        {filtered.length === 0 && (
          <p className="fb-rise rounded-2xl border border-dashed border-rule bg-card px-4 py-6 text-center text-sm text-ink/60">
            No tools match “{query}”.
          </p>
        )}
      </div>
    </section>
  );
}

function ToolSkeleton() {
  return (
    <div aria-live="polite" className="space-y-3">
      <p className="text-sm font-medium text-ink/60">Loading tool…</p>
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
  const [greeting, setGreeting] = useState('Welcome back');
  useEffect(() => {
    setGreeting(greetingForHour(new Date().getHours()));
  }, []);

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
              Install app
            </button>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rule bg-card px-2.5 py-1 text-[11px] font-semibold text-ink/60">
            <span className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-success' : 'bg-brick'}`} />
            {online ? 'Online' : 'Offline'}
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
        Your PDF tools<span className="text-accent">.</span>
      </h1>
      <div className="mt-4">
        <PrivacyPill />
      </div>

      <ToolListSection onOpenTool={onOpenTool} />

      {files.length > 0 && (
        <section className="mt-8">
          <div className="flex items-baseline justify-between">
            <SectionLabel title="Recent on this device" />
            <button
              type="button"
              onClick={onOpenFiles}
              className="text-xs font-semibold text-accent transition-opacity hover:opacity-70 active:opacity-50"
            >
              See all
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
                  <p className="truncate text-sm font-semibold text-ink">{file.name}</p>
                  <p className="text-xs text-ink/55">
                    {formatFileSize(file.size)} · {timeAgo(file.createdAt)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <p
        className="fb-rise mt-10 text-center text-xs text-ink/40"
        style={{ animationDelay: '300ms' }}
      >
        Free forever · Open source · No uploads, no ads
      </p>
    </div>
  );
}

function ToolsScreen({ onOpenTool }: { onOpenTool: (slug: string) => void }) {
  return (
    <div>
      <h1 className="fb-rise font-display text-[34px] leading-[1.05] font-semibold tracking-tight text-ink">
        All tools
      </h1>
      <p
        className="fb-rise mt-2 text-[15px] leading-relaxed text-ink/70"
        style={{ animationDelay: '60ms' }}
      >
        Eight tools. All free, all processed on this device.
      </p>
      <ToolListSection onOpenTool={onOpenTool} />
    </div>
  );
}

interface FilesProps {
  files: SavedFile[];
  totalBytes: number;
  onDownload: (file: SavedFile) => void;
  onRemove: (id: string) => void;
  onBrowseTools: () => void;
}

function FilesScreen({ files, totalBytes, onDownload, onRemove, onBrowseTools }: FilesProps) {
  return (
    <div>
      <h1 className="fb-rise font-display text-[34px] leading-[1.05] font-semibold tracking-tight text-ink">
        Files
      </h1>
      <p
        className="fb-rise mt-2 text-[15px] leading-relaxed text-ink/70"
        style={{ animationDelay: '60ms' }}
      >
        {files.length === 0
          ? 'Nothing here yet — files you create appear here.'
          : `${files.length} ${files.length === 1 ? 'file' : 'files'} on this device · ${formatFileSize(totalBytes)}`}
      </p>

      {files.length === 0 ? (
        <div
          className="fb-rise mt-8 rounded-3xl border border-dashed border-rule bg-card px-5 py-10 text-center"
          style={{ animationDelay: '120ms' }}
        >
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-accent-tint text-accent">
            <FolderIcon className="h-6 w-6" />
          </span>
          <p className="mt-4 font-display text-xl font-semibold text-ink">No files yet</p>
          <p className="mx-auto mt-1.5 max-w-[260px] text-sm leading-relaxed text-ink/60">
            Create a PDF with any tool and it will show up here — kept only in this app’s memory,
            never uploaded.
          </p>
          <button
            type="button"
            onClick={onBrowseTools}
            className="mt-5 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-paper shadow-sm transition-all duration-150 hover:bg-accent-deep active:scale-95"
          >
            Browse tools
          </button>
        </div>
      ) : (
        <div className="mt-6 space-y-2.5">
          {files.map((file, i) => (
            <div
              key={file.id}
              className={`fb-rise flex items-center gap-3 rounded-2xl border p-3.5 transition-colors ${
                i === 0 ? 'border-accent/40 bg-accent-tint' : 'border-rule bg-card'
              }`}
              style={{ animationDelay: `${i * 50}ms` }}
            >
              <FileBadge file={file} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold text-ink">{file.name}</p>
                <p className="text-[13px] text-ink/55">
                  {formatFileSize(file.size)} · {timeAgo(file.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onDownload(file)}
                aria-label={`Download ${file.name} again`}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-paper shadow-sm transition-all duration-150 hover:bg-accent-deep active:scale-90"
              >
                <DownloadIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onRemove(file.id)}
                aria-label={`Remove ${file.name} from this list`}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink/40 transition-all duration-150 hover:text-brick active:scale-90"
              >
                <TrashIcon className="h-4 w-4" />
              </button>
            </div>
          ))}
          <p
            className="fb-rise px-1 pt-2 text-center text-xs leading-relaxed text-ink/45"
            style={{ animationDelay: '200ms' }}
          >
            Stored only in memory on this device. Refreshing clears this list — your files were
            never uploaded.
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
        {sub ? <span className="block truncate text-[13px] text-ink/55">{sub}</span> : null}
      </span>
      {right}
    </div>
  );
}

interface SettingsProps {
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
  return (
    <div>
      <h1 className="fb-rise font-display text-[34px] leading-[1.05] font-semibold tracking-tight text-ink">
        Settings
      </h1>
      <p
        className="fb-rise mt-2 text-[15px] leading-relaxed text-ink/70"
        style={{ animationDelay: '60ms' }}
      >
        Everything stays on this device.
      </p>

      <div
        className="fb-rise mt-6 divide-y divide-rule overflow-hidden rounded-3xl border border-rule bg-card shadow-[0_1px_2px_rgba(27,30,34,0.05)]"
        style={{ animationDelay: '120ms' }}
      >
        <SettingsRow
          icon={<WindIcon className="h-4 w-4" />}
          label="Reduce motion"
          sub="Calmer transitions"
          right={<Switch checked={reduceMotion} onToggle={onToggleMotion} label="Reduce motion" />}
        />
        <SettingsRow
          icon={<CloudIcon className="h-4 w-4" />}
          label="Offline mode"
          sub={offlineReady ? 'Tools work without a connection' : 'Finishes after first load'}
          right={
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${offlineReady ? 'bg-success/10 text-success' : 'bg-accent-tint text-accent'}`}
            >
              {offlineReady && <CheckIcon className="h-3 w-3" />}
              {offlineReady ? (online ? 'Ready' : 'Ready · offline') : '…'}
            </span>
          }
        />
        <SettingsRow
          icon={<GlobeIcon className="h-4 w-4" />}
          label="App language"
          sub="OCR recognises English text"
          right={
            <span className="inline-flex items-center gap-0.5 text-sm font-semibold text-accent">
              English
              <ChevronRightIcon className="h-3.5 w-3.5 text-ink/30" />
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
            label="Installed"
            sub="FileBound lives on your home screen"
            right={<span className="text-sm font-semibold text-success">On device</span>}
          />
        ) : installAvailable ? (
          <button
            type="button"
            onClick={onInstall}
            className="block w-full text-left transition-colors hover:bg-accent-tint/60 active:bg-accent-tint"
          >
            <SettingsRow
              icon={<DownloadIcon className="h-4 w-4" />}
              label="Install FileBound"
              sub="Add the app to your home screen"
              right={<ChevronRightIcon className="h-4 w-4 text-ink/30" />}
            />
          </button>
        ) : (
          <SettingsRow
            icon={<ShareIcon className="h-4 w-4" />}
            label="Add to home screen"
            sub="Use your browser menu → Install app"
            right={<ChevronRightIcon className="h-4 w-4 text-ink/30" />}
          />
        )}
        <SettingsRow
          icon={<FolderIcon className="h-4 w-4" />}
          label="Files on this device"
          sub={fileCount === 0 ? 'Nothing saved this session' : `${fileCount} saved this session`}
          right={
            fileCount > 0 ? (
              <button
                type="button"
                onClick={onClearFiles}
                className="rounded-full bg-brick/10 px-3 py-1.5 text-xs font-bold text-brick transition-transform duration-150 active:scale-95"
              >
                Clear
              </button>
            ) : (
              <span className="text-sm text-ink/30">0</span>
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
            label="About FileBound"
            sub="Free & open source (AGPL-3.0)"
            right={<ChevronRightIcon className="h-4 w-4 text-ink/30" />}
          />
        </a>
        <a
          href="/privacy/index.html"
          className="block transition-colors hover:bg-accent-tint/60 active:bg-accent-tint"
        >
          <SettingsRow
            icon={<LockIcon className="h-4 w-4" />}
            label="Privacy"
            sub="Nothing ever uploads — read how"
            right={<ChevronRightIcon className="h-4 w-4 text-ink/30" />}
          />
        </a>
      </div>

      <p
        className="fb-rise mt-6 text-center text-xs text-ink/40"
        style={{ animationDelay: '300ms' }}
      >
        FileBound 1.0 · Made to never upload
      </p>
    </div>
  );
}

function ToolScreen({ tool, onBack }: { tool: ToolDef; onBack: () => void }) {
  const ToolComp = TOOL_COMPONENTS[tool.slug];
  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        aria-label="Back to all tools"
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
        {tool.description}
      </p>
      <div className="mt-4">
        <PrivacyPill />
      </div>
      <div className="fb-rise mt-6" style={{ animationDelay: '200ms' }}>
        {ToolComp ? (
          <Suspense fallback={<ToolSkeleton />}>
            <ToolComp />
          </Suspense>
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
  const items: { id: TabId; label: string; icon: ComponentType<IconProps>; badge?: number }[] = [
    { id: 'home', label: 'Home', icon: HomeIcon },
    { id: 'tools', label: 'All Tools', icon: GridIcon },
    { id: 'files', label: 'Files', icon: FolderIcon, badge: fileCount },
    { id: 'settings', label: 'Settings', icon: SlidersIcon },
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
                isActive ? 'bg-accent-tint text-accent' : 'text-ink/40 group-hover:text-ink/70'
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
              className={`text-[10px] leading-none font-semibold transition-colors duration-200 ${isActive ? 'text-accent' : 'text-ink/45'}`}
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
  const storeRef = useRef<SavedFilesStore | null>(null);
  if (!storeRef.current) storeRef.current = new SavedFilesStore();
  const store = storeRef.current;

  const [tab, setTab] = useState<TabId>('home');
  const [activeToolSlug, setActiveToolSlug] = useState<string | null>(null);
  const [toolReturnTab, setToolReturnTab] = useState<TabId>('home');
  const [files, setFiles] = useState<SavedFile[]>(() => store.list());
  const [toast, setToast] = useState<{ id: number; name: string } | null>(null);
  const [splashPhase, setSplashPhase] = useState<'show' | 'hide' | 'gone'>('show');
  const [reduceMotion, setReduceMotion] = useState(false);
  const [online, setOnline] = useState(true);
  const [offlineReady, setOfflineReady] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const activeTool = activeToolSlug ? tools.find((t) => t.slug === activeToolSlug) : undefined;
  const screenKey = activeTool ? `tool-${activeTool.slug}` : tab;
  const resolvedTab: TabId = activeTool ? 'tools' : tab;

  /* files store sync */
  useEffect(() => {
    const unsubscribe = store.subscribe(() => setFiles(store.list()));
    return unsubscribe;
  }, [store]);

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
          store.add({ name, type: blob.type || 'application/pdf', blob });
          setToast({ id: Date.now(), name });
        })
        .catch(() => {
          /* blob already revoked — nothing to save */
        });
    };
    document.addEventListener('click', handler, true);
    return () => document.removeEventListener('click', handler, true);
  }, [store]);

  /* toast auto-dismiss */
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  /* splash intro: logo + wordmark, then fade into Home */
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hold = reduced ? 200 : 1050;
    const t1 = window.setTimeout(() => setSplashPhase('hide'), hold);
    const t2 = window.setTimeout(() => setSplashPhase('gone'), hold + 500);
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

  /* scroll back to top on screen change */
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [screenKey, reduceMotion]);

  const openTool = (slug: string, from: TabId) => {
    setToolReturnTab(from);
    setActiveToolSlug(slug);
  };

  const goTab = (next: TabId) => {
    setActiveToolSlug(null);
    setTab(next);
  };

  const backFromTool = () => {
    setActiveToolSlug(null);
    setTab(toolReturnTab);
  };

  const downloadSaved = async (file: SavedFile) => {
    if (Capacitor.isNativePlatform()) {
      // Blob-anchor downloads are unreliable inside Android WebViews.
      // Save into app Documents instead, then offer the share sheet.
      try {
        const data = await blobToBase64(file.blob);
        const saved = await Filesystem.writeFile({
          path: `FileBound/${file.name}`,
          data,
          directory: Directory.Documents,
          recursive: true,
        });
        try {
          await Share.share({ title: file.name, url: saved.uri });
        } catch {
          /* share dismissed */
        }
        return;
      } catch {
        /* fall through to the browser download below */
      }
    }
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

  const totalBytes = useMemo(() => files.reduce((sum, f) => sum + f.size, 0), [files]);

  return (
    <div
      className={`fb-app relative mx-auto flex h-full w-full max-w-[430px] flex-col bg-paper sm:border-x sm:border-rule sm:shadow-[0_0_80px_rgba(27,30,34,0.10)] ${
        reduceMotion ? 'fb-reduced' : ''
      }`}
    >
      {splashPhase !== 'gone' && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 z-30 grid place-items-center bg-paper transition-opacity duration-500 ${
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
            <p className="fb-rise mt-1.5 text-sm text-ink/55" style={{ animationDelay: '220ms' }}>
              Your desk, in your pocket.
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

      <div ref={scrollRef} className="fb-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div key={screenKey} className="fb-screen-in px-5 pt-6 pb-10">
          {activeTool ? (
            <ToolScreen tool={activeTool} onBack={backFromTool} />
          ) : tab === 'home' ? (
            <HomeScreen
              files={files}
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
              files={files}
              totalBytes={totalBytes}
              onDownload={downloadSaved}
              onRemove={(id) => store.remove(id)}
              onBrowseTools={() => goTab('tools')}
            />
          ) : (
            <SettingsScreen
              reduceMotion={reduceMotion}
              onToggleMotion={toggleMotion}
              offlineReady={offlineReady}
              online={online}
              installed={installed}
              installAvailable={installPrompt !== null}
              onInstall={handleInstall}
              fileCount={files.length}
              onClearFiles={() => store.clear()}
            />
          )}
        </div>
      </div>

      <TabBar active={resolvedTab} fileCount={files.length} onTab={goTab} />

      {toast && (
        <div className="pointer-events-none absolute inset-x-0 bottom-24 z-20 flex justify-center px-5">
          <button
            key={toast.id}
            type="button"
            onClick={() => setToast(null)}
            className="fb-toast pointer-events-auto flex max-w-full items-center gap-2.5 rounded-full bg-ink px-4 py-2.5 text-paper shadow-xl"
          >
            <span className="fb-pop grid h-5 w-5 shrink-0 place-items-center rounded-full bg-success text-white">
              <CheckIcon className="h-3 w-3" />
            </span>
            <span className="truncate text-[13px] font-medium">
              Saved on this device · <span className="text-paper/70">{toast.name}</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
