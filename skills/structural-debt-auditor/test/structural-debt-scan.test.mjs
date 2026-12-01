import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanDuplication } from '../scripts/structural-debt-scan.mjs';

/** The CLI under test, resolved once for the cases that spawn it. */
const script = new URL('../scripts/structural-debt-scan.mjs', import.meta.url).pathname;

function makeFixture(files) {
    const dir = mkdtempSync(join(tmpdir(), 'sda-'));
    for (const [relPath, content] of Object.entries(files)) {
        const full = join(dir, relPath);
        mkdirSync(join(dir, relPath.split('/').slice(0, -1).join('/')), { recursive: true });
        writeFileSync(full, content);
    }
    return dir;
}

test('detects an identical named type declared in two files', () => {
    const dir = makeFixture({
        'a/repo1.ts': 'export type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;',
        'b/repo2.ts': 'export type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;',
        'c/repo3.ts': 'export type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;',
    });
    try {
        const result = scanDuplication(dir);
        const fetcher = result.candidates.find((c) => c.pattern_signature === 'type_Fetcher');
        assert.ok(fetcher, 'expected a Fetcher candidate');
        assert.equal(fetcher.files.length, 3);
        assert.equal(fetcher.kind, 'duplicate-declaration');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('detects an identical named function declared in two files', () => {
    const dir = makeFixture({
        'a/x.ts': 'export function notifyError(msg: string) { return msg; }',
        'b/y.ts': 'export function notifyError(msg: string) { return msg; }',
    });
    try {
        const result = scanDuplication(dir);
        const fn = result.candidates.find((c) => c.pattern_signature === 'function_notifyError');
        assert.ok(fn, 'expected a notifyError candidate');
        assert.equal(fn.files.length, 2);
        assert.equal(fn.kind, 'duplicate-declaration');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not flag a single declaration', () => {
    const dir = makeFixture({
        'a/x.ts': 'export type OnlyOnce = string;',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('computes a duplication ratio from repeated declarations', () => {
    const dir = makeFixture({
        'a/x.ts': 'export function f1() { return 1; }',
        'a/y.ts': 'export function f1() { return 1; }',
    });
    try {
        const result = scanDuplication(dir);
        assert.ok(result.ratio >= 0);
        // ratio must be strictly positive: two of N declarations are duplicates
        assert.ok(result.ratio > 0, `expected positive ratio, got ${result.ratio}`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('ignores node_modules, test, and benchmark files by default', () => {
    const dir = makeFixture({
        'node_modules/pkg/index.ts': 'export type Dup = string;',
        'node_modules/pkg/index2.ts': 'export type Dup = string;',
        'src/a.test.ts': 'export function helper() { return 1; }',
        'src/b.test.ts': 'export function helper() { return 1; }',
        'src/a.bench.ts': 'const UTC = "UTC";',
        'src/b.bench.ts': 'const UTC = "UTC";',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('ignores Gleam test files (*_test.gleam) by default', () => {
    const dir = makeFixture({
        'test/scale_alerts/a_test.gleam': 'pub fn main() {\n  gleeunit.main()\n}',
        'test/scale_alerts/b_test.gleam': 'pub fn main() {\n  gleeunit.main()\n}',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0, 'Gleam test files are not production declarations');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('reports per-candidate file paths and a reason', () => {
    const dir = makeFixture({
        'src/x.ts': 'export const LIMIT = 10;',
        'src/y.ts': 'export const LIMIT = 10;',
    });
    try {
        const result = scanDuplication(dir);
        const c = result.candidates[0];
        assert.ok(c.files.every((f) => f.includes('src/')));
        assert.ok(c.reason.length > 0);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not flag indented local variables inside function bodies', () => {
    const dir = makeFixture({
        'src/x.ts': 'export function sortX() {\n    const valA = 1;\n    return valA;\n}',
        'src/y.ts': 'export function sortY() {\n    const valA = 1;\n    return valA;\n}',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0, 'indented locals are not top-level declarations');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not group same-named declarations with different bodies', () => {
    const dir = makeFixture({
        'src/x.ts': 'export const GridControls: React.FC = () => <div>search</div>;',
        'src/y.ts': 'export const GridControls: React.FC = () => <div>list</div>;',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0, 'same name, different body is not duplication');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('supports --fail-on gating via the CLI', () => {
    const dir = makeFixture({
        'src/x.ts': 'export type Dup = string;',
        'src/y.ts': 'export type Dup = string;',
    });
    try {
        const script = new URL('../scripts/structural-debt-scan.mjs', import.meta.url).pathname;
        const run = (threshold) =>
            spawnSync('node', [script, dir, `--fail-on=${threshold}`], { encoding: 'utf8' });
        // Two identical declarations: ratio 1.0 — must fail at 0.5 (1.0 >= 0.5),
        // pass at 1.5 (1.0 < 1.5)
        assert.equal(run(0.5).status, 1);
        assert.equal(run(1.5).status, 0);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('excludes a configured signature from candidates and reports it as downgraded', () => {
    const dir = makeFixture({
        'src/a.ts': 'export const handler = (e) => e;',
        'src/b.ts': 'export const handler = (e) => e;',
        'src/c.ts': 'export const helper = (e) => e;',
        'src/d.ts': 'export const helper = (e) => e;',
    });
    try {
        const result = scanDuplication(dir, {
            excludedSignatures: [{ pattern_signature: 'const_handler', reason: 'composition-root wiring' }],
        });
        assert.equal(
            result.candidates.some((c) => c.pattern_signature === 'const_handler'),
            false,
            'excluded signature must not appear as a candidate'
        );
        const downgraded = result.downgraded.find((c) => c.pattern_signature === 'const_handler');
        assert.ok(downgraded, 'expected const_handler in downgraded');
        assert.equal(downgraded.reason, 'composition-root wiring');
        assert.equal(downgraded.files.length, 2);
        assert.ok(
            result.candidates.some((c) => c.pattern_signature === 'const_helper'),
            'non-excluded duplicates must still be candidates'
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('excluded signatures do not contribute to the duplication ratio', () => {
    const dir = makeFixture({
        'src/a.ts': 'export const handler = (e) => e;',
        'src/b.ts': 'export const handler = (e) => e;',
    });
    try {
        const withoutExclusion = scanDuplication(dir);
        const withExclusion = scanDuplication(dir, {
            excludedSignatures: [{ pattern_signature: 'const_handler', reason: 'intentional' }],
        });
        assert.ok(withoutExclusion.ratio > 0, 'expected a positive ratio without exclusions');
        assert.equal(withExclusion.ratio, 0, 'excluded duplication must not count toward the ratio');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('an exclusion matches any member sample, not only the first file', () => {
    // The group's display sample comes from the first file by path; an
    // exclusion keyed on a shape the second file starts with must still apply,
    // or adding a member silently re-surfaces a group excluded since it formed.
    const method = (name) => [
        'class A {',
        `  void ${name}() {`,
        '    setState(() {',
        '      final tabs = [..._tabs];',
        '      tabs[_activeTab] = playerTabToggle(_active, card, visible, defaults: _defaults);',
        '      _tabs = tabs;',
        '    });',
        '    unawaited(_persist());',
        '  }',
        '}',
        '',
    ].join('\n');
    const dir = makeFixture({
        'lib/a.dart': method('alpha'),
        'lib/b.dart': method('beta'),
    });
    try {
        const result = scanDuplication(dir, {
            includeStructural: true,
            excludedSignatures: [{ sample_pattern: '^void beta\\(\\)$', reason: 'independent value classes' }],
        });
        assert.equal(result.candidates.length, 0, 'the group must be downgraded, not reported');
        assert.ok(
            result.downgraded.some((c) => c.kind === 'downgraded'),
            'expected the group in downgraded',
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('CLI loads .structural-debt-exclusions.json from the scanned directory by default', () => {
    const dir = makeFixture({
        'src/a.ts': 'export const handler = (e) => e;',
        'src/b.ts': 'export const handler = (e) => e;',
        '.structural-debt-exclusions.json': JSON.stringify({
            excludedSignatures: [{ pattern_signature: 'const_handler', reason: 'composition-root wiring' }],
        }),
    });
    try {
        const script = new URL('../scripts/structural-debt-scan.mjs', import.meta.url).pathname;
        const run = spawnSync('node', [script, dir, '--json'], { encoding: 'utf8' });
        assert.equal(run.status, 0);
        const result = JSON.parse(run.stdout);
        assert.equal(result.candidates.some((c) => c.pattern_signature === 'const_handler'), false);
        assert.ok(result.downgraded.some((c) => c.pattern_signature === 'const_handler'));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('CLI --exclusions loads an explicit config path', () => {
    const dir = makeFixture({
        'src/a.ts': 'export const handler = (e) => e;',
        'src/b.ts': 'export const handler = (e) => e;',
    });
    const cfgDir = mkdtempSync(join(tmpdir(), 'sda-cfg-'));
    const cfg = join(cfgDir, 'exclusions.json');
    writeFileSync(cfg, JSON.stringify({
        excludedSignatures: [{ pattern_signature: 'const_handler', reason: 'explicit config' }],
    }));
    try {
        const script = new URL('../scripts/structural-debt-scan.mjs', import.meta.url).pathname;
        const run = spawnSync('node', [script, dir, '--json', `--exclusions=${cfg}`], { encoding: 'utf8' });
        assert.equal(run.status, 0);
        const result = JSON.parse(run.stdout);
        const downgraded = result.downgraded.find((c) => c.pattern_signature === 'const_handler');
        assert.ok(downgraded, 'expected const_handler in downgraded');
        assert.equal(downgraded.reason, 'explicit config');
    } finally {
        rmSync(dir, { recursive: true, force: true });
        rmSync(cfgDir, { recursive: true, force: true });
    }
});

test('detects an identical named Gleam function declared in two files', () => {
    const dir = makeFixture({
        'src/a.gleam': 'pub fn notify_error(msg: String) -> String {\n  msg\n}',
        'src/b.gleam': 'pub fn notify_error(msg: String) -> String {\n  msg\n}',
    });
    try {
        const result = scanDuplication(dir);
        const fn = result.candidates.find((c) => c.pattern_signature === 'function_notify_error');
        assert.ok(fn, 'expected a notify_error candidate');
        assert.equal(fn.files.length, 2);
        assert.equal(fn.kind, 'duplicate-declaration');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('detects an identical named Gleam type declared in two files', () => {
    const dir = makeFixture({
        'src/a.gleam': 'pub type Weight {\n  Weight(Int)\n}',
        'src/b.gleam': 'pub type Weight {\n  Weight(Int)\n}',
    });
    try {
        const result = scanDuplication(dir);
        const t = result.candidates.find((c) => c.pattern_signature === 'type_Weight');
        assert.ok(t, 'expected a Weight candidate');
        assert.equal(t.files.length, 2);
        assert.equal(t.kind, 'duplicate-declaration');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not group same-named Gleam declarations with different bodies', () => {
    const dir = makeFixture({
        'src/x.gleam': 'pub fn sort(values: List(Int)) -> List(Int) {\n  list.sort(values, int.compare)\n}',
        'src/y.gleam':
            'pub fn sort(values: List(String)) -> List(String) {\n  list.sort(values, string.compare)\n}',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0, 'same name, different body is not duplication');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('reports source extensions it cannot parse instead of silently ignoring them', () => {
    const dir = makeFixture({
        'src/Service.py': 'class Service:\n    def run(self):\n        pass\n',
        'src/Other.py': 'class Other:\n    def run(self):\n        pass\n',
    });
    try {
        const result = scanDuplication(dir);
        assert.ok(
            Array.isArray(result.unsupportedExtensions),
            'expected an unsupportedExtensions array in the result'
        );
        const py = result.unsupportedExtensions.find((e) => e.ext === '.py');
        assert.ok(py, 'expected .py to be reported as unsupported');
        assert.equal(py.files.length, 2);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('CLI warns about source files it has no extractor for', () => {
    const dir = makeFixture({
        'src/Service.py': 'class Service:\n    def run(self):\n        pass\n',
    });
    try {
        const script = new URL('../scripts/structural-debt-scan.mjs', import.meta.url).pathname;
        const run = spawnSync('node', [script, dir], { encoding: 'utf8' });
        assert.equal(run.status, 0);
        assert.match(run.stdout, /WARNING: 1 source file\(s\) with extension \.py were not parsed/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('detects an identical named Kotlin class declared in two files', () => {
    const dir = makeFixture({
        'src/main/kotlin/a/Passage.kt': 'data class Passage(val passageId: String, val title: String)\n',
        'src/main/kotlin/b/Passage.kt': 'data class Passage(val passageId: String, val title: String)\n',
    });
    try {
        const result = scanDuplication(dir);
        const candidate = result.candidates.find((c) => c.pattern_signature === 'class_Passage');
        assert.ok(candidate, 'expected a class_Passage candidate');
        assert.equal(candidate.files.length, 2);
        assert.equal(candidate.kind, 'duplicate-declaration');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('detects an identical named Java class declared in two files', () => {
    const dir = makeFixture({
        'src/main/java/a/Service.java': 'public class Service {\n    void run() {}\n}\n',
        'src/main/java/b/Service.java': 'public class Service {\n    void run() {}\n}\n',
    });
    try {
        const result = scanDuplication(dir);
        const candidate = result.candidates.find((c) => c.pattern_signature === 'class_Service');
        assert.ok(candidate, 'expected a class_Service candidate');
        assert.equal(candidate.files.length, 2);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('extracts every Kotlin/Java declaration kind', () => {
    const source = [
        'class Clazz',
        'interface Iface',
        'object Obj',
        'fun doThing() {}',
        'val property = 1',
        'var mutable = 2',
        'typealias Alias = String',
    ].join('\n');
    const dir = makeFixture({
        'src/main/kotlin/a/Kinds.kt': source,
        'src/main/kotlin/b/Kinds.kt': source,
        'src/main/java/a/Point.java': 'public record Point(int x, int y) {}\n',
        'src/main/java/b/Point.java': 'public record Point(int x, int y) {}\n',
        'src/main/java/a/Colour.java': 'public enum Colour { RED }\n',
        'src/main/java/b/Colour.java': 'public enum Colour { RED }\n',
    });
    try {
        const result = scanDuplication(dir);
        for (const signature of [
            'class_Clazz',
            'interface_Iface',
            'object_Obj',
            'function_doThing',
            'property_property',
            'property_mutable',
            'type_Alias',
            'class_Point',
            'enum_Colour',
        ]) {
            assert.ok(
                result.candidates.some((c) => c.pattern_signature === signature),
                `expected a ${signature} candidate`
            );
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not group same-named Kotlin declarations with different bodies', () => {
    const dir = makeFixture({
        'src/main/kotlin/a/Repo.kt': 'class Repo {\n    fun find(): Int = 1\n}\n',
        'src/main/kotlin/b/Repo.kt': 'class Repo {\n    fun find(): String = "x"\n}\n',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0, 'same name, different body is not duplication');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not treat indented Kotlin members as top-level declarations', () => {
    const dir = makeFixture({
        'src/main/kotlin/a/Repo.kt': 'class Repo {\n    fun helper(): Int = 1\n}\n',
        'src/main/kotlin/b/Repo.kt': 'class Repo {\n    fun helper(): Int = 1\n}\n',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(
            result.candidates.some((c) => c.pattern_signature === 'function_helper'),
            false,
            'indented members are not top-level declarations'
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('excludes Kotlin test sources under src/test from the scan', () => {
    const dir = makeFixture({
        'src/main/kotlin/a/Shared.kt': 'class Shared\n',
        'src/main/kotlin/b/Shared.kt': 'class Shared\n',
        'src/test/kotlin/a/Shared.kt': 'class Shared\n',
        'src/test/kotlin/b/Shared.kt': 'class Shared\n',
    });
    try {
        const result = scanDuplication(dir);
        const candidate = result.candidates.find((c) => c.pattern_signature === 'class_Shared');
        assert.ok(candidate, 'expected the production class to be detected');
        assert.equal(candidate.files.length, 2, 'test sources must not be scanned');
        assert.ok(
            candidate.files.every((f) => f.includes('src/main/')),
            'no test files may appear in the candidate'
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not report .kt or .java as unsupported once their extractor is bundled', () => {
    const dir = makeFixture({
        'src/main/kotlin/a/Only.kt': 'class Only\n',
        'src/main/java/b/Only.java': 'class Only {}\n',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.unsupportedExtensions.some((e) => e.ext === '.kt'), false);
        assert.equal(result.unsupportedExtensions.some((e) => e.ext === '.java'), false);
        assert.ok(result.totalDeclarations >= 2, 'expected the Kotlin/Java declarations to be parsed');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('ignores elm-stuff build output by default', () => {
    const dir = makeFixture({
        'elm-stuff/generated-code/a.js': 'export const Dup = 1;',
        'elm-stuff/generated-code/b.js': 'export const Dup = 1;',
        'src/only.ts': 'export type OnlyOnce = string;',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0, 'elm-stuff is generated output, not source');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('ignores a virtualenv under a non-standard name (pyvenv.cfg marker)', () => {
    const dir = makeFixture({
        'arch_env/pyvenv.cfg': 'home = /usr/local/bin\nversion = 3.12.0\n',
        'arch_env/lib/python3.12/site-packages/pkg/mod.py': 'class Mod:\n    pass\n',
        'arch_env/lib/python3.12/site-packages/pkg/other.py': 'class Other:\n    pass\n',
        'src/only.ts': 'export type OnlyOnce = string;',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.fileCount, 1, 'only the real source file should be walked');
        assert.equal(result.unsupportedExtensions.length, 0, 'venv .py files are not project source');
        assert.equal(result.candidates.length, 0);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('skips committed bundles by file size and reports them as skipped', () => {
    const bundle = 'export const Dup = "' + 'x'.repeat(300 * 1024) + '";';
    const dir = makeFixture({
        'public/main.js': bundle,
        'elm/main.js': bundle,
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0, 'a committed bundle is not source');
        assert.ok(Array.isArray(result.skippedGenerated), 'expected a skippedGenerated array');
        assert.equal(result.skippedGenerated.length, 2, 'both bundles must be reported as skipped');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('skips minified bundles and reports them as skipped', () => {
    const dir = makeFixture({
        'app.min.js': 'export const Dup = 1;',
        'vendor.min.js': 'export const Dup = 1;',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0);
        assert.equal(result.skippedGenerated.length, 2);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('CLI warns about files skipped as generated/bundled output', () => {
    const dir = makeFixture({
        'public/main.js': 'export const Dup = "' + 'x'.repeat(300 * 1024) + '";',
    });
    try {
        const script = new URL('../scripts/structural-debt-scan.mjs', import.meta.url).pathname;
        const run = spawnSync('node', [script, dir], { encoding: 'utf8' });
        assert.equal(run.status, 0);
        assert.match(run.stdout, /WARNING: 1 file\(s\) skipped as generated\/bundled output/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('detects an identical named Dart class declared in two files', () => {
    const dir = makeFixture({
        'lib/a/Repo.dart': 'class Repo {\n  int find() => 1;\n}\n',
        'lib/b/Repo.dart': 'class Repo {\n  int find() => 1;\n}\n',
    });
    try {
        const result = scanDuplication(dir);
        const c = result.candidates.find((c) => c.pattern_signature === 'class_Repo');
        assert.ok(c, 'expected a class_Repo candidate');
        assert.equal(c.files.length, 2);
        assert.equal(c.kind, 'duplicate-declaration');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('extracts Dart enums, mixins, typedefs, consts and functions', () => {
    const source = [
        'enum Colour { red, blue }',
        'mixin Flyer {}',
        'typedef Handler = void Function();',
        'const maxLevel = 20;',
        'int doubleIt(int x) => x * 2;',
    ].join('\n');
    const dir = makeFixture({
        'lib/a/Kinds.dart': source,
        'lib/b/Kinds.dart': source,
    });
    try {
        const result = scanDuplication(dir);
        for (const sig of [
            'enum_Colour',
            'class_Flyer',
            'type_Handler',
            'property_maxLevel',
            'function_doubleIt',
        ]) {
            assert.ok(
                result.candidates.some((c) => c.pattern_signature === sig),
                `expected a ${sig} candidate`
            );
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not report .dart as unsupported once its extractor is bundled', () => {
    const dir = makeFixture({
        'lib/only.dart': 'class Only {}\n',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.unsupportedExtensions.some((e) => e.ext === '.dart'), false);
        assert.ok(result.totalDeclarations >= 1, 'expected the Dart declaration to be parsed');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not treat indented Dart members as top-level declarations', () => {
    const dir = makeFixture({
        'lib/a/Repo.dart': 'class Repo {\n  final value = 1;\n}\n',
        'lib/b/Repo.dart': 'class Repo {\n  final value = 1;\n}\n',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(
            result.candidates.some((c) => c.pattern_signature === 'property_value'),
            false,
            'indented members are not top-level declarations'
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not group same-named Dart declarations with different bodies', () => {
    const dir = makeFixture({
        'lib/a/Repo.dart': 'class Repo {\n  int find() => 1;\n}\n',
        'lib/b/Repo.dart': 'class Repo {\n  String find() => "x";\n}\n',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0, 'same name, different body is not duplication');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('ignores Dart test files by _test.dart suffix and the test/ directory', () => {
    const dir = makeFixture({
        'lib/a/Shared.dart': 'class Shared {}\n',
        'lib/b/Shared.dart': 'class Shared {}\n',
        'test/a/shared_test.dart': 'class Shared {}\n',
        'test/b/shared_test.dart': 'class Shared {}\n',
    });
    try {
        const result = scanDuplication(dir);
        const c = result.candidates.find((c) => c.pattern_signature === 'class_Shared');
        assert.ok(c, 'expected the production class to be detected');
        assert.equal(c.files.length, 2, 'Dart test files must not be scanned');
        assert.ok(
            c.files.every((f) => f.includes('lib/')),
            'no test files may appear in the candidate'
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('ignores Dart .dart_tool build output by default', () => {
    const dir = makeFixture({
        '.dart_tool/flutter_build/a/web_plugin_registrant.dart': 'class Dup {}\n',
        '.dart_tool/flutter_build/b/web_plugin_registrant.dart': 'class Dup {}\n',
        'lib/only.dart': 'class OnlyOnce {}\n',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0, '.dart_tool is generated output, not source');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('skips generated Dart (codegen) files and reports them as skipped', () => {
    const dir = makeFixture({
        'lib/a/model.g.dart': 'class Model {}\n',
        'lib/b/model.g.dart': 'class Model {}\n',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0, 'generated Dart is not hand-written source');
        assert.equal(result.skippedGenerated.length, 2, 'both generated files must be reported');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not flag per-module bindings of a shared call (the handler/app/tableName shape)', () => {
    const dir = makeFixture({
        'src/a.ts': 'const app = createStandardApp();\nexport const handler = handle(app);',
        'src/b.ts': 'const app = createStandardApp();\nexport const handler = handle(app);',
        'scripts/x.ts': 'const tableName = devTableName();',
        'scripts/y.ts': 'const tableName = devTableName();',
    });
    try {
        const result = scanDuplication(dir);
        for (const sig of ['const_app', 'const_handler', 'const_tableName']) {
            assert.equal(
                result.candidates.some((c) => c.pattern_signature === sig),
                false,
                `${sig} binds a shared call, not a missing abstraction`
            );
            assert.ok(
                result.downgraded.some((c) => c.pattern_signature === sig),
                `${sig} must be reported as downgraded, not silently dropped`
            );
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not flag a bare identifier alias of a shared value', () => {
    const dir = makeFixture({
        'a/x.ts': 'const table = mainTable;',
        'b/y.ts': 'const table = mainTable;',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0, 'aliasing a shared value is not a missing abstraction');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('still flags a duplicated literal constant (not a bare-call binding)', () => {
    const dir = makeFixture({
        'src/a.ts': 'export const LIMIT = 10;',
        'src/b.ts': 'export const LIMIT = 10;',
    });
    try {
        const result = scanDuplication(dir);
        assert.ok(
            result.candidates.some((c) => c.pattern_signature === 'const_LIMIT'),
            'a duplicated literal is a real missing constant'
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not flag a property whose value is inline logic (an arrow body)', () => {
    const dir = makeFixture({
        'src/a.ts': 'export const handler = (e) => e;',
        'src/b.ts': 'export const handler = (e) => e;',
    });
    try {
        const result = scanDuplication(dir);
        assert.ok(
            result.candidates.some((c) => c.pattern_signature === 'const_handler'),
            'an inline arrow body is logic, not a shared-call binding'
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('ignores Flutter iOS ephemeral build output', () => {
    const dir = makeFixture({
        'packages/app/ios/Flutter/ephemeral/flutter_lldb_helper.py': 'class X:\n    pass\n',
        'src/only.ts': 'export type OnlyOnce = string;',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(
            result.unsupportedExtensions.length,
            0,
            'ephemeral build output is not project source'
        );
        assert.equal(result.fileCount, 1);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('reports structurally identical method bodies whose only difference is a renamed helper', () => {
    const method = (helper) => [
        'class A {',
        '  void run() {',
        '    setState(() {',
        '      final tabs = [..._tabs];',
        '      tabs[_activeTab] = playerTabToggle(_active, card, visible, defaults: _defaults);',
        '      _tabs = tabs;',
        '    });',
        `    unawaited(${helper}());`,
        '  }',
        '}',
        '',
    ].join('\n');
    const dir = makeFixture({
        'lib/a.dart': method('_persist'),
        'lib/b.dart': method('_persistLayout'),
    });
    try {
        const result = scanDuplication(dir, { includeStructural: true });
        assert.equal(result.ratio, 0, 'structural findings are report-only');
        assert.ok(
            result.structuralCandidates.some((c) => c.files.length === 2),
            'expected the renamed-helper methods to be grouped'
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('reports arrow-bodied methods that differ only in their labels and keys', () => {
    const dialog = (name) => [
        `class ${name} extends StatelessWidget {`,
        '  Widget build(BuildContext context) => AlertDialog(',
        `    title: const Text('${name}'),`,
        `    content: TextField(key: const Key('${name}-field'), controller: _controller),`,
        `    actions: [TextButton(key: const Key('${name}-cancel'), onPressed: () => Navigator.of(context).pop()), FilledButton(key: const Key('${name}-save'), onPressed: _submit)],`,
        '  );',
        '}',
        '',
    ].join('\n');
    const dir = makeFixture({
        'lib/dialogs.dart': ['Hero', 'Experience', 'Condition'].map(dialog).join('\n'),
    });
    try {
        const result = scanDuplication(dir, { includeStructural: true });
        assert.ok(
            result.structuralCandidates.some((c) => c.files.length === 1),
            'expected the arrow-bodied dialogs to be grouped'
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('reports five route handlers that share one skeleton', () => {
    const handler = (write) => [
        `async function ${write}(c) {`,
        '  const ownerId = validate(c);',
        '  const existing = await repository.get(ownerId, c.req.param("pcId"));',
        '  if (!existing) return c.json({ error: NOT_FOUND }, 404);',
        '  const snapshot = existing.snapshot;',
        '  if (!snapshot) return c.json({ error: NOT_WG }, 400);',
        '  let updatedAt;',
        `  try { updatedAt = await wgClient().${write}(snapshot.id, value); } catch (error) { return failure(error); }`,
        '  const updated = new PlayerCharacter({ ...existing.toData(), snapshot, updatedAt });',
        '  await repository.save(updated);',
        '  return c.json({ success: true, snapshot });',
        '}',
        '',
    ].join('\n');
    const dir = makeFixture({
        'src/handlers.ts': ['writeHp', 'writeHeroPoints', 'writeFocusPoints', 'writeExperience', 'writeConditions']
            .map(handler)
            .join('\n'),
    });
    try {
        const result = scanDuplication(dir, { includeStructural: true });
        assert.ok(
            result.structuralCandidates.some((c) => c.files.length === 1),
            'expected the five handlers to share one structural signature'
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('CLI --structural reports candidates without failing the ratio gate', () => {
    const handler = (write) => [
        `async function ${write}(c) {`,
        '  const ownerId = validate(c);',
        '  const existing = await repository.get(ownerId, c.req.param("pcId"));',
        '  if (!existing) return c.json({ error: NOT_FOUND }, 404);',
        '  const snapshot = existing.snapshot;',
        '  if (!snapshot) return c.json({ error: NOT_WG }, 400);',
        '  let updatedAt;',
        `  try { updatedAt = await wgClient().${write}(snapshot.id, value); } catch (error) { return failure(error); }`,
        '  const updated = new PlayerCharacter({ ...existing.toData(), snapshot, updatedAt });',
        '  await repository.save(updated);',
        '  return c.json({ success: true, snapshot });',
        '}',
        '',
    ].join('\n');
    const dir = makeFixture({
        'src/a.ts': handler('writeHp'),
        'src/b.ts': handler('writeXp'),
    });
    try {
        const script = new URL('../scripts/structural-debt-scan.mjs', import.meta.url).pathname;
        const run = spawnSync('node', [script, dir, '--structural', '--fail-on=0.001'], { encoding: 'utf8' });
        assert.equal(run.status, 0, 'structural findings must not fail the ratio gate');
        assert.match(run.stdout, /Structural candidates \(1 pattern\(s\); the cap judges these\)/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('skips generated TypeScript codegen output', () => {
    const dir = makeFixture({
        'src/a.g.ts': 'export const Dup = 1;',
        'src/b.g.ts': 'export const Dup = 1;',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.candidates.length, 0, 'generated TypeScript is not hand-written source');
        assert.equal(result.skippedGenerated.length, 2, 'both generated files must be reported');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('normalises comments and strings inside a structural block', () => {
    const method = (label) => [
        'class A {',
        '  void run() {',
        '    // a line comment with a brace {',
        '    /* a block comment with a brace } */',
        `    final text = "${label} { not a brace }";`,
        '    setState(() {',
        '      final tabs = [..._tabs];',
        '      tabs[_activeTab] = playerTabToggle(_active, card, visible, defaults: _defaults);',
        '      _tabs = tabs;',
        '    });',
        '    unawaited(_persist());',
        '  }',
        '}',
        '',
    ].join('\n');
    const dir = makeFixture({
        'lib/a.dart': method('one'),
        'lib/b.dart': method('two'),
    });
    try {
        const result = scanDuplication(dir, { includeStructural: true });
        assert.ok(
            result.structuralCandidates.some((c) => c.files.length === 2),
            'comments and strings must not defeat brace matching'
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('drops an enclosing class body when its method is the duplicate', () => {
    const method = (helper) => [
        'class A {',
        '  void run() {',
        '    setState(() {',
        '      final tabs = [..._tabs];',
        '      tabs[_activeTab] = playerTabToggle(_active, card, visible, defaults: _defaults);',
        '      _tabs = tabs;',
        '    });',
        `    unawaited(${helper}());`,
        '  }',
        '}',
        '',
    ].join('\n');
    const dir = makeFixture({
        'lib/a.dart': method('_persist'),
        'lib/b.dart': method('_persistLayout'),
    });
    try {
        const result = scanDuplication(dir, { includeStructural: true });
        assert.ok(result.structuralCandidates.length > 0, 'expected the methods to be grouped');
        assert.ok(
            result.structuralCandidates.every((c) => !c.sample?.startsWith('class ')),
            'the enclosing class body must not be reported alongside its method'
        );
        assert.ok(result.structuralCandidates.every((c) => c.sample), 'every candidate carries a triage sample');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('fails when the structural candidate count exceeds the cap', () => {
    const method = (helper) => [
        'class A {',
        '  void run() {',
        '    setState(() {',
        '      final tabs = [..._tabs];',
        '      tabs[_activeTab] = playerTabToggle(_active, card, visible, defaults: _defaults);',
        '      _tabs = tabs;',
        '    });',
        `    unawaited(${helper}());`,
        '  }',
        '}',
        '',
    ].join('\n');
    const dir = makeFixture({
        'lib/a.dart': method('_persist'),
        'lib/b.dart': method('_persistLayout'),
    });
    try {
        const script = new URL('../scripts/structural-debt-scan.mjs', import.meta.url).pathname;
        const run = spawnSync('node', [script, dir, '--max-structural=0'], { encoding: 'utf8' });
        assert.equal(run.status, 1);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('passes when the structural candidate count is within the cap', () => {
    const method = (helper) => [
        'class A {',
        '  void run() {',
        '    setState(() {',
        '      final tabs = [..._tabs];',
        '      tabs[_activeTab] = playerTabToggle(_active, card, visible, defaults: _defaults);',
        '      _tabs = tabs;',
        '    });',
        `    unawaited(${helper}());`,
        '  }',
        '}',
        '',
    ].join('\n');
    const dir = makeFixture({
        'lib/a.dart': method('_persist'),
        'lib/b.dart': method('_persistLayout'),
    });
    try {
        const script = new URL('../scripts/structural-debt-scan.mjs', import.meta.url).pathname;
        const run = spawnSync('node', [script, dir, '--max-structural=1'], { encoding: 'utf8' });
        assert.equal(run.status, 0);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('honours a sample_pattern exclusion from the registry', () => {
    const method = (helper) => [
        'class A {',
        '  void run() {',
        '    setState(() {',
        '      final tabs = [..._tabs];',
        '      tabs[_activeTab] = playerTabToggle(_active, card, visible, defaults: _defaults);',
        '      _tabs = tabs;',
        '    });',
        `    unawaited(${helper}());`,
        '  }',
        '}',
        '',
    ].join('\n');
    const dir = makeFixture({
        'lib/a.dart': method('_persist'),
        'lib/b.dart': method('_persistLayout'),
    });
    try {
        const result = scanDuplication(dir, {
            includeStructural: true,
            excludedSignatures: [{ sample_pattern: '^void run', reason: 'intentional' }],
        });
        assert.equal(result.structuralCandidates.length, 0);
        assert.ok(
            result.downgraded.some((entry) => entry.reason === 'intentional'),
            'an excluded structural group must be reported under downgraded',
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('ignores a declaration-scope exclusion in the structural scan', () => {
    const method = (helper) => [
        'class A {',
        '  void run() {',
        '    setState(() {',
        '      final tabs = [..._tabs];',
        '      tabs[_activeTab] = playerTabToggle(_active, card, visible, defaults: _defaults);',
        '      _tabs = tabs;',
        '    });',
        `    unawaited(${helper}());`,
        '  }',
        '}',
        '',
    ].join('\n');
    const dir = makeFixture({
        'lib/a.dart': method('_persist'),
        'lib/b.dart': method('_persistLayout'),
    });
    try {
        const result = scanDuplication(dir, {
            includeStructural: true,
            excludedSignatures: [{ sample_pattern: '^void run', reason: 'declaration only', scope: 'declaration' }],
        });
        assert.ok(result.structuralCandidates.length > 0);
        assert.ok(!result.downgraded.some((entry) => entry.reason === 'declaration only'));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('ignores a structural-scope declaration signature in the declaration scan', () => {
    const dir = makeFixture({
        'a/x.ts': 'export function parseThing(raw: unknown): string { return String(raw); }',
        'b/y.ts': 'export function parseThing(raw: unknown): string { return String(raw); }',
    });
    try {
        const result = scanDuplication(dir, {
            excludedSignatures: [
                { pattern_signature: 'function_parseThing', reason: 'structural only', scope: 'structural' },
            ],
        });
        assert.ok(result.candidates.some((c) => c.pattern_signature === 'function_parseThing'));
        assert.ok(!result.downgraded.some((entry) => entry.reason === 'structural only'));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// ---------------------------------------------------------------------------
// .gitignore handling. A local mutation run leaves a full copy of the package in
// `.stryker-tmp/`; scanning it as source reported 241 false candidates once.
// ---------------------------------------------------------------------------

function scanJson(dir, ...args) {
    const run = spawnSync('node', [script, dir, '--json', ...args], { encoding: 'utf8' });
    return { status: run.status, json: JSON.parse(run.stdout) };
}

const PARSE_THING = 'export function parseThing(raw: unknown): string { return String(raw); }\n';

test('skips a tree ignored by a .gitignore above the scan root', () => {
    const dir = makeFixture({
        '.git/keep': '',
        '.gitignore': '**/.stryker-tmp/\n',
        'packages/pkg/src/a.ts': PARSE_THING,
        'packages/pkg/.stryker-tmp/src/a.ts': PARSE_THING,
    });
    try {
        const { status, json } = scanJson(join(dir, 'packages'), '--fail-on=0.001');
        assert.equal(status, 0);
        assert.deepEqual(json.candidates, []);
        assert.ok(json.skippedDirectories.some((s) => s.dir.endsWith('.stryker-tmp')));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('honours a .gitignore inside the scanned tree', () => {
    const dir = makeFixture({
        'pkg/.gitignore': 'sandbox/\n',
        'pkg/src/a.ts': PARSE_THING,
        'pkg/sandbox/a.ts': PARSE_THING,
    });
    try {
        const { status, json } = scanJson(dir, '--fail-on=0.001');
        assert.equal(status, 0);
        assert.deepEqual(json.candidates, []);
        assert.ok(json.skippedDirectories.some((s) => s.dir.endsWith('sandbox')));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('still scans a generated-looking directory no .gitignore ignores', () => {
    const dir = makeFixture({
        'pkg/src/a.ts': PARSE_THING,
        'pkg/.stryker-tmp/src/a.ts': PARSE_THING,
    });
    try {
        const { status, json } = scanJson(dir, '--fail-on=0.001');
        assert.equal(status, 1);
        assert.ok(json.candidates.length > 0);
        assert.deepEqual(json.skippedDirectories ?? [], []);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not abort the scan on a malformed .gitignore pattern', () => {
    const dir = makeFixture({
        '.gitignore': '[z-a]\n',
        'src/a.ts': PARSE_THING,
        'src/b.ts': PARSE_THING,
    });
    try {
        const { status, json } = scanJson(dir, '--fail-on=0.001');
        assert.equal(status, 1);
        assert.ok(json.candidates.length > 0);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('reports an ignored directory in the CLI output', () => {
    const dir = makeFixture({
        '.gitignore': 'generated/\n',
        'src/a.ts': PARSE_THING,
        'generated/a.ts': PARSE_THING,
    });
    try {
        const run = spawnSync('node', [script, dir, '--fail-on=0.001'], { encoding: 'utf8' });
        assert.equal(run.status, 0);
        assert.match(run.stdout, /skipped/);
        assert.match(run.stdout, /generated/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('reads the glob forms git actually uses for directories', () => {
    const dir = makeFixture({
        '.gitignore': [
            '# comment',
            '',
            'cache?/',          // single-character wildcard
            '[ab]cache/',       // character class
            'v1.0/',            // a regex metacharacter, escaped by the translator
            '/anchored/',       // anchored to the ignore file's directory
        ].join('\n'),
        'src/a.ts': PARSE_THING,
        'cache1/a.ts': PARSE_THING,
        'bcache/a.ts': PARSE_THING,
        'v1.0/a.ts': PARSE_THING,
        'anchored/a.ts': PARSE_THING,
        'nested/anchored/a.ts': PARSE_THING,
    });
    try {
        const { json } = scanJson(dir, '--fail-on=0.001');
        const skipped = json.skippedDirectories.map((s) => s.dir);
        assert.ok(skipped.some((s) => s.endsWith('cache1')));
        assert.ok(skipped.some((s) => s.endsWith('bcache')));
        assert.ok(skipped.some((s) => s.endsWith('v1.0')));
        assert.ok(skipped.some((s) => s.endsWith('anchored') && !s.includes('nested')));
        // The anchored rule does not reach a same-named directory below.
        assert.ok(!skipped.some((s) => s.includes('nested')));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a negated rule re-includes a directory inside an ignored one', () => {
    const dir = makeFixture({
        '.gitignore': 'generated/\n!generated/keep/\n',
        'src/a.ts': PARSE_THING,
        'generated/drop/a.ts': PARSE_THING,
        'generated/keep/b.ts': PARSE_THING,
    });
    try {
        const { json } = scanJson(dir, '--fail-on=0.001');
        const skipped = json.skippedDirectories.map((s) => s.dir);
        assert.ok(skipped.some((s) => s.endsWith('generated')));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a directory-only rule does not skip a file of the same name', () => {
    const dir = makeFixture({
        '.gitignore': 'build/\n',
        'src/a.ts': PARSE_THING,
        'src/build': 'export const build = 1;\n',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.fileCount, 2);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('scans every language the extractor table claims', () => {
    const dir = makeFixture({
        'a/A.kt': 'fun parseThing(raw: String): String { return raw }\n',
        'b/B.java': 'class B { String parseThing(String raw) { return raw; } }\n',
        'c/c.py': 'def parse_thing(raw):\n    return str(raw)\n',
        'd/d.gleam': 'pub fn parse_thing(raw: String) -> String { raw }\n',
    });
    try {
        const result = scanDuplication(dir);
        assert.equal(result.fileCount, 4);
        assert.ok(result.totalDeclarations > 0);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('exits 2 with a message when the exclusions file cannot be read', () => {
    const dir = makeFixture({ 'src/a.ts': PARSE_THING, 'broken.json': '{ not json' });
    try {
        const run = spawnSync('node', [script, dir, '--exclusions=' + join(dir, 'broken.json')], {
            encoding: 'utf8',
        });
        assert.equal(run.status, 2);
        assert.match(run.stderr, /exclusions/i);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('exits 2 on an unknown option instead of scanning anyway', () => {
    const dir = makeFixture({ 'src/a.ts': PARSE_THING });
    try {
        const run = spawnSync('node', [script, dir, '--nonsense'], { encoding: 'utf8' });
        assert.equal(run.status, 2);
        assert.match(run.stderr, /Unknown option/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// ── JSX subtrees and CSS rule bodies are comparables too (B293) ──────────────
// The declaration scan compares top-level declarations and the structural scan compares
// brace- and arrow-delimited blocks. Neither can see a JSX subtree (markup is not a brace)
// or a CSS rule body, so a badge rendered three times and the same declarations written
// twice read as clean. A JSX element is compared by tag, attribute names and descendant
// tags — two copies of one fact differ in their values and their text, not their shape —
// and a CSS rule by its declarations including values, because a colour written twice is
// two sources for one truth.

/** The owned-paint tick as one screen renders it. */
const MEMBER_CARD = `<span className={styles.tick} title={OWNED_LABEL}>
    {owned ? <Check size={12} aria-hidden="true" /> : <Cross size={12} aria-hidden="true" />}
    <span className={styles.tickLabel}>{paintLabel}</span>
</span>;
`;

/** The same tick one screen over: different classes and labels, same shape. */
const MEMBER_HIERARCHY = `<span className={detail.tick} title={TICK_LABEL}>
    {owned ? <Check size={12} aria-hidden="true" /> : <Cross size={12} aria-hidden="true" />}
    <span className={detail.tickLabel}>{chosen}</span>
</span>;
`;

/** A row that sits near the tick on screen but answers a different question. */
const DIFFERENT_ROW = `<tr className={styles.row} data-depth={depth}>
    <td>{name}</td>
    <td colSpan={2}>{count}</td>
</tr>;
`;

const CSS_RULE = `.secondaryButton {
    background-color: transparent;
    color: var(--text-muted);
    border: 1px solid var(--border-subtle);
    padding: 8px 16px;
    border-radius: 6px;
}
`;


test('reports the same JSX block rendered in two components', () => {
    const dir = makeFixture({
        'src/MemberCard.tsx': MEMBER_CARD,
        'src/MemberHierarchy.tsx': MEMBER_HIERARCHY,
    });
    try {
        const result = scanDuplication(dir, { includeStructural: true });
        const shared = result.structuralCandidates.filter((c) => c.kind === 'jsx-duplicate');
        assert.equal(shared.length, 1, JSON.stringify(result.structuralCandidates));
        assert.equal(shared[0].files.length, 2);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('reports the same CSS rule body declared in two stylesheets', () => {
    const dir = makeFixture({
        'src/a.module.css': CSS_RULE,
        'src/b.module.css': CSS_RULE,
    });
    try {
        const result = scanDuplication(dir, { includeStructural: true });
        const shared = result.structuralCandidates.filter((c) => c.kind === 'css-duplicate');
        assert.equal(shared.length, 1, JSON.stringify(result.structuralCandidates));
        assert.equal(shared[0].files.length, 2);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('reports mark and stylesheet duplicates without touching the ratio', () => {
    const dir = makeFixture({
        'src/MemberCard.tsx': MEMBER_CARD,
        'src/MemberHierarchy.tsx': MEMBER_HIERARCHY,
        'src/a.module.css': CSS_RULE,
        'src/b.module.css': CSS_RULE,
    });
    try {
        const result = scanDuplication(dir, { includeStructural: true });
        assert.equal(result.ratio, 0, 'these findings are report-only, like the structural scan');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not report a row whose shape is genuinely different', () => {
    const dir = makeFixture({
        'src/MemberCard.tsx': MEMBER_CARD,
        'src/Other.tsx': DIFFERENT_ROW,
    });
    try {
        const result = scanDuplication(dir, { includeStructural: true });
        assert.equal(
            result.structuralCandidates.filter((c) => c.kind === 'jsx-duplicate').length,
            0,
            JSON.stringify(result.structuralCandidates)
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not report a bare wrapper, which is markup rather than a missing primitive', () => {
    const wrapper = 'export const W = () => <span className={styles.label}>text</span>;\n';
    const dir = makeFixture({ 'src/a.tsx': wrapper, 'src/b.tsx': wrapper });
    try {
        const result = scanDuplication(dir, { includeStructural: true });
        assert.equal(result.structuralCandidates.filter((c) => c.kind === 'jsx-duplicate').length, 0);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not report rules that differ in a value, which is a divergence to decide on', () => {
    const other = CSS_RULE.replace('var(--text-muted)', 'var(--danger)');
    const dir = makeFixture({ 'src/a.module.css': CSS_RULE, 'src/b.module.css': other });
    try {
        const result = scanDuplication(dir, { includeStructural: true });
        assert.equal(result.structuralCandidates.filter((c) => c.kind === 'css-duplicate').length, 0);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('does not report a short rule, which is a tweak rather than a shared rule', () => {
    const short = '.row {\n    margin: 0;\n    padding: 0;\n}\n';
    const dir = makeFixture({ 'src/a.module.css': short, 'src/b.module.css': short });
    try {
        const result = scanDuplication(dir, { includeStructural: true });
        assert.equal(result.structuralCandidates.filter((c) => c.kind === 'css-duplicate').length, 0);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
