import assert from 'node:assert/strict'
import { readdirSync, readFileSync, realpathSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import test from 'node:test'
import ts from 'typescript'

// The app emits dist/blue-code/*.js, the standalone build emits dist/*.js.
const root = realpathSync(basename(__dirname) === 'blue-code' ? resolve(__dirname, '../../src/blue-code') : dirname(__dirname))

test('BLUE Code imports only its own files and Node builtins', () => {
  function check(file: string, specifier: ts.Node): void {
    const where = relative(root, file)
    assert.ok(ts.isStringLiteralLike(specifier), where + ' needs a literal module name')
    const name = specifier.text
    if (isBuiltin(name) || (where === 'imports.test.ts' && name === 'typescript')) return
    assert.match(name, /^\.{1,2}\//, where + ' imports ' + name)
    const path = relative(root, resolve(dirname(file), name))
    assert.ok(!isAbsolute(path) && path.split(sep)[0] !== '..', where + ' imports ' + name)
  }

  function scan(dir: string): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git' || (dir === root && entry.name === 'dist')) continue
      const file = join(dir, entry.name)
      assert.ok(!entry.isSymbolicLink(), relative(root, file) + ' must stay inside BLUE Code')
      if (entry.isDirectory()) { scan(file); continue }
      if (!/\.[cm]?[jt]sx?$/.test(file)) continue
      const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
      function visit(node: ts.Node): void {
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
          if (node.moduleSpecifier) check(file, node.moduleSpecifier)
        } else if (ts.isExternalModuleReference(node)) check(file, node.expression)
        else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) check(file, node.argument.literal)
        else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) check(file, node.arguments[0])
        ts.forEachChild(node, visit)
      }
      visit(source)
    }
  }
  scan(root)
})
