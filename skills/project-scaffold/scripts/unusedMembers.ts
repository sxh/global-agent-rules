/**
 * Promoted from rpg_combat_tool (2026-11-30). Answers the question knip cannot: is a member of an
 * exported class or interface ever read by production code? Pair it with a dead-code gate — a
 * baseline ledger the commit tier judges — or it reports findings nobody acts on.
 *
 * Repo-agnostic: point `findUnusedMembersInRepo` at the repository root. It needs `typescript` in
 * the project's dependencies, because the program is built through the compiler API.
 */
import ts from "typescript";

import { readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Unused members of exported types.
 *
 * knip reports unused *exports*; a method implemented, unit-tested and never
 * called stays invisible while its class stays exported — that is how
 * `SpeciesStrategy.getBaseSpeed` shipped as a no-op a green suite certified
 * (B603/B604). This module answers the other question with the compiler: is a
 * member of an exported class ever read by production code?
 *
 * Two rules, because the compiler can only answer one of them precisely:
 *
 * - Class members are judged by symbol. A reference resolves to the declaring
 *   symbol, so `otherClass.run` cannot make this `run` look alive.
 * - Interface members are judged by name. The compiler resolves an object
 *   literal's key to the literal, not to the interface member it satisfies, so a
 *   symbol rule would call every implemented member dead; a member is used when
 *   production code writes that key.
 *
 * A test reference is not usage: implemented and only ever called from a test is
 * exactly the defect this exists for.
 */

export interface UnusedMembersOptions {
    /** Absolute root the findings' paths are relative to. */
    readonly repoRoot: string;
}

const SKIP_DIRS = new Set(["node_modules", "dist", "build", "coverage", ".git", ".gate", ".sst", ".stryker-tmp"]);

/** The compiler options the repository's own tsconfigs use, at one root. */
function repoOptions(): ts.CompilerOptions {
    return {
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        strict: true,
        skipLibCheck: true,
        noEmit: true,
        allowImportingTsExtensions: true,
        types: ["node"],
    };
}

function sourceFilesIn(dir: string, out: string[]): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (!SKIP_DIRS.has(entry.name)) sourceFilesIn(join(dir, entry.name), out);
            continue;
        }
        if (!/\.tsx?$/.test(entry.name) || /\.[dg]\.tsx?$/.test(entry.name)) continue;
        out.push(join(dir, entry.name));
    }
}

/**
 * The member findings for this repository, from one compiler program over every
 * TypeScript source it owns. Test files are in the program so their imports
 * resolve, and are excluded from the usage that counts.
 */
export function findUnusedMembersInRepo(repoRoot: string): string[] {
    const rootNames: string[] = [];
    sourceFilesIn(repoRoot, rootNames);
    const program = ts.createProgram({ rootNames, options: repoOptions() });
    return findUnusedMembers(program, { repoRoot });
}

const TEST_FILE = /(\.(test|spec)\.tsx?$)|(\/(test|tests)\/)/;

function posix(file: string): string {
    return file.replace(/\\/g, "/");
}

function isTestFile(file: string): boolean {
    return TEST_FILE.test(posix(file));
}

/** A source file of this repository, as opposed to a lib or an installed package. */
function isRepoSource(file: string, repoRoot: string): boolean {
    const path = posix(file);
    return path.startsWith(`${posix(repoRoot)}/`) && !path.includes("/node_modules/");
}

function relative(file: string, repoRoot: string): string {
    return posix(file).slice(posix(repoRoot).length + 1);
}

interface Facts {
    /**
     * Declaration nodes that production code reads. The compiler hands out more
     * than one symbol object for the same class member (the call site's differs
     * from the declaration's), so the declaration node is the only stable key.
     */
    readonly referencedDeclarations: ReadonlySet<ts.Node>;
    /** Names production code writes as an identifier or property key. */
    readonly usedNames: ReadonlySet<string>;
    /**
     * Names of interface and abstract members production code reads. A call
     * through a contract type resolves to the contract's member, not to each
     * implementation, so an implementation is as used as the contract it serves.
     */
    readonly contractNames: ReadonlySet<string>;
}

/** Members the language or a serialiser invokes without naming them. */
const IMPLICIT_MEMBERS = new Set(["toString", "valueOf", "toJSON", "constructor"]);

/** Whether [node] is the declaration name of an interface's own member. */
function isTypeMemberName(node: ts.Identifier): boolean {
    const parent = node.parent;
    return (ts.isPropertySignature(parent) || ts.isMethodSignature(parent)) && parent.name === node;
}

function collectFacts(checker: ts.TypeChecker, files: readonly ts.SourceFile[]): Facts {
    const referencedDeclarations = new Set<ts.Node>();
    const usedNames = new Set<string>();
    const contractNames = new Set<string>();

    const visit = (node: ts.Node): void => {
        if (ts.isIdentifier(node)) {
            // An interface's own member name is not a use of the shape it
            // declares; every other identifier text is, because an implementing
            // class or an object literal writes the key the shape names.
            if (!isTypeMemberName(node)) usedNames.add(node.text);
            // A string used as a key is how a computed read names a member:
            // `issue[kind]` with "exports" in a table still reads `exports`.
            const symbol = isDeclarationName(node) ? undefined : checker.getSymbolAtLocation(node);
            for (const declaration of symbol?.declarations ?? []) {
                referencedDeclarations.add(declaration);
                const name = memberName(declaration as ts.ClassElement);
                if (isMemberDeclaration(declaration) && name !== undefined) contractNames.add(name);
            }
        } else if (ts.isStringLiteral(node)) {
            usedNames.add(node.text);
        }
        ts.forEachChild(node, visit);
    };

    for (const file of files) visit(file);
    return { referencedDeclarations, usedNames, contractNames };
}

/** Whether [node] declares a named member of a class or interface. */
function isMemberDeclaration(node: ts.Node): boolean {
    return ts.isMethodSignature(node) || ts.isPropertySignature(node) || isNamedMember(node);
}

const DECLARED_NAME_PARENTS = [
    ts.isMethodSignature,
    ts.isPropertySignature,
    ts.isMethodDeclaration,
    ts.isPropertyDeclaration,
    ts.isGetAccessor,
    ts.isSetAccessor,
    ts.isVariableDeclaration,
    ts.isFunctionDeclaration,
    ts.isClassDeclaration,
    ts.isInterfaceDeclaration,
    ts.isTypeAliasDeclaration,
    ts.isEnumDeclaration,
] as const;

/** Whether [node] is the name a declaration introduces. */
function isDeclarationName(node: ts.Identifier): boolean {
    const parent = node.parent;
    return DECLARED_NAME_PARENTS.some(
        (matches) => matches(parent as never) && (parent as { name?: ts.Node }).name === node,
    );
}

function hasExportModifier(node: ts.Node): boolean {
    return (ts.getModifiers(node as ts.HasModifiers) ?? []).some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    );
}

function isAbstract(node: ts.Node): boolean {
    return (ts.getModifiers(node as ts.HasModifiers) ?? []).some(
        (modifier) => modifier.kind === ts.SyntaxKind.AbstractKeyword,
    );
}

function memberName(member: ts.ClassElement | ts.TypeElement): string | undefined {
    const name = (member as { name?: ts.Node }).name;
    if (name === undefined) return undefined;
    if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isPrivateIdentifier(name)) return name.text;
    return undefined;
}

function isNamedMember(member: ts.Node): boolean {
    return (
        ts.isMethodDeclaration(member) ||
        ts.isPropertyDeclaration(member) ||
        ts.isGetAccessor(member) ||
        ts.isSetAccessor(member) ||
        ts.isPropertySignature(member) ||
        ts.isMethodSignature(member)
    );
}

/** The class's public contract: what can be called from outside the class. */
function isConstructor(member: ts.Node): boolean {
    return ts.isConstructorDeclaration(member);
}

function classMemberIsDead(member: ts.Node, facts: Facts): boolean {
    const name = memberName(member as ts.ClassElement);
    if (name === undefined || isConstructor(member) || IMPLICIT_MEMBERS.has(name)) return false;
    // An abstract member declares no implementation, so nothing can be
    // unreachable through it; the concrete overrides are what a dead contract
    // leaves behind, and each is judged below. A concrete member implementing a
    // contract production code calls is used by that call, which resolves to the
    // contract's member rather than to this one.
    if (isAbstract(member)) return false;
    if (facts.contractNames.has(name)) return !facts.usedNames.has(name);

    return !facts.referencedDeclarations.has(member);
}

function unusedInClass(
    declaration: ts.ClassDeclaration,
    file: ts.SourceFile,
    facts: Facts,
    repoRoot: string,
    findings: string[],
): void {
    if (!hasExportModifier(declaration) || declaration.name === undefined) return;

    for (const member of declaration.members) {
        if (!isNamedMember(member) || !classMemberIsDead(member, facts)) continue;
        findings.push(`${relative(file.fileName, repoRoot)}:${declaration.name.text}.${memberName(member) ?? ""}`);
    }
}

function unusedInInterface(
    declaration: ts.InterfaceDeclaration,
    file: ts.SourceFile,
    facts: Facts,
    repoRoot: string,
    findings: string[],
): void {
    if (!hasExportModifier(declaration)) return;

    for (const member of declaration.members) {
        const name = memberName(member);
        if (name === undefined || facts.usedNames.has(name)) continue;
        findings.push(`${relative(file.fileName, repoRoot)}:${declaration.name.text}.${name}`);
    }
}

/**
 * `<repo-relative path>:<Type>.<member>` for every member of an exported class or
 * interface that no production file reads. Sorted, so the baseline is stable.
 */
export function findUnusedMembers(program: ts.Program, options: UnusedMembersOptions): string[] {
    const checker = program.getTypeChecker();
    const files = program
        .getSourceFiles()
        .filter((file) => !file.isDeclarationFile && isRepoSource(file.fileName, options.repoRoot));
    const production = files.filter((file) => !isTestFile(file.fileName));
    const facts = collectFacts(checker, production);

    const findings: string[] = [];
    for (const file of production) {
        const visit = (node: ts.Node): void => {
            if (ts.isClassDeclaration(node)) unusedInClass(node, file, facts, options.repoRoot, findings);
            else if (ts.isInterfaceDeclaration(node)) unusedInInterface(node, file, facts, options.repoRoot, findings);
            ts.forEachChild(node, visit);
        };
        visit(file);
    }
    return findings.sort();
}
