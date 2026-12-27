// Copies the page to dist/ and writes the API address from the API_URL variable.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

const apiUrl = (process.env.API_URL || '').replace(/\/+$/, '');
if (!apiUrl) throw new Error('Set API_URL to the address of the demo API, e.g. https://name.onrender.com');

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
for (const file of ['index.html', 'styles.css', 'app.js', 'font.woff2', 'font-LICENSE.txt']) {
    cpSync(file, `dist/${file}`);
}
writeFileSync('dist/config.js', `window.API_URL = ${JSON.stringify(apiUrl)};\n`);
console.log(`Built dist/ for ${apiUrl}`);
