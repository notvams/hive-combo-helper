// node build.mjs  ->  index.html, one file that runs anywhere, even by double-clicking.
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('./src/' + f, import.meta.url), 'utf8');
const made = {};
const parts = ['data', 'scan', 'plan', 'overlay', 'ui'].map(name => {
  const names = [];
  const code = read(name + '.js')
    .replace(/^import \{([^}]*)\} from '\.\/(\w+)\.js';$/gm, (_, list, from) => {
      for (const n of list.split(',').map(x => x.trim())) if (!made[from].includes(n)) throw Error(`${name}.js imports ${n}, which ${from}.js does not export on its own line`);
      return `const {${list}} = ${from};`;
    })
    .replace(/^export (const|function\*?|class) (\w+)/gm, (_, kind, id) => { names.push(id); return `${kind} ${id}`; });
  if (/^(import|export) /m.test(code)) throw Error('Unhandled import or export in ' + name);
  made[name] = names;
  return `const ${name} = (() => {\n${code}\nreturn { ${names.join(', ')} };\n})();`;
});
const html = read('page.html').replace('/*STYLE*/', () => read('style.css')).replace('/*SCRIPT*/', () => `'use strict';\n${parts.join('\n')}`.replace(/<\/script/g, '<\\/script'));
fs.writeFileSync(new URL('./index.html', import.meta.url), html);
console.log('index.html', Math.round(html.length / 1024) + ' KB');
