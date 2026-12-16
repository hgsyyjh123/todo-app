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
const PENDING_WORDS = ['미결', '검토 필요', '검토필요', '정할 것', '정할것', '결정할 것', '결정 필요'];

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

  lines.forEach((raw, i) => {
    const line = i + 1;
    if (/^\s*(```|~~~)/.test(raw)) { inFence = !inFence; last = null; return; }
    if (inFence) return;

    if (raw.length > MAX_LINE) {
      skipped.push({ line, reason: `한 줄이 ${MAX_LINE}자를 넘어 읽지 않음` });
      last = null;
      return;
    }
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
      content = content.trim();
      if (!content) return skipped.push({ line, reason: '내용이 비어 있음' });
      if (content.length > MAX_TITLE) return skipped.push({ line, reason: `${MAX_TITLE}자를 넘음` });
      const item = { line, code, title: content, kind, is_done: m[1] !== ' ', section, note: null };
      const key = itemKey(item);
      if (seen.has(key)) return skipped.push({ line, reason: `같은 항목이 두 번 나옴 (${key})` });
      if (items.length >= MAX_ITEMS) return skipped.push({ line, reason: `한 문서에 ${MAX_ITEMS}개까지` });
      seen.add(key);
      items.push(item);
      last = item;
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
