import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// rolldown is the bundler vite needs to run vitest (ADR-009); its parser reads TypeScript, so no package is added for this test.
import { parseAst } from 'rolldown/parseAst';
import { describe, expect, it } from 'vitest';

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const engineDir = path.join(srcDir, 'engine');

type AstNode = { type: string; [key: string]: unknown };

const isNode = (v: unknown): v is AstNode => typeof v === 'object' && v !== null && typeof (v as AstNode).type === 'string';

/** The text of a plain string, or of a template with no ${…}; otherwise undefined. */
function plainString(node: unknown): string | undefined {
  if (!isNode(node)) return undefined;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && (node.expressions as unknown[]).length === 0) {
    return ((node.quasis as { value: { cooked: string } }[])[0])?.value.cooked;
  }
  return undefined;
}

/** Every module an engine file asks for that is not allowed: a local file outside src/engine/, or a target that cannot be known. */
function importsLeavingEngine(file: string, source: string): string[] {
  const bad: string[] = [];
  const check = (spec: string) => {
    let target: string;
    if (spec.startsWith('file:')) target = fileURLToPath(spec);
    else if (spec.startsWith('.') || path.isAbsolute(spec)) target = path.resolve(path.dirname(file), spec);
    else return; // a package or a node: built-in
    const rel = path.relative(engineDir, target);
    if (rel.startsWith('..') || path.isAbsolute(rel)) bad.push(spec);
  };
  // import(x) and require(x): the target must be a plain string, or it cannot be checked.
  const checkCall = (arg: unknown, what: string) => {
    const spec = plainString(arg);
    if (spec === undefined) bad.push(`${what} with a target that is not a plain string`);
    else check(spec);
  };

  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!isNode(node)) return;
    switch (node.type) {
      case 'ImportDeclaration':
      case 'ExportNamedDeclaration':
      case 'ExportAllDeclaration':
      case 'TSImportType': {
        const spec = plainString(node.source);
        if (spec !== undefined) check(spec);
        break;
      }
      case 'ImportExpression':
        checkCall(node.source, 'import()');
        break;
      case 'TSExternalModuleReference':
        checkCall(node.expression, 'import = require()');
        break;
      case 'CallExpression': {
        const callee = node.callee;
        if (isNode(callee) && callee.type === 'Identifier' && callee.name === 'require') checkCall((node.arguments as unknown[])[0], 'require()');
        break;
      }
    }
    for (const [key, value] of Object.entries(node)) if (key !== 'type') visit(value);
  };
  visit(parseAst(source, { lang: 'ts' }, file));
  return bad;
}

function tsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith('.ts'))
    .map((e) => path.join(e.parentPath, e.name));
}

describe('ARC-03 engine boundary (ADR-017)', () => {
  it('no file under src/engine/ imports from outside it', () => {
    const found = tsFiles(engineDir).flatMap((file) =>
      importsLeavingEngine(file, readFileSync(file, 'utf8')).map((spec) => `${path.relative(srcDir, file)}: ${spec}`),
    );
    expect(found).toEqual([]);
  });

  it('finds imports of the tender idea, the settings and the log, in every import form', () => {
    const file = path.join(engineDir, 'posts', 'posts.ts');
    const configUrl = new URL('file:///' + path.join(srcDir, 'config.ts').replaceAll('\\', '/')).href;
    const source = [
      "import { selectTenders } from '../../tenders/content/select.ts';",
      "import type { Config } from '../../config.ts';",
      "export { createLogger } from '../../log.ts';",
      "export * from '../../tenders/site/client.ts';",
      "import '../../tenders/site/contract.ts';",
      "const a = await import('../../tenders/render/render.ts');",
      "const b = await import(/* why */ '../../config.ts');",
      'const c = await import(`../../log.ts`);',
      `const d = await import('${configUrl}');`,
      "type E = typeof import('../../tenders/content/captions.ts');",
      "const f = require('../../config.ts');",
    ].join('\n');
    expect(importsLeavingEngine(file, source)).toEqual([
      '../../tenders/content/select.ts',
      '../../config.ts',
      '../../log.ts',
      '../../tenders/site/client.ts',
      '../../tenders/site/contract.ts',
      '../../tenders/render/render.ts',
      '../../config.ts',
      '../../log.ts',
      configUrl,
      '../../tenders/content/captions.ts',
      '../../config.ts',
    ]);
  });

  it('refuses an import() or require() whose target cannot be known', () => {
    const file = path.join(engineDir, 'posts', 'posts.ts');
    const source = [
      "const p = '../../config.ts';",
      'const a = await import(p);',
      'const b = await import(`../../${p}`);',
      'const c = require(p);',
    ].join('\n');
    expect(importsLeavingEngine(file, source)).toEqual([
      'import() with a target that is not a plain string',
      'import() with a target that is not a plain string',
      'require() with a target that is not a plain string',
    ]);
  });

  it('allows packages, node built-ins and other engine files', () => {
    const file = path.join(engineDir, 'board', 'server.ts');
    const source = [
      "import Fastify from 'fastify';",
      "import path from 'node:path';",
      "import { approve } from '../posts/posts.ts';",
      "export { page } from './pages.ts';",
      "const t = await import('../publish/telegram.ts');",
    ].join('\n');
    expect(importsLeavingEngine(file, source)).toEqual([]);
  });
});
