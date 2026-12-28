import { useState } from 'react';
import { outputPdfName, protectPdf, unlockPdf } from '../../lib';
import type { PdfPermissions } from '../../lib';
import type { PdfEntry } from '../../ui/files';
import { makePdfEntry } from '../../ui/files';
import {
  DropArea,
  EntryRow,
  ErrorBox,
  Notice,
  ProcessingProgressPage,
  ResultSummaryPage,
  SizeNotice,
  btnPrimary,
  hintClass,
  inputClass,
  isSizeBlocked,
  labelClass,
  panelClass,
  useObjectUrl,
} from './shared';

type Mode = 'protect' | 'unlock';

/**
 * Protect & Unlock: AES-256 open/owner passwords with advisory
 * permission toggles, or remove a known password. Passwords only ever
 * exist in this tab's memory — they are never sent anywhere (there is
 * nowhere to send them: no backend exists).
 */
export default function ProtectTool() {
  const [mode, setMode] = useState<Mode>('protect');
  const [entry, setEntry] = useState<PdfEntry | null>(null);
  const [openPw, setOpenPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [ownerSame, setOwnerSame] = useState(true);
  const [ownerPw, setOwnerPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [printLevel, setPrintLevel] = useState<'highResolution' | 'lowResolution' | 'none'>(
    'highResolution',
  );
  const [allowCopy, setAllowCopy] = useState(true);
  const [allowModify, setAllowModify] = useState(true);
  const [unlockPw, setUnlockPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [result, setResult] = useState<Uint8Array | null>(null);
  const resultUrl = useObjectUrl(result);

  const reset = () => {
    setResult(null);
    setError(null);
    setInlineError(null);
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    reset();
  };

  const onFiles = async (files: File[]) => {
    const first = files[0];
    if (!first) return;
    reset();
    setEntry(await makePdfEntry(first));
  };

  const locked = entry?.needsPassword ?? false;
  const ready = entry !== null && !entry.error;

  const protectValidation = (() => {
    if (mode !== 'protect' || !ready) return null;
    if (!openPw) return 'Enter an open password (the one needed to view the file).';
    if (openPw !== confirmPw) return 'The two passwords don’t match.';
    if (!ownerSame && !ownerPw)
      return 'Enter a separate owner password, or tick “same as open password”.';
    if (!ownerSame && ownerPw === openPw)
      return 'Owner and open passwords are the same — tick “same as open password” instead.';
    return null;
  })();

  const canProtect =
    ready && !locked && !protectValidation && !isSizeBlocked(entry?.size ?? 0) && !busy;
  const canUnlock = ready && unlockPw.length > 0 && entry?.isEncrypted === true && !busy;

  const runProtect = async () => {
    if (!entry) return;
    setBusy(true);
    reset();
    try {
      const permissions: PdfPermissions = {
        printing: printLevel === 'none' ? false : printLevel,
        copying: allowCopy,
        modifying: allowModify,
      };
      const out = await protectPdf(entry.bytes, {
        userPassword: openPw,
        ...(ownerSame ? {} : { ownerPassword: ownerPw }),
        permissions,
      });
      setResult(out);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const runUnlock = async () => {
    if (!entry) return;
    setBusy(true);
    reset();
    try {
      setResult(await unlockPdf(entry.bytes, unlockPw));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const pwType = showPw ? 'text' : 'password';

  return (
    <div className="space-y-6">
      {busy && entry && (
        <ProcessingProgressPage
          fileName={entry.name}
          stages={['Reading', mode === 'protect' ? 'Encrypting' : 'Removing password', 'Finishing']}
          stageIndex={1}
          subStage={mode === 'protect' ? 'Encrypting on this device…' : 'Removing the password…'}
          totalBytes={entry.size}
        />
      )}

      {result && resultUrl && entry && (
        <ResultSummaryPage
          heading={mode === 'protect' ? 'PDF protected' : 'Password removed'}
          detail={
            mode === 'protect'
              ? 'Anyone with the password can open this file.'
              : 'The password has been removed — this copy is no longer protected.'
          }
          beforeBytes={entry.size}
          afterBytes={result.byteLength}
          pageCount={entry.pageCount ?? undefined}
          openHref={resultUrl}
          openName={outputPdfName(entry.name, mode === 'protect' ? 'protected' : 'unlocked')}
          openLabel={mode === 'protect' ? 'Download protected PDF' : 'Download unlocked PDF'}
          onClose={() => setResult(null)}
        />
      )}

      <div className="flex gap-2" role="radiogroup" aria-label="Mode">
        {(
          [
            ['protect', 'Protect a PDF'],
            ['unlock', 'Unlock a PDF'],
          ] as [Mode, string][]
        ).map(([v, l]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={mode === v}
            onClick={() => switchMode(v)}
            className={`rounded-full px-5 py-2.5 text-sm font-semibold transition ${
              mode === v
                ? 'bg-accent text-paper'
                : 'border border-rule bg-card text-ink hover:border-accent hover:text-accent'
            }`}
          >
            {l}
          </button>
        ))}
      </div>

      <DropArea
        accept=".pdf,application/pdf"
        onFiles={(f) => void onFiles(f)}
        title={
          mode === 'protect' ? 'Tap to select PDF to protect' : 'Tap to select a protected PDF'
        }
        hint={
          mode === 'protect'
            ? 'It will need the open password to be viewed — AES-256 encryption.'
            : 'You’ll need the file’s password (open or owner).'
        }
        disabled={busy}
      />

      {entry && (
        <section
          className={panelClass}
          aria-label={mode === 'protect' ? 'Protection options' : 'Unlock options'}
        >
          <div className="space-y-2.5">
            <EntryRow
              entry={entry}
              onRemove={() => {
                setEntry(null);
                reset();
              }}
            />
          </div>

          {entry.error && (
            <div className="mt-4">
              <Notice tone="error">{entry.error}</Notice>
            </div>
          )}

          {ready && mode === 'protect' && locked && (
            <div className="mt-4">
              <Notice tone="warn">
                This file is already password-protected. Use the <strong>Unlock a PDF</strong> tab
                above first if you want to re-protect it with new settings.
              </Notice>
            </div>
          )}

          {ready && mode === 'protect' && !locked && (
            <div className="mt-6 space-y-5">
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label className={labelClass} htmlFor="pw-open">
                    Open password
                  </label>
                  <input
                    id="pw-open"
                    type={pwType}
                    autoComplete="new-password"
                    className={inputClass}
                    value={openPw}
                    onChange={(e) => {
                      setOpenPw(e.target.value);
                      reset();
                    }}
                    placeholder="Needed to view the file"
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="pw-confirm">
                    Repeat it
                  </label>
                  <input
                    id="pw-confirm"
                    type={pwType}
                    autoComplete="new-password"
                    className={inputClass}
                    value={confirmPw}
                    onChange={(e) => {
                      setConfirmPw(e.target.value);
                      reset();
                    }}
                    placeholder="Type it again"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
                <input
                  type="checkbox"
                  checked={ownerSame}
                  onChange={(e) => {
                    setOwnerSame(e.target.checked);
                    reset();
                  }}
                  className="h-4 w-4 accent-[#22505a]"
                />
                Owner password is the same as the open password
              </label>

              {!ownerSame && (
                <div className="max-w-md">
                  <label className={labelClass} htmlFor="pw-owner">
                    Owner password
                  </label>
                  <input
                    id="pw-owner"
                    type={pwType}
                    autoComplete="new-password"
                    className={inputClass}
                    value={ownerPw}
                    onChange={(e) => {
                      setOwnerPw(e.target.value);
                      reset();
                    }}
                    placeholder="Lets you change settings & permissions"
                  />
                  <p className={hintClass}>
                    The owner password opens the file with full rights and is the one to use in the
                    Unlock tab later.
                  </p>
                </div>
              )}

              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
                <input
                  type="checkbox"
                  checked={showPw}
                  onChange={(e) => setShowPw(e.target.checked)}
                  className="h-4 w-4 accent-[#22505a]"
                />
                Show passwords while typing
              </label>

              <div>
                <span className={labelClass}>What viewers may do (advisory permissions)</span>
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="text-sm text-ink/80" htmlFor="perm-print">
                      Printing
                    </label>
                    <select
                      id="perm-print"
                      className="rounded-lg border border-rule bg-paper px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                      value={printLevel}
                      onChange={(e) => {
                        setPrintLevel(e.target.value as typeof printLevel);
                        reset();
                      }}
                    >
                      <option value="highResolution">Allowed — high quality</option>
                      <option value="lowResolution">Allowed — low quality only</option>
                      <option value="none">Not allowed</option>
                    </select>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2.5 text-sm text-ink/85">
                    <input
                      type="checkbox"
                      checked={allowCopy}
                      onChange={(e) => {
                        setAllowCopy(e.target.checked);
                        reset();
                      }}
                      className="h-4 w-4 accent-[#22505a]"
                    />
                    Allow copying text &amp; images out
                  </label>
                  <label className="flex cursor-pointer items-center gap-2.5 text-sm text-ink/85">
                    <input
                      type="checkbox"
                      checked={allowModify}
                      onChange={(e) => {
                        setAllowModify(e.target.checked);
                        reset();
                      }}
                      className="h-4 w-4 accent-[#22505a]"
                    />
                    Allow editing &amp; rearranging pages
                  </label>
                </div>
                <p className={hintClass}>
                  Honest note: permission flags are respected by most viewers but aren’t DRM —
                  anyone with the open password can still screenshot or retype. The open password is
                  what actually locks the file.
                </p>
              </div>

              {protectValidation && (
                <p className="text-sm font-medium text-brick">{protectValidation}</p>
              )}
            </div>
          )}

          {ready && mode === 'unlock' && (
            <div className="mt-6 space-y-5">
              {entry.isEncrypted ? (
                <>
                  <div className="max-w-md">
                    <label className={labelClass} htmlFor="pw-unlock">
                      PDF password
                    </label>
                    <input
                      id="pw-unlock"
                      type={pwType}
                      autoComplete="current-password"
                      className={inputClass}
                      value={unlockPw}
                      onChange={(e) => {
                        setUnlockPw(e.target.value);
                        reset();
                      }}
                      placeholder="Open or owner password"
                    />
                    <p className={hintClass}>
                      The result is a fresh PDF with no password and no permission restrictions. A
                      wrong password simply fails — no file is produced.
                    </p>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
                    <input
                      type="checkbox"
                      checked={showPw}
                      onChange={(e) => setShowPw(e.target.checked)}
                      className="h-4 w-4 accent-[#22505a]"
                    />
                    Show password
                  </label>
                </>
              ) : (
                <Notice tone="info">
                  This PDF isn’t password-protected — there’s nothing to unlock.
                </Notice>
              )}
            </div>
          )}

          <div className="mt-6 space-y-3">
            <SizeNotice totalBytes={entry.size} />
            <ErrorBox error={error} />
            {inlineError && <Notice tone="error">{inlineError}</Notice>}
            <div className="flex flex-wrap items-center gap-3">
              {mode === 'protect' ? (
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={!canProtect}
                  onClick={() => void runProtect()}
                >
                  Protect PDF
                </button>
              ) : (
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={!canUnlock}
                  onClick={() => void runUnlock()}
                >
                  Remove password
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
