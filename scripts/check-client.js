'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('public/index.html', 'utf8');
const scripts = [...html.matchAll(/<script>\\s*([\\s\\S]*?)<\\/script>/g)];
if (!scripts.length) throw new Error('No inline client script found in public/index.html');
new vm.Script(scripts[scripts.length - 1][1], { filename: 'public/index.html inline script' });
console.log('Browser client syntax: OK');
