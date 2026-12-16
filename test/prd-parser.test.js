const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePrd, toMarkdown } = require('../prd-parser');

const SAMPLE = `# 서버 PRD v0.2

설명 글은 항목이 아니다.

## 확인할 것
- [ ] SV-01 [P0] 판정은 서버 한 곳에서만
- [x] SV-02 보이는 것만 보내기
  > 12-16 확인함
  > 둘째 줄
- [ ] [미결] 로그인 방식

## 미결 사항 (검토 필요)
- [ ] 서버 비용 상한
- [ ] [검토] 여기 있어도 검토
- 체크박스 없는 줄은 넘김
- [ ]

\`\`\`
- [ ] 코드 안은 넘김
\`\`\`
`;

test('구역·표시·번호·주석 규칙대로 뽑는다', () => {
  const r = parsePrd(SAMPLE, 'x.md');
  assert.equal(r.title, '서버 PRD v0.2');
  assert.deepEqual(r.items.map((i) => [i.code, i.kind, i.is_done]), [
    ['SV-01', 'review', false],
    ['SV-02', 'review', true],
    [null, 'pending', false],
    [null, 'pending', false],
    [null, 'review', false],
  ]);
  assert.equal(r.items[0].title, '[P0] 판정은 서버 한 곳에서만');
  assert.equal(r.items[1].note, '12-16 확인함\n둘째 줄');
  assert.equal(r.items[2].title, '로그인 방식');
  assert.deepEqual(r.counts, { review: 3, pending: 2, done: 1, notes: 1 });
  assert.equal(r.skipped.length, 0); // "- [ ]" 만 있는 줄은 ITEM_RE 에 안 걸림
});

test('제목이 없으면 파일 이름, 중복과 빈 항목은 건너뛴 줄로 알린다', () => {
  const r = parsePrd('- [ ] A-1 하나\n- [ ] A-1 또 하나\n- [ ] [미결]  \n', '내 문서.md');
  assert.equal(r.title, '내 문서');
  assert.equal(r.items.length, 1);
  assert.deepEqual(r.skipped.map((s) => s.line), [2, 3]);
});

test('내려받은 md 를 다시 읽으면 같은 결과', () => {
  const a = parsePrd(SAMPLE, 'x.md');
  const md = toMarkdown({ title: a.title }, a.items);
  const b = parsePrd(md, 'y.md');
  const strip = (r) => r.items.map(({ line, ...rest }) => rest);
  assert.deepEqual(strip(b), strip(a));
});

test('긴 줄과 # 범벅 줄에도 바로 끝난다 (서버 멈춤 방지)', () => {
  const evil = `# ${' '.repeat(100000)}x${' #'.repeat(50000)}\n## a${' '.repeat(1500)}#\n- [ ] ok`;
  const t0 = Date.now();
  const r = parsePrd(evil, 'e.md');
  assert.ok(Date.now() - t0 < 200);
  assert.equal(r.items.length, 1);
  assert.equal(r.skipped[0].line, 1);
  assert.equal(parsePrd('# 제목 ##\n## 구역 # ', '').title, '제목');
});
