export function decodeReportPdf(reportDoc: string): Uint8Array<ArrayBuffer> {
  let bytes = decodeBase64(reportDoc);
  if (!hasPdfSignature(bytes)) {
    const nestedBase64 = new TextDecoder().decode(bytes).trim();
    if (/^[A-Za-z0-9+/=_-]+$/.test(nestedBase64)) bytes = decodeBase64(nestedBase64);
  }

  if (!hasPdfSignature(bytes)) {
    throw new Error('The print service returned a file that is not a readable PDF. Check the print settings and try again.');
  }
  return bytes;
}

function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  const encoded = value.trim()
    .replace(/^data:[^;,]+;base64,/i, '')
    .replace(/\\\//g, '/')
    .replace(/\s/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const padded = encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '=');
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

function hasPdfSignature(bytes: Uint8Array): boolean {
  const header = String.fromCharCode(...bytes.subarray(0, 1024));
  const footer = String.fromCharCode(...bytes.subarray(Math.max(0, bytes.length - 1024)));
  return header.includes('%PDF-') && footer.includes('%%EOF');
}
