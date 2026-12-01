import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const TEST_RESULTS_DIR = path.join(ROOT, 'test-results');
const VIDEOS_DIR = path.join(ROOT, 'videos');

const FRIENDLY_VIDEO_NAMES = [
  { match: '01-admin-crm-bundle', output: '01-quan-tri-crm-va-xuat-zip.mp4' },
  { match: '02-realtime-scenarios', output: '02-kiem-thu-thuc-te-ai-va-upload-bill.mp4' },
  { match: '03-acceptance-7-steps', output: '03-nghiem-thu-7-buoc-production.mp4' },
];

function findExecutableOnPath(cmd) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const ext of exts) {
      const full = path.join(dir, `${cmd}${ext}`);
      if (fs.existsSync(full)) return full;
    }
  }
  return null;
}

function findWingetFfmpeg() {
  if (process.platform !== 'win32') return null;
  const localAppData = process.env.LOCALAPPDATA || '';
  const pkgRoot = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
  if (!fs.existsSync(pkgRoot)) return null;

  for (const entry of fs.readdirSync(pkgRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('Gyan.FFmpeg')) continue;
    const base = path.join(pkgRoot, entry.name);
    for (const sub of fs.readdirSync(base, { withFileTypes: true })) {
      if (!sub.isDirectory()) continue;
      const candidate = path.join(base, sub.name, 'bin', 'ffmpeg.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function resolveFfmpeg() {
  return findExecutableOnPath('ffmpeg') || findWingetFfmpeg();
}

function collectWebmFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectWebmFiles(full));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.webm')) {
      results.push(full);
    }
  }
  return results.sort();
}

function resolveOutputFilename(folderName) {
  const matched = FRIENDLY_VIDEO_NAMES.find((item) => folderName.includes(item.match));
  if (matched) return matched.output;
  const safeName = folderName.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '') || 'recording';
  return `${safeName}.mp4`;
}

const ffmpegPath = resolveFfmpeg();
if (!ffmpegPath) {
  console.error('Không tìm thấy ffmpeg. Hãy cài bằng: winget install Gyan.FFmpeg');
  process.exit(1);
}

const webmFiles = collectWebmFiles(TEST_RESULTS_DIR);
if (webmFiles.length === 0) {
  console.error('Không tìm thấy file .webm nào trong test-results/. Hãy chạy npm.cmd run test:e2e trước.');
  process.exit(1);
}

fs.mkdirSync(VIDEOS_DIR, { recursive: true });
for (const oldFile of fs.readdirSync(VIDEOS_DIR)) {
  if (oldFile.toLowerCase().endsWith('.mp4')) {
    fs.unlinkSync(path.join(VIDEOS_DIR, oldFile));
  }
}

for (const webm of webmFiles) {
  const folderName = path.basename(path.dirname(webm));
  const outName = resolveOutputFilename(folderName);
  const mp4Out = path.join(VIDEOS_DIR, outName);
  execFileSync(
    ffmpegPath,
    [
      '-y',
      '-i',
      webm,
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      mp4Out,
    ],
    { stdio: 'inherit' }
  );
  const sizeKb = Math.round(fs.statSync(mp4Out).size / 1024);
  console.log(`Exported MP4: ${mp4Out} (${sizeKb} KB)`);
}
