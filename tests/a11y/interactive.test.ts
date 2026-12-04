/**
 * Static accessibility lint: every raw interactive RN element in app/ and components/
 * must declare an accessibilityRole, plus a label where the role needs one.
 *  - Pressable / Touchable*: accessibilityRole AND (accessibilityLabel | accessibilityLabelledBy)
 *    — unless it spreads props ({...rest}), which we can't see through.
 *  - TextInput: accessibilityLabel (or labelledBy) — ui/Input supplies it for you.
 *  - Switch: accessibilityLabel.
 * Prefer the shared primitives in components/ui, which do this for you.
 */
import fs from 'fs';
import path from 'path';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const parser = require('@babel/parser');

const ROOT = path.join(__dirname, '../..');
const DIRS = ['app', 'components'];
const PRESSABLES = new Set(['Pressable', 'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback', 'TouchableNativeFeedback']);

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return walk(p);
    return /\.tsx$/.test(d.name) ? [p] : [];
  });
}

type Attr = { type: string; name?: { name: string }; argument?: unknown };
interface Node { type: string; [k: string]: any }

function visit(node: any, fn: (n: Node) => void) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach((n) => visit(n, fn)); return; }
  if (typeof node.type === 'string') fn(node);
  for (const k of Object.keys(node)) {
    if (k === 'loc' || k === 'start' || k === 'end') continue;
    visit(node[k], fn);
  }
}

export function lintFile(file: string): string[] {
  const src = fs.readFileSync(file, 'utf8');
  const ast = parser.parse(src, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
  const problems: string[] = [];
  visit(ast.program, (n) => {
    if (n.type !== 'JSXOpeningElement' || n.name.type !== 'JSXIdentifier') return;
    const name: string = n.name.name;
    const attrs: Attr[] = n.attributes;
    const has = (a: string) => attrs.some((x) => x.type === 'JSXAttribute' && x.name?.name === a);
    const spreads = attrs.some((x) => x.type === 'JSXSpreadAttribute');
    // Touch target heuristic: a Pressable should declare a min size (min-h-/min-w-), hitSlop, or an explicit style.
    if (name === 'Pressable' && !/min-h-|min-w-|hitSlop|style=/.test(src.slice(n.start, n.end))) {
      problems.push(`${path.relative(ROOT, file)}:${n.loc.start.line} <Pressable> has no min size / hitSlop (44pt target)`);
    }
    const where = `${path.relative(ROOT, file)}:${n.loc.start.line} <${name}>`;
    if (PRESSABLES.has(name)) {
      if (!has('accessibilityRole') && !spreads) problems.push(`${where} missing accessibilityRole`);
      if (!has('accessibilityLabel') && !has('accessibilityLabelledBy') && !spreads) problems.push(`${where} missing accessibilityLabel`);
    } else if (name === 'TextInput') {
      if (!has('accessibilityLabel') && !has('accessibilityLabelledBy') && !spreads) problems.push(`${where} missing accessibilityLabel`);
    } else if (name === 'Switch') {
      if (!has('accessibilityLabel') && !spreads) problems.push(`${where} missing accessibilityLabel`);
    }
  });
  return problems;
}

describe('a11y: interactive elements', () => {
  const files = DIRS.flatMap((d) => walk(path.join(ROOT, d)));

  it('scans a meaningful number of files', () => {
    expect(files.length).toBeGreaterThan(30);
  });

  it('every Pressable/Touchable/TextInput/Switch has role + label', () => {
    expect(files.flatMap(lintFile)).toEqual([]);
  });

  it('the linter actually catches violations', () => {
    const tmp = path.join(require('os').tmpdir(), 'a11y-fixture.tsx');
    fs.writeFileSync(tmp, "export const X = () => (<><Pressable onPress={f} /><TextInput /><Switch /></>);");
    expect(lintFile(tmp).length).toBe(5);
    fs.unlinkSync(tmp);
  });
});
