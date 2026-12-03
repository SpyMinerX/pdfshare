const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const multer  = require('multer');
const QRCode  = require('qrcode');
const { deletePDF, UPLOAD_DIR } = require('../storage');
const {
  addPdf, addVersion, setActiveVersion, deleteVersion, renamePdf,
  getPdf, getAllPdfs, deletePdf: deleteDbEntry,
} = require('../db');
const { requireAuth } = require('../middleware');
const config = require('../config');
const router = express.Router();

const MAX_FILES_PER_UPLOAD = 20;

// User-facing messages are keyed by short codes so URLs never carry free text.
const NOTICES = {
  replaced: 'Neue Version hochgeladen.',
  renamed: 'Umbenannt.',
  activated: 'Version aktiviert.',
  'version-deleted': 'Version gelöscht.',
  deleted: 'PDF gelöscht.',
};

const ERRORS = {
  'no-file': 'Bitte wähle zuerst mindestens eine PDF-Datei aus.',
  'not-pdf': 'Nur PDF-Dateien sind erlaubt.',
  'too-large': 'Zu groß: pro Upload sind maximal 100 MB insgesamt erlaubt.',
  'too-many-files': `Maximal ${MAX_FILES_PER_UPLOAD} Dateien pro Upload.`,
  'upload-failed': 'Hochladen fehlgeschlagen. Bitte erneut versuchen.',
  'replace-failed': 'Ersetzen fehlgeschlagen.',
  'action-failed': 'Aktion fehlgeschlagen. Bitte erneut versuchen.',
};

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.pdf`),
  }),
  // Non-PDFs are skipped rather than failing the whole batch; the count is reported back.
  fileFilter: (req, file, cb) => {
    const ok =
      file.mimetype === 'application/pdf' ||
      file.originalname.toLowerCase().endsWith('.pdf');
    if (!ok) req.skippedFiles = (req.skippedFiles || 0) + 1;
    cb(null, ok);
  },
  limits: { fileSize: 100 * 1024 * 1024, files: MAX_FILES_PER_UPLOAD },
});

// The version id is the stored file name, which the server generated.
function versionUuidOf(file) {
  return path.basename(file.filename, '.pdf');
}

// The browser-declared type and the file name can both be faked, so check the content too.
function hasPdfHeader(filePath) {
  const buf = Buffer.alloc(5);
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const n = fs.readSync(fd, buf, 0, 5, 0);
    return n === 5 && buf.toString('latin1') === '%PDF-';
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// Total size of all files in one upload request.
const MAX_TOTAL_BYTES = 100 * 1024 * 1024;
// Allowance for multipart framing and form fields on top of the file bytes.
const MULTIPART_OVERHEAD = 1024 * 1024;

// Runs multer, keeps only real PDFs in req.uploaded, and turns errors into redirects with a message.
function uploadFiles(back, maxFiles) {
  const handler = upload.array('pdf', maxFiles);
  return (req, res, next) => {
    // Reject oversized requests before any bytes are written to disk.
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > MAX_TOTAL_BYTES + MULTIPART_OVERHEAD) {
      return res.redirect(`${back}?error=too-large`);
    }
    handler(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') return res.redirect(`${back}?error=too-large`);
        if (err.code === 'LIMIT_FILE_COUNT') return res.redirect(`${back}?error=too-many-files`);
        console.error('Upload error:', err.message);
        return res.redirect(`${back}?error=upload-failed`);
      }
      // Requests without a usable Content-Length are only checked here, after they have been written.
      const totalBytes = (req.files || []).reduce((sum, f) => sum + f.size, 0);
      if (totalBytes > MAX_TOTAL_BYTES) {
        for (const file of req.files || []) deletePDF(versionUuidOf(file));
        return res.redirect(`${back}?error=too-large`);
      }
      req.uploaded = [];
      for (const file of req.files || []) {
        if (hasPdfHeader(file.path)) {
          req.uploaded.push(file);
        } else {
          deletePDF(versionUuidOf(file));
          req.skippedFiles = (req.skippedFiles || 0) + 1;
        }
      }
      next();
    });
  };
}

function uploadedNotice(query) {
  const count = Math.min(parseInt(query.n, 10) || 0, MAX_FILES_PER_UPLOAD);
  const skipped = Math.min(parseInt(query.skipped, 10) || 0, MAX_FILES_PER_UPLOAD);
  let text = count === 1 ? 'PDF hochgeladen.' : `${count} PDFs hochgeladen.`;
  if (skipped > 0) {
    text += ` ${skipped} ${skipped === 1 ? 'Datei' : 'Dateien'} übersprungen (keine gültige PDF).`;
  }
  return text;
}

router.get('/', requireAuth, async (req, res) => {
  try {
    const entries = getAllPdfs();
    const pdfs = await Promise.all(
      entries.map(async (entry) => {
        const viewUrl   = `${config.baseUrl}/view/${entry.uuid}`;
        const qrDataUrl = await QRCode.toDataURL(viewUrl, { width: 200, margin: 1 });
        return { ...entry, viewUrl, qrDataUrl };
      })
    );
    let notice = NOTICES[req.query.notice] || null;
    if (req.query.notice === 'uploaded') notice = uploadedNotice(req.query);
    res.render('index', {
      user: req.user,
      pdfs,
      notice,
      error: ERRORS[req.query.error] || null,
    });
  } catch (err) {
    console.error('Error loading PDFs:', err);
    res.status(500).render('error', { message: 'Could not load PDF list.' });
  }
});

router.post('/upload', requireAuth, uploadFiles('/', MAX_FILES_PER_UPLOAD), (req, res) => {
  const files = req.uploaded;
  if (files.length === 0) {
    return res.redirect(`/?error=${req.skippedFiles ? 'not-pdf' : 'no-file'}`);
  }
  const added = [];
  try {
    for (const file of files) {
      addPdf(crypto.randomUUID(), versionUuidOf(file), file.originalname);
      added.push(file);
    }
  } catch (err) {
    console.error('Upload error:', err.message);
    // Remove the files that were not registered, so nothing is left unreachable.
    for (const file of files) if (!added.includes(file)) deletePDF(versionUuidOf(file));
    return res.redirect('/?error=upload-failed');
  }
  const params = new URLSearchParams({
    notice: 'uploaded',
    n: String(added.length),
    skipped: String(req.skippedFiles || 0),
  });
  res.redirect(`/?${params}`);
});

router.post('/replace/:uuid', requireAuth, uploadFiles('/', 1), (req, res) => {
  const [file] = req.uploaded;
  if (!file) return res.redirect(`/?error=${req.skippedFiles ? 'not-pdf' : 'no-file'}`);
  try {
    addVersion(req.params.uuid, versionUuidOf(file), file.originalname);
  } catch (err) {
    console.error('Replace error:', err.message);
    deletePDF(versionUuidOf(file));
    return res.redirect('/?error=replace-failed');
  }
  res.redirect('/?notice=replaced');
});

router.post('/rename/:uuid', requireAuth, (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.redirect('/');
  try {
    renamePdf(req.params.uuid, name);
  } catch (err) {
    console.error('Rename error:', err.message);
    return res.redirect('/?error=action-failed');
  }
  res.redirect('/?notice=renamed');
});

router.post('/activate/:uuid/:versionUuid', requireAuth, (req, res) => {
  try {
    setActiveVersion(req.params.uuid, req.params.versionUuid);
  } catch (err) {
    console.error('Activate error:', err.message);
    return res.redirect('/?error=action-failed');
  }
  res.redirect('/?notice=activated');
});

router.post('/delete-version/:uuid/:versionUuid', requireAuth, (req, res) => {
  const { uuid, versionUuid } = req.params;
  try {
    deleteVersion(uuid, versionUuid);
    deletePDF(versionUuid);
  } catch (err) {
    console.error('Delete version error:', err.message);
    return res.redirect('/?error=action-failed');
  }
  res.redirect('/?notice=version-deleted');
});

router.post('/delete/:uuid', requireAuth, (req, res) => {
  try {
    const versionUuids = deleteDbEntry(req.params.uuid);
    for (const vUuid of versionUuids) deletePDF(vUuid);
  } catch (err) {
    console.error('Delete error:', err.message);
    return res.redirect('/?error=action-failed');
  }
  res.redirect('/?notice=deleted');
});

router.get('/view/:uuid', (req, res) => {
  const entry = getPdf(req.params.uuid);
  if (!entry) return res.status(404).render('error', { message: 'PDF nicht gefunden.' });
  res.render('viewer', {
    filename: entry.filename,
    // The URL changes with the active version, so a browser never shows a cached older file.
    pdfUrl: `/pdf/${entry.uuid}?v=${entry.activeVersion}`,
    isAuthenticated: req.isAuthenticated(),
  });
});

module.exports = router;
