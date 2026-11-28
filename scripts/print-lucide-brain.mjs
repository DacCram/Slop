import fs from 'fs';
const txt = fs.readFileSync('node_modules/lucide-react/dist/cjs/lucide-react.js', 'utf8');
const idx = txt.indexOf('createLucideIcon("Brain"');
console.log(txt.slice(idx, idx + 800));
