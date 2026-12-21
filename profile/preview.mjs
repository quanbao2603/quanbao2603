// Local preview at GitHub README width, dark + light side by side.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { layoutHtml } from './render.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const cfg = JSON.parse(await readFile(path.join(__dirname, 'config.json'), 'utf8'));

const page = `<!doctype html><html><head><meta charset="utf-8"><title>Profile cards preview</title>
<style>body{margin:0;font-family:monospace}.wrap{display:flex;min-height:100vh}
section{flex:1;padding:28px;box-sizing:border-box}.dark{background:#0d1117;color:#e6edf3}.light{background:#ffffff;color:#1f2328}
.inner{max-width:900px;margin:0 auto}p{margin:10px 0}img{vertical-align:top}h2{font-size:14px;opacity:.6}</style></head>
<body><div class="wrap">
<section class="dark"><div class="inner"><h2>GitHub dark</h2>${layoutHtml('dark', cfg)}</div></section>
<section class="light"><div class="inner"><h2>GitHub light</h2>${layoutHtml('light', cfg)}</div></section>
</div></body></html>`;

http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, 'http://localhost');
        if (url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page); }
        const file = path.normalize(path.join(ROOT, url.pathname));
        if (!file.startsWith(path.join(__dirname, 'cards'))) { res.writeHead(404); return res.end('not found'); }
        const svg = await readFile(file);
        res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(svg);
    } catch { res.writeHead(404); res.end('not found - run `npm run render` first'); }
}).listen(4173, () => console.log('Preview: http://localhost:4173  (Ctrl+C to stop)'));