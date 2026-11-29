import { useEffect, useState } from 'react';
import { readNotesSetting } from '../data/idbStore';
import { SETTING_NOTES_AUTH_TOKEN } from '../sync/notesSyncAdapter';
import { NOTES_WORKER_ORIGIN } from '../sync/endpoint';

/**
 * Approves a short-lived pairing or device code for the Flutter app.
 * Opened automatically when the website URL contains ?pair=CODE or
 * ?device_code=DEVICE_CODE (the latter also asks for the displayed user code).
 */
export function PairingApprovalModal() {
  const [pairCode, setPairCode] = useState('');
  const [deviceCode, setDeviceCode] = useState('');
  const [userCode, setUserCode] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const pair = params.get('pair');
    const device = params.get('device_code');
    if (pair) setPairCode(pair.toUpperCase());
    if (device) {
      setDeviceCode(device);
      setUserCode(params.get('user_code')?.toUpperCase() ?? '');
    }
    if (pair || device) setDismissed(false);
  }, []);

  const visible = !dismissed && (pairCode.length > 0 || deviceCode.length > 0);
  if (!visible) return null;

  async function approve() {
    const token = readNotesSetting(SETTING_NOTES_AUTH_TOKEN);
    if (!token) {
      setStatus('Sign in with Google on this website first.');
      return;
    }
    setBusy(true);
    setStatus('');
    try {
      const isDevice = deviceCode.length > 0;
      const res = await fetch(
        `${NOTES_WORKER_ORIGIN}/api/auth/${isDevice ? 'device/approve' : 'pair/approve'}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(
            isDevice
              ? { deviceCode, userCode }
              : { code: pairCode },
          ),
        },
      );
      const data = (await res.json()) as { error?: string; email?: string };
      if (!res.ok) {
        setStatus(data.error ?? `Approval failed (${res.status})`);
        return;
      }
      setStatus(`Approved for ${data.email ?? 'your account'}. Return to SlopNotes.`);
    } catch {
      setStatus('Offline or unreachable. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md rounded-[30px] border border-white/20 bg-[var(--sn-glass-strong)] p-6 text-stone-900 shadow-2xl backdrop-blur-xl dark:text-stone-100">
        <h2 className="font-serif text-xl">Connect SlopNotes</h2>
        <p className="mt-2 text-sm opacity-75">
          Approve this code from your signed-in account. The code expires in 10
          minutes and can only be used once.
        </p>
        {deviceCode && (
          <>
            <label className="mt-4 block text-xs font-semibold uppercase tracking-wider opacity-60">
              User code shown on your device
            </label>
            <input
              value={userCode}
              onChange={(e) => setUserCode(e.target.value.toUpperCase())}
              placeholder="ABCD2345"
              className="mt-1 w-full rounded-full border border-white/20 bg-black/20 px-4 py-2 font-mono text-lg tracking-[0.2em]"
            />
          </>
        )}
        {pairCode && (
          <p className="mt-4 font-mono text-2xl tracking-[0.3em]">{pairCode}</p>
        )}
        {status && <p className="mt-3 text-sm text-amber-300">{status}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="rounded-full border border-white/20 px-4 py-2 text-xs font-semibold"
          >
            Not now
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void approve()}
            className="rounded-full bg-[var(--sn-accent)] px-5 py-2 text-xs font-semibold text-[var(--sn-accent-fg)] disabled:opacity-50"
          >
            {busy ? 'Approving…' : 'Approve device'}
          </button>
        </div>
      </div>
    </div>
  );
}
