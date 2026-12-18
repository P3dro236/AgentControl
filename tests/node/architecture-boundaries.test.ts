import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = resolve(process.cwd(), 'src');
const NODE_BUILTINS = new Set([
  ...builtinModules,
  ...builtinModules.map((mod) =>
    mod.startsWith('node:') ? mod.slice(5) : `node:${mod}`,
  ),
]);

const IMPORT_REGEX =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g;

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

function toPosix(pathValue: string): string {
  return pathValue.replace(/\\/g, '/');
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

function isNodeBuiltin(spec: string): boolean {
  return spec.startsWith('node:') || NODE_BUILTINS.has(spec);
}

function resolveSrcTarget(filePath: string, spec: string): string | null {
  if (!spec.startsWith('.')) {
    return null;
  }
  const abs = resolve(dirname(filePath), spec);
  const rel = toPosix(relative(SRC_ROOT, abs));
  return rel.startsWith('..') ? null : rel;
}

function findViolations(
  files: readonly string[],
  predicate: (spec: string, resolvedSrc: string | null) => boolean,
): string[] {
  const violations: string[] = [];
  for (const file of files) {
    const rel = toPosix(relative(SRC_ROOT, file));
    for (const spec of extractImports(file)) {
      const target = resolveSrcTarget(file, spec);
      if (predicate(spec, target)) {
        violations.push(`${rel} -> ${spec}`);
      }
    }
  }
  return violations;
}

function isUnder(target: string | null, prefix: string): boolean {
  return target === prefix || Boolean(target?.startsWith(`${prefix}/`));
}

describe('Fronteiras arquiteturais do monolito modular', () => {
  it('mantem src/core isolado de runtime, UI, infraestrutura, adaptadores e shared/ipc', () => {
    const violations = findViolations(
      collectSourceFiles(join(SRC_ROOT, 'core')),
      (spec, target) =>
        spec === 'electron' ||
        spec === 'react' ||
        spec.startsWith('react/') ||
        isNodeBuiltin(spec) ||
        isUnder(target, 'app') ||
        isUnder(target, 'modules') ||
        isUnder(target, 'infrastructure') ||
        isUnder(target, 'adapters') ||
        isUnder(target, 'main') ||
        isUnder(target, 'preload') ||
        isUnder(target, 'shared/ipc'),
    );
    expect(violations).toEqual([]);
  });

  it('impede src/adapters de importar react, UI, main ou preload', () => {
    const violations = findViolations(
      collectSourceFiles(join(SRC_ROOT, 'adapters')),
      (spec, target) =>
        spec === 'react' ||
        spec.startsWith('react/') ||
        isUnder(target, 'app') ||
        isUnder(target, 'modules') ||
        isUnder(target, 'main') ||
        isUnder(target, 'preload'),
    );
    expect(violations).toEqual([]);
  });

  it('impede src/infrastructure de importar react, UI, main ou preload', () => {
    const violations = findViolations(
      collectSourceFiles(join(SRC_ROOT, 'infrastructure')),
      (spec, target) =>
        spec === 'react' ||
        spec.startsWith('react/') ||
        isUnder(target, 'app') ||
        isUnder(target, 'modules') ||
        isUnder(target, 'main') ||
        isUnder(target, 'preload'),
    );
    expect(violations).toEqual([]);
  });

  it('impede src/shared de importar runtime ou camadas superiores', () => {
    const violations = findViolations(
      collectSourceFiles(join(SRC_ROOT, 'shared')),
      (spec, target) =>
        spec === 'electron' ||
        isNodeBuiltin(spec) ||
        isUnder(target, 'main') ||
        isUnder(target, 'preload') ||
        isUnder(target, 'infrastructure') ||
        isUnder(target, 'adapters') ||
        isUnder(target, 'app') ||
        isUnder(target, 'modules') ||
        isUnder(target, 'core/use-cases') ||
        isUnder(target, 'core/ports'),
    );
    expect(violations).toEqual([]);
  });

  it('impede src/app e src/modules de importar node, electron, main, preload, infra, adapters ou core/use-cases|ports', () => {
    const uiFiles = [
      ...collectSourceFiles(join(SRC_ROOT, 'app')),
      ...collectSourceFiles(join(SRC_ROOT, 'modules')),
    ];
    const violations = findViolations(
      uiFiles,
      (spec, target) =>
        spec === 'electron' ||
        isNodeBuiltin(spec) ||
        isUnder(target, 'main') ||
        isUnder(target, 'preload') ||
        isUnder(target, 'infrastructure') ||
        isUnder(target, 'adapters') ||
        isUnder(target, 'core/use-cases') ||
        isUnder(target, 'core/ports'),
    );
    expect(violations).toEqual([]);
  });
});
