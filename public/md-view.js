// 원본 md 문서를 화면에 그린다 (제목 · 문단 · 목록 · 표 · 인용 · 코드 · 그림 · 링크).
// innerHTML 을 쓰지 않고 요소를 하나씩 만들어서, 문서 안의 글이 코드로 실행될 일이 없다.
// 그림은 zip 으로 함께 올린 것만 보인다 (바깥 주소의 그림은 불러오지 않는다).
(function () {
  function h(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k !== null && k !== undefined) e.append(k);
    return e;
  }

  function cleanPath(p) {
    if (!p || p.includes('\\') || p.includes('\0')) return null;
    const parts = [];
    for (const s of (p.startsWith('/') ? p.slice(1) : p).split('/')) {
      if (s === '' || s === '.') continue;
      if (s === '..') return null;
      parts.push(s);
    }
    return parts.length ? parts.join('/') : null;
  }

  // 한 줄 안의 꾸밈: ![그림](주소) [링크](주소) **굵게** `코드` \이스케이프
  function inline(text, ctx) {
    const out = [];
    let buf = '';
    const flush = () => { if (buf) { out.push(document.createTextNode(buf)); buf = ''; } };
    let i = 0;
    while (i < text.length) {
      const c = text[i];
      if (c === '\\' && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!|~>]/.test(text[i + 1])) {
        buf += text[i + 1]; i += 2; continue;
      }
      if (c === '`') {
        const end = text.indexOf('`', i + 1);
        if (end > i) { flush(); out.push(h('code', null, text.slice(i + 1, end))); i = end + 1; continue; }
      }
      if (c === '*' && text[i + 1] === '*') {
        const end = text.indexOf('**', i + 2);
        if (end > i + 2) { flush(); out.push(h('strong', null, ...inline(text.slice(i + 2, end), ctx))); i = end + 2; continue; }
      }
      const isImg = c === '!' && text[i + 1] === '[';
      if (c === '[' || isImg) {
        const start = isImg ? i + 1 : i;
        const close = text.indexOf('](', start);
        const end = close < 0 ? -1 : text.indexOf(')', close + 2);
        if (close > start && end > close) {
          const label = text.slice(start + 1, close);
          let src = text.slice(close + 2, end).trim();
          if (src.startsWith('<')) src = src.slice(1, src.indexOf('>') > 0 ? src.indexOf('>') : undefined);
          else if (src.search(/\s+["']/) >= 0) src = src.slice(0, src.search(/\s+["']/)); // "제목" 떼기
          flush();
          out.push(isImg ? image(label, src, ctx) : link(label, src, ctx));
          i = end + 1;
          continue;
        }
      }
      buf += c;
      i += 1;
    }
    flush();
    return out;
  }

  function image(alt, src, ctx) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(src)) {
      return h('span', 'md-missing', `[그림: ${alt || src} — 바깥 주소의 그림은 보이지 않습니다]`);
    }
    let p = src;
    try { p = decodeURIComponent(src).trim(); } catch { /* 그대로 */ }
    p = cleanPath(p);
    if (!p) return h('span', 'md-missing', `[그림: ${alt || src}]`);
    const url = `/api/docs/${ctx.docId}/files/${p.split('/').map(encodeURIComponent).join('/')}`;
    const img = h('img');
    img.src = url;
    img.alt = alt || p;
    img.loading = 'lazy';
    img.addEventListener('error', () => {
      img.replaceWith(h('span', 'md-missing', `[그림 없음: ${p} — zip 에 함께 넣어 올려 주세요]`));
    });
    const a = h('a', 'md-img', img);
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    return a;
  }

  function link(label, href, ctx) {
    if (!/^https?:\/\//i.test(href)) return h('span', null, ...inline(label, ctx));
    const a = h('a', null, ...inline(label, ctx));
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }

  function cells(line) {
    let t = line.trim();
    if (t.startsWith('|')) t = t.slice(1);
    if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
    const out = [];
    let cur = '';
    for (let i = 0; i < t.length; i += 1) {
      if (t[i] === '\\' && t[i + 1] === '|') { cur += '\\|'; i += 1; continue; }
      if (t[i] === '|') { out.push(cur.trim()); cur = ''; continue; }
      cur += t[i];
    }
    out.push(cur.trim());
    return out;
  }
  const isSep = (cs) => cs.length > 0 && cs.every((c) => /^:?-{3,}:?$/.test(c.replace(/\s/g, '')));

  function render(md, ctx) {
    const root = h('div', 'md');
    const lines = String(md || '').replace(/^﻿/, '').split(/\r?\n/);
    let i = 0;
    let para = [];
    const endPara = () => {
      if (para.length) { root.append(h('p', null, ...inline(para.join(' '), ctx))); para = []; }
    };
    while (i < lines.length) {
      const line = lines[i];
      if (line.length > 4000) { endPara(); i += 1; continue; }
      const t = line.trim();
      if (!t) { endPara(); i += 1; continue; }
      if (/^(```|~~~)/.test(t)) {
        endPara();
        const fence = t.slice(0, 3);
        const code = [];
        i += 1;
        while (i < lines.length && !lines[i].trim().startsWith(fence)) code.push(lines[i++]);
        i += 1;
        root.append(h('pre', null, h('code', null, code.join('\n'))));
        continue;
      }
      let level = 0;
      while (level < t.length && t[level] === '#') level += 1;
      if (level >= 1 && level <= 6 && /\s/.test(t[level] || '')) {
        endPara();
        root.append(h(`h${Math.min(level + 1, 6)}`, null, ...inline(t.slice(level).trim().replace(/\s#+$/, ''), ctx)));
        i += 1;
        continue;
      }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(t.replace(/\s/g, ''))) { endPara(); root.append(h('hr')); i += 1; continue; }
      if (t.startsWith('|')) {
        endPara();
        const rows = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]));
        const table = h('table');
        let body = rows;
        if (rows.length > 1 && isSep(rows[1])) {
          table.append(h('thead', null, h('tr', null, ...rows[0].map((c) => h('th', null, ...inline(c, ctx))))));
          body = rows.slice(2);
        }
        table.append(h('tbody', null, ...body.map((r) => h('tr', null, ...r.map((c) => h('td', null, ...inline(c, ctx)))))));
        root.append(h('div', 'md-table', table));
        continue;
      }
      if (t.startsWith('>')) {
        endPara();
        const q = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) q.push(lines[i++].trim().replace(/^>\s?/, ''));
        root.append(h('blockquote', null, render(q.join('\n'), ctx)));
        continue;
      }
      const li = t.match(/^([-*+]|\d{1,3}[.)])\s+(.*)$/);
      if (li) {
        endPara();
        const ordered = /\d/.test(li[1][0]);
        const list = h(ordered ? 'ol' : 'ul');
        while (i < lines.length) {
          const m = lines[i].trim().match(/^([-*+]|\d{1,3}[.)])\s+(.*)$/);
          if (!m || /\d/.test(m[1][0]) !== ordered) break;
          const box = m[2].match(/^\[( |x|X)\]\s+(.*)$/);
          const item = h('li', box ? 'md-task' : null);
          if (box) {
            const cb = h('input');
            cb.type = 'checkbox';
            cb.checked = box[1] !== ' ';
            cb.disabled = true;
            item.append(cb, ' ', ...inline(box[2], ctx));
          } else item.append(...inline(m[2], ctx));
          list.append(item);
          i += 1;
        }
        root.append(list);
        continue;
      }
      para.push(t);
      i += 1;
    }
    endPara();
    return root;
  }

  window.renderMarkdown = render;
}());
