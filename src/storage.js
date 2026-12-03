const fs = require('fs');
const path = require('path');

const UPLOAD_DIR = path.join(__dirname, '../uploads');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

// Only ever build a file path from a strict UUID, never from raw request input.
function filePathFor(uuid) {
  if (typeof uuid !== 'string' || !UUID_RE.test(uuid)) {
    throw new Error('Invalid file id');
  }
  return path.join(UPLOAD_DIR, `${uuid}.pdf`);
}

// Builds a Content-Disposition value that cannot break out of the quoted
// filename: ASCII fallback for old clients, RFC 5987 encoding for the real name.
function contentDisposition(filename) {
  const ascii = String(filename).replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(String(filename)).replace(/['()*]/g, (c) =>
    '%' + c.charCodeAt(0).toString(16).toUpperCase()
  );
  return `inline; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

function streamPDF(uuid, originalFilename, res) {
  const filePath = filePathFor(uuid);
  if (!fs.existsSync(filePath)) throw new Error('File not found');

  const stat = fs.statSync(filePath);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', contentDisposition(originalFilename));
  res.setHeader('Content-Length', stat.size);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-cache');
  fs.createReadStream(filePath).pipe(res);
}

function deletePDF(uuid) {
  const filePath = filePathFor(uuid);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
}

module.exports = { streamPDF, deletePDF, UPLOAD_DIR };
