// Server statis yang meniru Vercel: menerapkan `headers` & `rewrites` dari vercel.json proyek.
// node static-server.mjs <dist-dir> <vercel.json> <port>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const [distArg, vercelPath, portArg] = process.argv.slice(2);
const distDir = path.resolve(distArg);
const config = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));
const toRegex = (source) => new RegExp(`^${source.replace(/\./g, (m, offset, text) => (text[offset - 1] === '\\' || text[offset + 1] === '*' ? m : '\\.'))}$`);
const headerRules = (config.headers || []).map((rule) => ({ regex: toRegex(rule.source), headers: rule.headers }));
const rewriteRules = (config.rewrites || []).map((rule) => ({ regex: new RegExp(`^${rule.source}$`), destination: rule.destination }));

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

http
  .createServer((request, response) => {
    let urlPath = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    let filePath = path.join(distDir, urlPath === '/' ? 'index.html' : urlPath);
    if (!path.resolve(filePath).startsWith(distDir)) {
      response.writeHead(403).end();
      return;
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      const rewrite = rewriteRules.find((rule) => rule.regex.test(urlPath));
      if (!rewrite) {
        response.writeHead(404, { 'Content-Type': 'text/plain' }).end('404');
        return;
      }
      filePath = path.join(distDir, rewrite.destination);
    }
    const headers = { 'Content-Type': TYPES[path.extname(filePath)] || 'application/octet-stream' };
    for (const rule of headerRules) {
      if (rule.regex.test(urlPath)) for (const header of rule.headers) headers[header.key] = header.value;
    }
    response.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(response);
  })
  .listen(Number(portArg), '127.0.0.1', () => console.log(`static server (vercel.json headers) on http://127.0.0.1:${portArg}`));
