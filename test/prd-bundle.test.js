const test = require('node:test');
const assert = require('node:assert/strict');
const { zipSync, strToU8 } = require('fflate');
const { readBundle, imageRefs, cleanPath, BundleError } = require('../prd-bundle');

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const zip = (files) => Buffer.from(zipSync(files));

test('md 하나와 그림을 풀고, 그림 경로는 md 폴더 기준', () => {
  const r = readBundle(zip({
    '기획/PRD.md': strToU8('# 문서\n\n![화면](img/a.png)\n'),
    '기획/img/a.png': PNG,
    '기획/img/가짜.png': strToU8('not a png'),
    '기획/메모.txt': strToU8('x'),
    '__MACOSX/기획/._PRD.md': strToU8('x'),
  }));
  assert.equal(r.mdName, '기획/PRD.md');
  assert.match(r.mdText, /# 문서/);
  assert.deepEqual(r.images.map((i) => [i.path, i.mime]), [['img/a.png', 'image/png']]);
  assert.deepEqual(r.skipped.map((s) => s.name).sort(), ['기획/img/가짜.png', '기획/메모.txt']);
  assert.deepEqual(imageRefs(r.mdText), ['img/a.png']);
});

test('md 가 없거나 둘이면, 망가진 zip 이면 알린다', () => {
  assert.throws(() => readBundle(zip({ 'a.png': PNG })), BundleError);
  assert.throws(() => readBundle(zip({ 'a.md': strToU8('#'), 'b.md': strToU8('#') })), /둘 이상/);
  assert.throws(() => readBundle(Buffer.from('PK not a zip')), BundleError);
});

test('위험한 경로는 받지 않는다', () => {
  assert.equal(cleanPath('../x.png'), null);
  assert.equal(cleanPath('a/../../x.png'), null);
  assert.equal(cleanPath('/etc/x.png'), null);
  assert.equal(cleanPath('a\\b.png'), null);
  assert.equal(cleanPath('a/./b.png'), 'a/b.png');
  assert.deepEqual(
    imageRefs('![x](https://evil/x.png) ![y](../y.png) ![z](<z 1.png>) ![w](w%201.png "제목")'),
    ['z 1.png', 'w 1.png'],
  );
  assert.deepEqual(imageRefs('![a](그림/폴더 화면.jpg) ![b](c d.png \'제목\')'), ['그림/폴더 화면.jpg', 'c d.png']);
});

test('풀면 너무 큰 그림은 풀기 전에 거른다', () => {
  const big = new Uint8Array(11 * 1024 * 1024); big.set(PNG);
  const r = readBundle(zip({ 'a.md': strToU8('#'), 'big.png': big }));
  assert.equal(r.images.length, 0);
  assert.match(r.skipped[0].reason, /10MB/);
});

test('압축 안 한 칸의 크기를 속이면 받지 않는다', () => {
  const buf = zip({ 'a.md': [strToU8('# 문서'), { level: 0 }], 'b.png': [PNG, { level: 0 }] });
  // 중앙 목록에서 b.png 의 「원래 크기」를 1 로 바꿔 속인다
  const name = Buffer.from('b.png');
  for (let i = 0; i < buf.length - 4; i += 1) {
    if (buf.readUInt32LE(i) === 0x02014b50 && buf.subarray(i + 46, i + 46 + name.length).equals(name)) {
      buf.writeUInt32LE(1, i + 24);
    }
  }
  assert.throws(() => readBundle(buf), /크기 정보/);
});
