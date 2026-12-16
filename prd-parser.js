// 규격 PRD 문서(.md)를 읽어 검토 항목으로 바꾸는 규칙. (입력 → 규칙 → 출력)
// 규칙 전체는 docs/PRD_체크리스트_규격.md 에 사람 말로 적어 두었다. 둘이 같아야 한다.
//
// 입력: 마크다운 글
// 출력: { title, items: [{ line, code, title, kind, is_done, section, note }], skipped, counts }
//   kind 는 'review'(검토할 것) 또는 'pending'(미결 · 검토 필요)

const MAX_TITLE = 200; // 항목 한 줄 최대 글자
const MAX_NOTE = 1000; // 주석 최대 글자
const MAX_DOC_TITLE = 100;
const MAX_ITEMS = 500;

// 구역 이름에 이 말이 들어 있으면 그 아래 항목은 미결
const PENDING_WORDS = ['미결', '검토 필요', '검토필요', '정할 것', '정할것', '결정할 것', '결정 필요',
  '확인하지 못한', '확인 못 한', '확인 못한'];

// 표에서 항목 내용으로 쓸 칸 (머리줄 이름, 앞의 것이 먼저)
const TITLE_HEADERS = ['요구사항', '할 일', '정하실 것', '정할 것', '내용', '확인할 것', '항목', '질문'];
// 표에서 주석으로 옮길 칸
const NOTE_HEADERS = ['지금', '상태', '고를 수 있는 것', '제 의견', '의견'];
const PRIORITY_HEADERS = ['우선', '우선순위'];
const CODE_ONLY_RE = /^[A-Za-z]{1,6}-\d{1,4}$/; // 칸 하나가 통째로 번호 (예: TC-01)
const PLAIN_BULLET_RE = /^\s*(?:[-*+]|\d{1,3}[.)])\s+(.*)$/; // 체크 칸 없는 목록 줄

const CODE_RE = /^([A-Za-z]{1,6}-\d{1,4})\s+/; // 맨 앞의 번호 (예: SV-01)
const ITEM_RE = /^\s*[-*+]\s+\[( |x|X)\]\s+(.*)$/; // - [ ] 내용 / - [x] 내용
const NOTE_RE = /^\s*>\s?(.*)$/; // 항목 바로 아래 > 주석
const KIND_MARK_RE = /^\[(미결|검토)\]\s*/; // 항목 앞에 직접 붙인 종류
const MAX_LINE = 2000; // 이보다 긴 줄은 읽지 않는다 (긴 줄로 서버를 멈추게 하는 것을 막음)

// 제목 줄(# ~ ######)을 정규식 되짚기 없이 읽는다. 아니면 null.
function heading(raw) {
  let level = 0;
  while (level < raw.length && raw[level] === '#') level += 1;
  if (level < 1 || level > 6 || !/\s/.test(raw[level] || '')) return null;
  let text = raw.slice(level).trim();
  let end = text.length;
  while (end > 0 && text[end - 1] === '#') end -= 1; // 끝의 닫는 # 들
  if (end < text.length && (end === 0 || /\s/.test(text[end - 1]))) text = text.slice(0, end).trimEnd();
  return text ? { level, text } : null;
}

function sectionKind(name) {
  return PENDING_WORDS.some((w) => name.includes(w)) ? 'pending' : 'review';
}

// 마크다운 글자 꾸밈을 걷어 낸 보통 글 (\~ → ~, [글](주소) → 글, **굵게** → 굵게, `코드` → 코드)
function plain(t) {
  return t
    .replace(/\\([\\`*_{}\[\]()#+\-.!|~>])/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .trim();
}

// 표 한 줄을 칸으로 나눈다. \| 는 칸 나눔이 아님.
function tableCells(raw) {
  let t = raw.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < t.length; i += 1) {
    if (t[i] === '\\' && t[i + 1] === '|') { cur += '|'; i += 1; continue; }
    if (t[i] === '|') { cells.push(cur.trim()); cur = ''; continue; }
    cur += t[i];
  }
  cells.push(cur.trim());
  return cells;
}

function isSeparator(cells) {
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c.replace(/\s/g, '')));
}

function findCol(header, names) {
  for (const n of names) {
    const i = header.findIndex((h) => h.replace(/\s/g, '') === n.replace(/\s/g, ''));
    if (i >= 0) return i;
  }
  return -1;
}

function itemKey(item) {
  return item.code || item.title;
}

function parsePrd(text, fileName = '') {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/);
  let title = null;
  let section = null;
  let kindHere = 'review';
  let last = null; // 주석이 붙을 수 있는 바로 앞 항목
  let inFence = false;
  const items = [];
  const skipped = [];
  const seen = new Set();
  let table = null; // { header, sawSeparator }

  // 항목 하나를 넣는다. 넣었으면 그 항목, 아니면 null.
  function add(line, fields) {
    const item = { line, code: null, is_done: false, section, note: null, ...fields };
    if (!item.title) { skipped.push({ line, reason: '내용이 비어 있음' }); return null; }
    if (item.title.length > MAX_TITLE) { skipped.push({ line, reason: `${MAX_TITLE}자를 넘음` }); return null; }
    if (item.note && item.note.length > MAX_NOTE) {
      skipped.push({ line, reason: `주석이 ${MAX_NOTE}자를 넘어 뒷부분을 뺌` });
      item.note = item.note.slice(0, MAX_NOTE);
    }
    const key = itemKey(item);
    if (seen.has(key)) { skipped.push({ line, reason: `같은 항목이 두 번 나옴 (${key})` }); return null; }
    if (items.length >= MAX_ITEMS) { skipped.push({ line, reason: `한 문서에 ${MAX_ITEMS}개까지` }); return null; }
    seen.add(key);
    items.push(item);
    return item;
  }

  // 표의 한 줄 → 항목 (규칙 표 4 · 5번)
  function tableRow(line, cells) {
    const { header } = table;
    const first = plain(cells[0] || '');
    const isCode = CODE_ONLY_RE.test(first);
    if (!isCode && kindHere !== 'pending') return; // 번호 없는 표 줄은 미결 구역에서만 항목
    let col = findCol(header, TITLE_HEADERS);
    if (col < 0) col = isCode || /^\d+$/.test(first) ? 1 : 0;
    let title = plain(cells[col] || '');
    const pc = findCol(header, PRIORITY_HEADERS);
    const pri = pc >= 0 ? plain(cells[pc] || '') : '';
    if (/^P\d$/i.test(pri)) title = `[${pri.toUpperCase()}] ${title}`;
    const notes = [];
    for (const n of NOTE_HEADERS) {
      const c = findCol(header, [n]);
      const v = c >= 0 && c !== col ? plain(cells[c] || '') : '';
      if (v) notes.push(`${header[c]}: ${v}`);
    }
    add(line, { code: isCode ? first.toUpperCase() : null, title, kind: kindHere, note: notes.join('\n') || null });
  }

  lines.forEach((raw, i) => {
    const line = i + 1;
    if (/^\s*(```|~~~)/.test(raw)) { inFence = !inFence; last = null; return; }
    if (inFence) return;

    if (raw.length > MAX_LINE) {
      skipped.push({ line, reason: `한 줄이 ${MAX_LINE}자를 넘어 읽지 않음` });
      last = null;
      return;
    }
    if (raw.trim().startsWith('|')) {
      last = null;
      const cells = tableCells(raw);
      if (!table) { table = { header: cells.map(plain), sawSeparator: false }; return; }
      if (!table.sawSeparator && isSeparator(cells)) { table.sawSeparator = true; return; }
      if (table.sawSeparator) tableRow(line, cells);
      return;
    }
    table = null;

    let m;
    const h = heading(raw);
    if (h && h.level === 1) {
      if (!title) title = h.text;
      last = null;
      return;
    }
    if (h) {
      section = h.text.slice(0, 100);
      kindHere = sectionKind(section);
      last = null;
      return;
    }
    if ((m = raw.match(ITEM_RE))) {
      last = null;
      let content = m[2].trim();
      let kind = kindHere;
      const mk = content.match(KIND_MARK_RE);
      if (mk) {
        kind = mk[1] === '미결' ? 'pending' : 'review';
        content = content.slice(mk[0].length);
      }
      let code = null;
      const mc = content.match(CODE_RE);
      if (mc) {
        code = mc[1].toUpperCase();
        content = content.slice(mc[0].length);
      }
      last = add(line, { code, title: content.trim(), kind, is_done: m[1] !== ' ' });
      return;
    }
    // 미결 구역의 체크 칸 없는 목록 줄도 미결 항목 (규칙 표 6번)
    if (kindHere === 'pending' && (m = raw.match(PLAIN_BULLET_RE))) {
      const body = plain(m[1]);
      if (/^\[( |x|X)?\]$/.test(body)) { last = null; return skipped.push({ line, reason: '내용이 비어 있음' }); }
      last = add(line, { title: body, kind: 'pending' });
      return;
    }
    if (last && (m = raw.match(NOTE_RE))) {
      const add = m[1].trim();
      const note = last.note ? `${last.note}\n${add}` : add;
      if (note.length > MAX_NOTE) {
        skipped.push({ line, reason: `주석이 ${MAX_NOTE}자를 넘어 뒷부분을 뺌` });
        last.note = note.slice(0, MAX_NOTE);
        last = null;
      } else {
        last.note = note || null;
      }
      return;
    }
    last = null; // 빈 줄이나 설명 글이 끼면 주석은 거기서 끝
  });

  const fallback = String(fileName).replace(/\.(md|markdown|txt)$/i, '').trim();
  const docTitle = (title || fallback || '이름 없는 문서').slice(0, MAX_DOC_TITLE);
  const counts = {
    review: items.filter((x) => x.kind === 'review').length,
    pending: items.filter((x) => x.kind === 'pending').length,
    done: items.filter((x) => x.is_done).length,
    notes: items.filter((x) => x.note).length,
  };
  return { title: docTitle, items, skipped, counts };
}

// 앱에 있는 항목을 다시 규격 md 로 적는다 (내려받기). 다시 올려도 같은 결과가 나오게.
function toMarkdown(doc, rows) {
  const out = [`# ${doc.title}`, ''];
  const groups = new Map();
  for (const r of rows) {
    const name = r.section || (r.kind === 'pending' ? '미결 사항 (검토 필요)' : '검토할 것');
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(r);
  }
  for (const [name, list] of groups) {
    out.push(`## ${name}`, '');
    const implied = sectionKind(name);
    for (const r of list) {
      const mark = r.kind === implied ? '' : (r.kind === 'pending' ? '[미결] ' : '[검토] ');
      out.push(`- [${r.is_done ? 'x' : ' '}] ${mark}${r.code ? `${r.code} ` : ''}${r.title}`);
      if (r.note) for (const n of r.note.split('\n')) out.push(`  > ${n}`);
    }
    out.push('');
  }
  return out.join('\n');
}

module.exports = { parsePrd, toMarkdown, itemKey, MAX_NOTE, MAX_TITLE };
