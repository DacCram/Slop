# SlopNotes worker notes

## Deployment status

Server-side Office → PDF conversion is **not deployed**. The deployed
`slopnotes` worker has no `CONVERTER_URL` secret, so authenticated
`POST /api/convert` returns `{ "mode": "client-fallback", "supported": true }`.
The Flutter app labels those documents **Fallback preview only** and queues
them for retry. The legacy website uses its local renderer directly.

## Office → PDF conversion

The Flutter app uses the authenticated `POST /api/convert` endpoint to turn
DOCX/PPTX/XLSX files into canonical PDFs before storing ink against them.

1. Deploy a LibreOffice HTTP converter (for example the
   `libreoffice/forms/libreoffice/convert` API) reachable from Cloudflare.
2. Set the converter URL as a worker secret:

   ```sh
   npx wrangler secret put CONVERTER_URL -c wrangler.notes.toml
   ```

   The worker appends `/forms/libreoffice/convert` and verifies that the
   response starts with `%PDF-` before returning it.

3. Requests must carry `Authorization: Bearer <notes session token>`. Without
   a valid session the endpoint returns 401.
4. If `CONVERTER_URL` is unset or the converter fails, the worker returns
   `{ "mode": "client-fallback", "supported": true }`. The app then uses the
   local OOXML renderer and labels it **Fallback preview only**; the job is
   queued for retry from Settings (or the next sync).

The canonical PDF is stored as `documents/<sha256>.pdf`. The original Office
blob is kept alongside it under its own SHA-256 path for relinking and
re-conversion.
