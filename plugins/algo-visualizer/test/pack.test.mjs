import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateSnapshot} from '../snapshot.mjs';
import {projectGraph} from '../projection.js';

const cli = fileURLToPath(new URL('../pack.mjs', import.meta.url));
const example = fileURLToPath(new URL('../examples/analysis-contract/', import.meta.url));
const source = readFileSync(join(example, 'algorithm.cjs'), 'utf8');
const original = readFileSync(join(example, 'analysis.json'), 'utf8');

function run(root, name = 'analysis.json', reject = false) {
    const result = spawnSync(process.execPath, [cli, root, name], {encoding: 'utf8', maxBuffer: 4 * 1024 * 1024});
    if (result.error) throw result.error;
    if (reject) {
        assert.equal(result.status, 1);
        assert.equal(result.stdout, '');
        return;
    }
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    const snapshot = JSON.parse(result.stdout);
    assert.equal(JSON.stringify(validateSnapshot(snapshot)), result.stdout);
    return snapshot;
}

function temporary(t) {
    const dir = mkdtempSync(join(tmpdir(), 'algo-pack-'));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    writeFileSync(join(dir, 'analysis.json'), original);
    return dir;
}

function checkBindings({data, freshness, files}) {
    assert.equal(Object.keys(files).length, data.entries.filter(e => e.kind === 'file').length);
    for (const name of Object.keys(files)) assert.equal(freshness[name], 'same');
    for (const section of data.sections) {
        assert.ok(section.binding, section.id);
        for (const node of [...section.nodes, ...(section.groups || [])]) {
            if (node.id) assert.ok(node.binding, node.id);
            if (node.callee) assert.ok(node.callee.binding, node.id);
        }
        if (section.layout !== 'graph') continue;
        const expanded = new Set(section.groups?.map(group => group.id));
        assert.deepEqual(projectGraph(section, expanded), section);
        const folded = projectGraph(section);
        const ids = new Set(folded.nodes.map(node => node.id));
        assert.ok(ids.has(folded.entry));
        for (const {from, to} of folded.edges) assert.ok(ids.has(from) && ids.has(to));
    }
}

test('analysis-contract: CLI, round-trip, linked pseudocode and collapsed groups', () => {
    const snapshot = run(example, join(example, 'analysis.json'));
    checkBindings(snapshot);
    assert.deepEqual(snapshot.files, {'algorithm.cjs': source});
    for (const block of snapshot.data.pseudocode) assert.ok(block.binding, block.id);
    const graph = projectGraph(snapshot.data.sections.find(s => s.id === 'sum-positive'));
    assert.equal(graph.entry, 'validation');
    assert.ok(graph.nodes.find(n => n.id === graph.entry).collapsed);
});

test('geometry: all 15 files and 54 function graphs', {skip: !process.env.ALGO_EXAMPLES}, () => {
    const snapshot = run(join(process.env.ALGO_EXAMPLES, 'geometry'));
    assert.equal(Object.keys(snapshot.files).length, 15);
    assert.equal(snapshot.data.sections.filter(s => s.layout === 'graph').length, 54);
    checkBindings(snapshot);
});

test('server reconstructs all untrusted fields solely from the listed sources', () => {
    const snapshot = run(example);
    snapshot.freshness = {'algorithm.cjs': 'unavailable'};
    snapshot.data.sections[0].binding = {forged: true};
    snapshot.data.pseudocode[0].bindingError = 'forged';
    snapshot.files['algorithm.cjs'] = '\uFEFF' + source.replaceAll('\n', '\r\n');
    const clean = validateSnapshot(snapshot);
    assert.equal(clean.freshness['algorithm.cjs'], 'same');
    assert.ok(clean.data.sections[0].binding.start);
    assert.equal(clean.data.pseudocode[0].bindingError, undefined);
    snapshot.files['algorithm.cjs'] = source + source;
    const broken = validateSnapshot(snapshot);
    assert.equal(broken.freshness['algorithm.cjs'], 'changed');
    assert.ok(broken.data.sections[0].bindingError);
    assert.ok(broken.data.pseudocode[0].bindingError);
    delete snapshot.files['algorithm.cjs'];
    assert.equal(validateSnapshot(snapshot).freshness['algorithm.cjs'], 'unavailable');
    snapshot.files.secret = 'no';
    assert.throws(() => validateSnapshot(snapshot));
    delete snapshot.files.secret;
    snapshot.data.sections[0].extra = true;
    assert.throws(() => validateSnapshot(snapshot));
});

test('does not execute listed code or include unlisted files', t => {
    const root = temporary(t);
    writeFileSync(join(root, 'secret'), 'unlisted');
    writeFileSync(join(root, 'algorithm.cjs'), 'throw Error("never run");\n' + source);
    const snapshot = run(root);
    assert.deepEqual(snapshot.freshness, {'algorithm.cjs': 'changed'});
    assert.deepEqual(Object.keys(snapshot.files), ['algorithm.cjs']);
});

test('missing files, binary, invalid UTF-8, direct and intermediate symlinks are unavailable', t => {
    const root = temporary(t);
    const file = join(root, 'algorithm.cjs');
    for (const input of [null, Buffer.of(0xff), 'a\0b', 'link', 'parent']) {
        if (input === 'link') {
            rmSync(file);
            symlinkSync(join(example, 'algorithm.cjs'), file);
        } else if (input === 'parent') {
            symlinkSync(example, join(root, 'sub'), 'dir');
            writeFileSync(join(root, 'analysis.json'), original.replaceAll('algorithm.cjs', 'sub/algorithm.cjs'));
        } else if (input !== null) writeFileSync(file, input);
        const snapshot = run(root);
        assert.deepEqual(snapshot.files, {});
        assert.deepEqual(Object.values(snapshot.freshness), ['unavailable']);
        assert.ok(snapshot.data.sections[0].bindingError);
        assert.ok(snapshot.data.pseudocode[0].bindingError);
    }
});

test('rejects escaping paths, forged schema, invalid JSON encoding and excess bytes without stdout', t => {
    const root = temporary(t);
    mkdirSync(join(root, 'nested'));
    run(join(root, 'nested'), '../analysis.json', true);
    for (const bad of ['../file', '/absolute', 'x\\y', 'a//b', './file', 'C:secret']) {
        const data = JSON.parse(original.replaceAll('algorithm.cjs', () => JSON.stringify(bad).slice(1, -1)));
        assert.throws(() => validateSnapshot({data, files: {}}));
    }
    const file = join(root, 'algorithm.cjs');
    writeFileSync(file, 'a'.repeat(3 * 1024 * 1024 + 1));
    run(root, undefined, true);
    writeFileSync(file, '"'.repeat(2 * 1024 * 1024));
    run(root, undefined, true);
    writeFileSync(join(root, 'analysis.json'), Buffer.of(0xff));
    run(root, undefined, true);
});
