// 하얀감염_요구사항_목록.md 의 표를 읽어 앱이 가져올 items.json 을 만든다.
// 실행: node prd-checklist/build-items.js
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '하얀감염_요구사항_목록.md');
const OUT = path.join(__dirname, 'items.json');
const TAGS = ['서버 PRD', '기술 PRD', 'ASSET', 'DB 정의서', '불일치'];

const items = [];
let tag = null;
for (const line of fs.readFileSync(SRC, 'utf8').split(/\r?\n/)) {
  const h = line.match(/^## (.+?) \(\d+\)$/);
  if (h) {
    tag = TAGS.includes(h[1]) ? h[1] : null;
    continue;
  }
  if (!tag || !line.startsWith('| ')) continue;
  const cells = line.split('|').slice(1, -1).map((c) => c.trim());
  const code = cells[0];
  if (!/^[A-Z]{2}-\d{2}$/.test(code)) continue; // 머리줄·구분줄 건너뜀
  const text = tag === '불일치' ? `[${cells[1]}] ${cells[2]}` : cells[1];
  items.push({ tag, code, title: `${code} ${text}`.replace(/`/g, '') });
}

const counts = Object.fromEntries(TAGS.map((t) => [t, items.filter((i) => i.tag === t).length]));
const tooLong = items.filter((i) => i.title.length > 200).map((i) => i.code);
if (tooLong.length) throw new Error(`200자 넘는 항목: ${tooLong.join(', ')}`);

fs.writeFileSync(OUT, JSON.stringify({ source: path.basename(SRC), counts, items }, null, 2) + '\n');
console.log(`items.json: ${items.length}개`, counts);
