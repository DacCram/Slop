import { loadBlobRecord, saveBlobRecord } from '../data/idbStore';
import type { AudioClipMeta } from '../data/types';

export interface ActiveAudioRecorder {
  clipId: string;
  startedAt: number;
  stop: () => Promise<{ meta: AudioClipMeta; bytes: ArrayBuffer }>;
}

export async function startPageAudioRecording(): Promise<ActiveAudioRecorder> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone recording is not supported in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType =
    typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/mp4')
      ? 'audio/mp4'
      : 'audio/webm';

  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];
  const startedAt = Date.now();
  const clipId = `aud_${startedAt.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  recorder.start(250);

  return {
    clipId,
    startedAt,
    stop: () =>
      new Promise((resolve, reject) => {
        recorder.onstop = async () => {
          try {
            stream.getTracks().forEach((t) => t.stop());
            const blob = new Blob(chunks, { type: mimeType });
            const bytes = await blob.arrayBuffer();
            const blobId = `blob_${clipId}`;
            await saveBlobRecord({
              id: blobId,
              name: `${clipId}.${mimeType === 'audio/mp4' ? 'm4a' : 'webm'}`,
              mimeType,
              bytes,
              createdAt: startedAt,
            });
            resolve({
              meta: {
                id: clipId,
                blobId,
                mimeType,
                durationMs: Date.now() - startedAt,
                createdAt: startedAt,
              },
              bytes,
            });
          } catch (err) {
            reject(err);
          }
        };
        recorder.stop();
      }),
  };
}

export async function createAudioUrlForClip(blobId: string): Promise<string | null> {
  const rec = await loadBlobRecord(blobId);
  if (!rec) return null;
  const blob = new Blob([rec.bytes], { type: rec.mimeType });
  return URL.createObjectURL(blob);
}
