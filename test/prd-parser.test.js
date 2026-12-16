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
- 검토 구역의 체크 칸 없는 줄은 넘김

## 미결 사항 (검토 필요)
- [ ] 서버 비용 상한
- [ ] [검토] 여기 있어도 검토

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

test('표로 쓴 PRD: 번호 칸이 있는 줄은 검토, 미결 구역의 표 줄과 목록 줄은 미결', () => {
  const md = `# 기술 PRD

## 문서 정보

| 항목 | 내용 |
| --- | --- |
| 문서 상태 | 초안 |

## 2. 기술 요구사항

| ID | 우선 | 요구사항 | 근거 | 지금 |
| --- | --- | --- | --- | --- |
| TC-01 | P0 | 저장은 파일 하나에 | 손상 검사 | 있음 |
| TC-02 | P1 | 1 \~ 3번 옮기기, [링크](https://x.y) 포함 | 판 호환 | 없음 |
| 저장 (TC-01) | 확인 | 이건 번호 칸이 아님 | | |

## 6. 미결 사항

| 번호 | 정하실 것 | 고를 수 있는 것 | 제 의견 |
| --- | --- | --- | --- |
| 1 | 저장 시점 | 거점 · 작전 중 | 거점 |

## 확인하지 못한 것

- 윈도우에서 돌려 보지 않음
`;
  const r = parsePrd(md, 'x.md');
  assert.deepEqual(r.items.map((i) => [i.code, i.kind, i.title]), [
    ['TC-01', 'review', '[P0] 저장은 파일 하나에'],
    ['TC-02', 'review', '[P1] 1 ~ 3번 옮기기, 링크 포함'],
    [null, 'pending', '저장 시점'],
    [null, 'pending', '윈도우에서 돌려 보지 않음'],
  ]);
  assert.equal(r.items[0].note, '지금: 있음');
  assert.equal(r.items[2].note, '고를 수 있는 것: 거점 · 작전 중\n제 의견: 거점');
  // 내려받아 다시 읽어도 같은 항목
  const again = parsePrd(toMarkdown({ title: r.title }, r.items), 'y.md');
  assert.deepEqual(again.items.map((i) => [i.code, i.kind, i.title, i.note]), r.items.map((i) => [i.code, i.kind, i.title, i.note]));
});
