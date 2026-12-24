// 시험 실행: 시험 파일마다 빈 가짜 데이터베이스로 서버를 새로 띄우고 돌린다.
// 필요한 것: Node 20 이상, Playwright와 Chromium (npm i -D playwright && npx playwright install chromium)
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const files = ['site.test.cjs', 'gate.test.cjs', 'recover.test.cjs', 'ritual.test.cjs', 'log.test.cjs'];
const up = async () => { for (let i = 0; i < 50; i++) { try { await fetch('http://localhost:8124/'); return; } catch { await new Promise((r) => setTimeout(r, 200)); } } throw new Error('dev server did not start'); };

let failed = 0;
for (const f of files) {
  const server = spawn(process.execPath, [path.join(dir, 'devserver.mjs')], { stdio: 'ignore' });
  try {
    await up();
    const code = await new Promise((r) => spawn(process.execPath, [path.join(dir, f)], { stdio: 'inherit' }).on('exit', r));
    if (code !== 0) failed++;
  } finally {
    server.kill();
    await new Promise((r) => server.on('exit', r));
  }
}
console.log(failed ? `\n${failed} test file(s) failed` : '\nall test files passed');
process.exit(failed ? 1 : 0);
