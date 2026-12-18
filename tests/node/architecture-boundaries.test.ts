import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = resolve(process.cwd(), 'src');
const IMPORT_REGEX =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)/g;

function collectSourceFiles(dir: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }

  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (fullPath.endsWith('.ts') || fullPath.endsWith('.tsx')) {
      results.push(fullPath);
    }
  }
  return results;
}

function extractImports(filePath: string): string[] {
  const content = readFileSync(filePath, 'utf8');
  const imports: string[] = [];
  for (const match of content.matchAll(IMPORT_REGEX)) {
    const specifier = match[1] ?? match[2];
    if (specifier) {
      imports.push(specifier);
    }
  }
  return imports;
}

function toPosix(pathValue: string): string {
  return pathValue.replace(/\\/g, '/');
}

describe('Fronteiras arquiteturais do monolito modular', () => {
  it('mantem src/core isolado de electron, react, node:*, app, modules, infrastructure e adapters', () => {
    const coreFiles = collectSourceFiles(join(SRC_ROOT, 'core'));
    const violations: string[] = [];

    for (const file of coreFiles) {
      const rel = toPosix(relative(SRC_ROOT, file));
      for (const spec of extractImports(file)) {
        const forbidden =
          spec === 'electron' ||
          spec === 'react' ||
          spec.startsWith('react/') ||
          spec.startsWith('node:') ||
          spec.includes('/app/') ||
          spec.includes('/modules/') ||
          spec.includes('/infrastructure/') ||
          spec.includes('/adapters/');
        if (forbidden) {
          violations.push(`${rel} -> ${spec}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('impede src/adapters de importar react, app ou modules', () => {
    const adapterFiles = collectSourceFiles(join(SRC_ROOT, 'adapters'));
    const violations: string[] = [];

    for (const file of adapterFiles) {
      const rel = toPosix(relative(SRC_ROOT, file));
      for (const spec of extractImports(file)) {
        const forbidden =
          spec === 'react' ||
          spec.startsWith('react/') ||
          spec.includes('/app/') ||
          spec.includes('/modules/');
        if (forbidden) {
          violations.push(`${rel} -> ${spec}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('impede src/app e src/modules de importar node:*, electron, infrastructure ou adapters', () => {
    const uiFiles = [
      ...collectSourceFiles(join(SRC_ROOT, 'app')),
      ...collectSourceFiles(join(SRC_ROOT, 'modules')),
    ];
    const violations: string[] = [];

    for (const file of uiFiles) {
      const rel = toPosix(relative(SRC_ROOT, file));
      for (const spec of extractImports(file)) {
        const forbidden =
          spec === 'electron' ||
          spec.startsWith('node:') ||
          spec.includes('/infrastructure/') ||
          spec.includes('/adapters/');
        if (forbidden) {
          violations.push(`${rel} -> ${spec}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
