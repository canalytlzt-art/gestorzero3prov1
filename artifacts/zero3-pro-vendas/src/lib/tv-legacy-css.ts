/**
 * CSS de compatibilidade para navegadores de TV antigos (Tizen/webOS com Chromium 64–98).
 *
 * O Tailwind v4 gera CSS moderno que esses navegadores descartam por inteiro:
 * - blocos `@layer` (Chrome 99+) → todo o conteúdo do bloco é ignorado (tela sem estilo);
 * - seletores com `:where()`/`:is()` (Chrome 88+) ou pseudo novos (`::file-selector-button`, `:has()`)
 *   numa lista → a regra inteira cai (inclusive o reset `box-sizing` do preflight);
 * - `translate:`/`scale:`/`rotate:` individuais (Chrome 104+) → elementos centralizados saem do lugar.
 *
 * Esta função recebe o CSS já reduzido pelo lightningcss (cores, `inset`, aninhamento) e:
 * 1. desfaz os `@layer` na ordem declarada das camadas, com as regras sem camada por último
 *    (mesma precedência da cascata com camadas);
 * 2. expande `:is()`/`:where()` em seletores simples e separa listas com seletores arriscados;
 * 3. troca `translate/scale/rotate` por `transform`;
 * 4. aplica sempre o bloco de valores iniciais `--tw-*` (que o Tailwind só liga via `@supports`).
 * O arquivo resultante só é carregado quando o navegador não conhece `@layer` (ver index.html).
 */

interface Node {
  /** Texto antes do bloco (seletor ou at-rule). Para instruções (`@layer a,b;`) é a instrução inteira. */
  prelude: string;
  /** Filhos (at-rules agrupadoras), corpo bruto (regras/@font-face/@keyframes) ou null (instrução). */
  children: Node[] | null;
  body: string | null;
}

const GROUPING = /^@(media|supports|layer|container|document|-moz-document)\b/i;

function skipString(css: string, i: number): number {
  const q = css[i];
  i++;
  while (i < css.length && css[i] !== q) {
    if (css[i] === '\\') i++;
    i++;
  }
  return i;
}

/** Índice do `}` que fecha o bloco aberto antes de `start` (respeita strings e comentários). */
function matchBrace(css: string, start: number): number {
  let depth = 1;
  for (let i = start; i < css.length; i++) {
    const c = css[i];
    if (c === '"' || c === "'") i = skipString(css, i);
    else if (c === '/' && css[i + 1] === '*') i = css.indexOf('*/', i + 2) + 1 || css.length;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return css.length;
}

export function parseCss(css: string): Node[] {
  const out: Node[] = [];
  let i = 0;
  let start = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === '"' || c === "'") {
      i = skipString(css, i) + 1;
      continue;
    }
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      // Comentários fora de regras são descartados (o prelúdio recomeça depois deles).
      if (css.slice(start, i).trim() === '') start = end < 0 ? css.length : end + 2;
      i = end < 0 ? css.length : end + 2;
      continue;
    }
    if (c === ';') {
      const stmt = css.slice(start, i).trim();
      if (stmt) out.push({ prelude: stmt, children: null, body: null });
      start = ++i;
      continue;
    }
    if (c === '{') {
      const prelude = css.slice(start, i).trim();
      const end = matchBrace(css, i + 1);
      const inner = css.slice(i + 1, end);
      if (GROUPING.test(prelude)) out.push({ prelude, children: parseCss(inner), body: null });
      else out.push({ prelude, children: null, body: inner });
      start = i = end + 1;
      continue;
    }
    if (c === '}') {
      // Fechamento solto (CSS malformado): ignora.
      start = ++i;
      continue;
    }
    i++;
  }
  const tail = css.slice(start).trim();
  if (tail) out.push({ prelude: tail, children: null, body: null });
  return out;
}

export function serializeCss(nodes: Node[]): string {
  let s = '';
  for (const n of nodes) {
    if (n.children) s += `${n.prelude}{${serializeCss(n.children)}}`;
    else if (n.body !== null) s += `${n.prelude}{${n.body}}`;
    else s += `${n.prelude};`;
  }
  return s;
}

// ------------------------------------------------------------------ seletores

/** Divide por vírgulas de nível zero (fora de parênteses, colchetes e strings). */
export function splitTopLevel(text: string, sep = ','): string[] {
  const parts: string[] = [];
  let depth = 0;
  let last = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") i = skipString(text, i);
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === sep && depth === 0) {
      parts.push(text.slice(last, i));
      last = i + 1;
    }
  }
  parts.push(text.slice(last));
  return parts.map((p) => p.trim()).filter(Boolean);
}

function closeParen(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") i = skipString(text, i);
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return -1;
}

const MAX_EXPANSION = 64;

/** Expande `:is(a,b)`/`:where(a,b)` em seletores sem essas pseudo-classes. null = não foi possível. */
export function expandSelector(selector: string): string[] | null {
  const m = /:(is|where|-webkit-any|matches)\(/i.exec(selector);
  if (!m) return [selector];
  const open = m.index + m[0].length - 1;
  const close = closeParen(selector, open);
  if (close < 0) return null;
  const options = splitTopLevel(selector.slice(open + 1, close));
  const before = selector.slice(0, m.index);
  const after = selector.slice(close + 1);
  const out: string[] = [];
  for (const opt of options) {
    const expanded = expandSelector(`${before}${opt}${after}`);
    if (!expanded) return null;
    out.push(...expanded);
    if (out.length > MAX_EXPANSION) return null;
  }
  return out;
}

/** Seletores que, numa lista, derrubariam a regra inteira em navegadores antigos. */
const RISKY = /::file-selector-button|:has\(|:focus-visible|::marker|:user-(in)?valid|:popover-open|::backdrop|:-moz-|::-moz-|:-ms-|::-ms-|::-webkit-(?!scrollbar|inner-spin|outer-spin|search|calendar|datetime|details|file-upload)|:is\(|:where\(|:dir\(|:modal|:open\b|::details-content|::picker|:state\(/i;

function legacyRules(selectorText: string, body: string): Node[] {
  const list = splitTopLevel(selectorText);
  const expanded: string[] = [];
  for (const sel of list) {
    const e = expandSelector(sel);
    expanded.push(...(e ?? [sel]));
  }
  // Remove duplicatas mantendo a ordem.
  const unique = expanded.filter((s, i) => expanded.indexOf(s) === i);
  if (unique.length > 1 && unique.some((s) => RISKY.test(s))) {
    // Uma regra por seletor (mesma posição na cascata): um seletor desconhecido só derruba a si mesmo.
    return unique.map((s) => ({ prelude: s, children: null, body }));
  }
  return [{ prelude: unique.join(','), children: null, body }];
}

// ------------------------------------------------------------------ declarações

const INDIVIDUAL_TRANSFORM = /^(translate|scale|rotate)$/i;

export function legacyDeclarations(body: string): string {
  if (!/(^|[;{\s])(translate|scale|rotate)\s*:/i.test(body)) return body;
  return splitTopLevel(body, ';')
    .map((decl) => {
      const idx = decl.indexOf(':');
      if (idx < 0) return decl;
      const prop = decl.slice(0, idx).trim();
      if (!INDIVIDUAL_TRANSFORM.test(prop)) return decl;
      let value = decl.slice(idx + 1).trim();
      const important = /!important$/i.test(value);
      if (important) value = value.replace(/\s*!important$/i, '');
      const parts = splitTopLevel(value.replace(/\s+/g, ' '), ' ');
      const fn = prop.toLowerCase();
      let transform: string;
      if (value === 'none') transform = 'none';
      else if (fn === 'rotate') transform = `rotate(${parts[parts.length - 1]})`;
      else if (fn === 'translate') transform = `translate(${parts[0]},${parts[1] ?? '0'})`;
      else transform = `scale(${parts[0]},${parts[1] ?? parts[0]})`;
      return `transform:${transform}${important ? '!important' : ''}`;
    })
    .join(';');
}

// ------------------------------------------------------------------ árvore

function layerName(prelude: string): string | null {
  const m = /^@layer\s*([^{]*)$/i.exec(prelude.trim());
  return m ? m[1].trim() : null;
}

/** Desfaz camadas aninhadas, `@supports` de valores iniciais e converte regras. */
function transformNodes(nodes: Node[]): Node[] {
  const out: Node[] = [];
  for (const n of nodes) {
    if (n.children) {
      const children = transformNodes(n.children);
      if (layerName(n.prelude) !== null) out.push(...children);
      // Valores iniciais do Tailwind (fallback de @property): aplica sempre no CSS legado.
      else if (/^@supports\b/i.test(n.prelude) && /margin-trim|-moz-orient/.test(n.prelude)) out.push(...children);
      else if (children.length) out.push({ ...n, children });
      continue;
    }
    if (n.body === null) {
      if (layerName(n.prelude) === null) out.push(n);
      continue;
    }
    if (n.prelude.startsWith('@')) {
      // @font-face, @keyframes, @property, @page: mantidos (os desconhecidos são ignorados pelo navegador).
      out.push(n);
      continue;
    }
    out.push(...legacyRules(n.prelude, legacyDeclarations(n.body)));
  }
  return out;
}

export function legacyCss(css: string): string {
  const nodes = parseCss(css);
  const head: Node[] = [];
  const order: string[] = [];
  const layered = new Map<string, Node[]>();
  const unlayered: Node[] = [];
  const note = (name: string) => {
    if (!order.includes(name)) order.push(name);
    if (!layered.has(name)) layered.set(name, []);
  };
  for (const n of nodes) {
    const name = layerName(n.prelude);
    if (n.body === null && !n.children && /^@(charset|import)\b/i.test(n.prelude)) head.push(n);
    else if (name !== null && !n.children) splitTopLevel(name).forEach(note);
    else if (name !== null && n.children) {
      const key = name || `__anon${order.length}`;
      note(key);
      layered.get(key)!.push(...n.children);
    } else unlayered.push(n);
  }
  const flat: Node[] = [...head];
  for (const name of order) flat.push(...(layered.get(name) ?? []));
  flat.push(...unlayered);
  return serializeCss(transformNodes(flat));
}
