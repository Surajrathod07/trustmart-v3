import { resolveApiUrl } from '../services/api';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function hasValidPngSignature(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PNG_SIGNATURE.length + 16) {
    return false;
  }
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      return false;
    }
  }
  return true;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();

  // Defer cleanup so Chrome/Android download manager finishes reading the object URL
  window.setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(objectUrl);
  }, 2500);
}

async function parseErrorMessage(res: Response): Promise<string> {
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      const json = (await res.json()) as { error?: string };
      if (json.error) return json.error;
    } catch {
      // Fall through to HTTP status fallback
    }
  }
  return `Download failed with HTTP ${res.status}`;
}

export async function downloadQrPngLabel(unitId: string, serialNumber: string): Promise<void> {
  const safeSerial = serialNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
  const url = resolveApiUrl(`/api/company/units/${encodeURIComponent(unitId)}/qr?format=png`);

  const res = await fetch(url, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'X-Requested-With': 'TrustMart-Client',
      Accept: 'image/png',
    },
  });

  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('image/png')) {
    throw new Error('Server did not return a valid PNG image response.');
  }

  const arrayBuffer = await res.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  if (!hasValidPngSignature(bytes)) {
    throw new Error('Downloaded QR payload failed PNG binary signature verification.');
  }

  const pngBlob = new Blob([bytes], { type: 'image/png' });
  triggerBlobDownload(pngBlob, `TrustMart-QR-${safeSerial}.png`);
}

export async function downloadVerificationCertificate(
  verificationId: string,
  verificationReference: string
): Promise<void> {
  const safeRef = verificationReference.replace(/[^a-zA-Z0-9_-]/g, '_');
  const url = resolveApiUrl(
    `/api/customer/verifications/${encodeURIComponent(verificationId)}/report?format=download`
  );

  const res = await fetch(url, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'X-Requested-With': 'TrustMart-Client',
      Accept: 'text/plain',
    },
  });

  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }

  const text = await res.text();
  if (!text.includes('TRUSTMART')) {
    throw new Error('Server returned an unexpected verification report response.');
  }

  const textBlob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(textBlob, `TrustMart-Certificate-${safeRef}.txt`);
}

export async function downloadDualLayerCertificate(
  resultId: string,
  verificationReference: string
): Promise<void> {
  const safeRef = verificationReference.replace(/[^a-zA-Z0-9_-]/g, '_');
  const url = resolveApiUrl(`/api/customer/puf/results/${encodeURIComponent(resultId)}/report`);

  const res = await fetch(url, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'X-Requested-With': 'TrustMart-Client',
      Accept: 'text/plain',
    },
  });

  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }

  const text = await res.text();
  if (!text.includes('TRUSTMART')) {
    throw new Error('Server returned an unexpected dual-layer report response.');
  }

  const textBlob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(textBlob, `TrustMart-DualLayer-${safeRef}.txt`);
}
