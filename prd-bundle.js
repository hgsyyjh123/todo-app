// PRD 묶음(zip) 풀기: md 문서 하나 + 검토용 그림들.
// 받는 것을 좁게 정해 위험한 파일이 들어오지 않게 한다.
//   - zip 파일 30MB, 풀어낸 전체 40MB, 그림 한 장 10MB, 그림 50장까지
//   - 그림은 png · jpg · gif · webp 만. 확장자와 파일 첫 바이트가 모두 맞아야 한다
//   - 경로에 .. 나 \ 가 있거나 /로 시작하면 받지 않는다
//   - md 는 하나만 (__MACOSX 같은 숨은 파일은 무시)
const { unzipSync, strFromU8 } = require('fflate');

const MAX_ZIP = 30 * 1024 * 1024;
const MAX_TOTAL = 40 * 1024 * 1024;
const MAX_IMAGE = 10 * 1024 * 1024;
const MAX_IMAGES = 50;
const MAX_MD = 300 * 1024;

const IMAGE_TYPES = {
  png: { mime: 'image/png', magic: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  jpg: { mime: 'image/jpeg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  jpeg: { mime: 'image/jpeg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  gif: { mime: 'image/gif', magic: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 },
  webp: {
    mime: 'image/webp',
    magic: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46
      && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50,
  },
};

class BundleError extends Error {}

function ext(name) {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

function isHidden(name) {
  return name.startsWith('__MACOSX/') || name.split('/').some((p) => p.startsWith('.'));
}

// 경로를 깨끗한 꼴로: 「a/./b.png」→「a/b.png」. 위험하면 null.
function cleanPath(name) {
  if (!name || name.includes('\\') || name.startsWith('/') || name.includes('\0')) return null;
  const parts = [];
  for (const p of name.split('/')) {
    if (p === '' || p === '.') continue;
    if (p === '..') return null;
    parts.push(p);
  }
  const out = parts.join('/');
  return out.length > 0 && out.length <= 200 ? out : null;
}

// zip 바이트 → { mdName, mdText, images: [{ path, mime, data }], skipped: [{ name, reason }] }
function readBundle(buf) {
  if (!buf || buf.length === 0) throw new BundleError('파일이 비어 있습니다.');
  if (buf.length > MAX_ZIP) throw new BundleError('zip 파일은 30MB까지 올릴 수 있습니다.');
  const skipped = [];
  let total = 0;
  let count = 0;
  let mdCount = 0;
  let files;
  try {
    files = unzipSync(new Uint8Array(buf.buffer, buf.byteOffset, buf.length), {
      // 풀기 전에 크기를 보고 거른다 (압축 폭탄 막기)
      filter(f) {
        if (f.name.endsWith('/') || isHidden(f.name)) return false;
        const e = ext(f.name);
        const isMd = e === 'md' || e === 'markdown';
        if (!isMd && !IMAGE_TYPES[e]) { skipped.push({ name: f.name, reason: '그림(png·jpg·gif·webp)이나 md 가 아님' }); return false; }
        // 압축하지 않은 칸은 적힌 두 크기가 같아야 한다 (작게 적고 큰 덩어리를 복사하게 하는 속임수 막기)
        if (f.compression === 0 && f.size !== f.originalSize) throw new BundleError('zip 안의 파일 크기 정보가 맞지 않습니다.');
        const limit = isMd ? MAX_MD : MAX_IMAGE;
        if (f.originalSize > limit || f.size > limit) { skipped.push({ name: f.name, reason: `${isMd ? '300KB' : '10MB'}를 넘음` }); return false; }
        if (isMd && ++mdCount > 1) throw new BundleError('zip 안에 md 문서가 둘 이상 있습니다. 문서는 하나만 넣어 주세요.');
        if (!isMd && ++count > MAX_IMAGES) { skipped.push({ name: f.name, reason: `그림은 ${MAX_IMAGES}장까지` }); return false; }
        // 풀어서 만들어질 크기와 복사할 크기 중 큰 쪽을 모두 더해 상한을 넘으면 멈춘다
        total += Math.max(f.originalSize, f.size);
        if (total > MAX_TOTAL) throw new BundleError('zip 을 푼 크기가 40MB를 넘습니다.');
        return true;
      },
    });
  } catch (e) {
    if (e instanceof BundleError) throw e;
    throw new BundleError('zip 파일을 열 수 없습니다. 망가졌거나 zip 이 아닙니다.');
  }

  const mds = [];
  const images = [];
  let real = 0;
  for (const [name, data] of Object.entries(files)) {
    real += data.length;
    if (real > MAX_TOTAL) throw new BundleError('zip 을 푼 크기가 40MB를 넘습니다.');
    const path = cleanPath(name);
    if (!path) { skipped.push({ name, reason: '경로가 올바르지 않음' }); continue; }
    const e = ext(path);
    if (e === 'md' || e === 'markdown') {
      if (data.length > MAX_MD) { skipped.push({ name, reason: '300KB를 넘음' }); continue; }
      mds.push({ path, data });
      continue;
    }
    if (data.length > MAX_IMAGE) { skipped.push({ name, reason: '10MB를 넘음' }); continue; }
    const type = IMAGE_TYPES[e];
    if (!type.magic(data)) { skipped.push({ name, reason: '확장자와 내용이 맞지 않는 그림' }); continue; }
    images.push({ path, mime: type.mime, data: Buffer.from(data) });
  }
  if (mds.length === 0) throw new BundleError('zip 안에 md 문서가 없습니다.');
  // 그림 경로를 md 문서가 있는 폴더 기준으로 바꾼다 (md 안의 ![](img/a.png) 와 맞추기 위해)
  const mdName = mds[0].path;
  const base = mdName.includes('/') ? mdName.slice(0, mdName.lastIndexOf('/') + 1) : '';
  for (const img of images) if (base && img.path.startsWith(base)) img.path = img.path.slice(base.length);
  return { mdName, mdText: strFromU8(mds[0].data), images, skipped };
}

// md 안의 그림 주소 (![글](주소)) 를 모은다. 바깥 주소(http 등)는 뺀다.
function imageRefs(md) {
  const out = new Set();
  for (const line of String(md).split(/\r?\n/)) {
    if (line.length > 2000) continue;
    let i = line.indexOf('![');
    while (i >= 0) {
      const close = line.indexOf('](', i);
      if (close < 0) break;
      const end = line.indexOf(')', close + 2);
      if (end < 0) break;
      let src = line.slice(close + 2, end).trim();
      if (src.startsWith('<')) {
        const gt = src.indexOf('>');
        src = gt > 0 ? src.slice(1, gt) : '';
      } else {
        // ![a](b.png "제목") 의 제목만 뗀다. 파일 이름의 띄어쓰기는 그대로 둔다.
        const t = src.search(/\s+["']/);
        if (t >= 0) src = src.slice(0, t);
      }
      if (src && !/^[a-z][a-z0-9+.-]*:/i.test(src)) {
        let p = src;
        try { p = decodeURIComponent(src).trim(); } catch { /* 그대로 */ }
        const clean = cleanPath(p.startsWith('/') ? p.slice(1) : p);
        if (clean) out.add(clean);
      }
      i = line.indexOf('![', end);
    }
  }
  return [...out];
}

module.exports = { readBundle, imageRefs, cleanPath, BundleError, MAX_ZIP };
