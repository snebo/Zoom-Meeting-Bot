// Copies the page to dist/ and writes the API address from the API_URL variable.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

const apiUrl = (process.env.API_URL || '').replace(/\/+$/, '');
if (!apiUrl) console.warn('API_URL is not set: the page will say that no server is connected.');

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
for (const file of ['index.html', 'styles.css', 'app.js', 'font.woff2', 'font-LICENSE.txt']) {
    cpSync(file, `dist/${file}`);
}
writeFileSync('dist/config.js', `window.API_URL = ${JSON.stringify(apiUrl)};\n`);
console.log(`Built dist/ for ${apiUrl || 'no server'}`);
