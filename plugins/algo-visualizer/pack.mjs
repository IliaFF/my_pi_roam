import {closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import core from './analysis.mjs';

const MAX_BYTES = 3 * 1024 * 1024;
const SIZE_ERROR = 'Размер снимка или входного файла превышает 3 МиБ';
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});

function serialize(value) {
    const json = JSON.stringify(value);
    if (Buffer.byteLength(json) > MAX_BYTES) throw new Error(SIZE_ERROR);
    return json;
}

function checkLimits(data) {
    if (data.entries.length > 1024 || data.sections.length > 1024) throw new Error('Слишком много файлов или разделов');
    for (const {path: name} of data.entries) {
        if (name.length > 4096 || name.split('/').length > 64 || /[\uD800-\uDFFF]/u.test(name)) throw new Error('Недопустимый путь');
    }
    for (const graph of [data.overview, ...data.sections]) {
        if (graph.nodes.length > 1024 || graph.edges?.length > 4096 || graph.nodes.some(n => n.row > 2048 || n.column > 2048)) {
            throw new Error('Слишком большой граф или список');
        }
    }
    if (Array.isArray(data.pseudocode) && data.pseudocode.some(block => block.blankLines > 256)) throw new Error('Слишком много пустых строк');
}

function build(data, supplied) {
    const files = Object.create(null), freshness = Object.create(null);
    const sources = new Map();
    for (const entry of data.entries) {
        if (entry.kind !== 'file') continue;
        const name = entry.path;
        freshness[name] = 'unavailable';
        if (!Object.hasOwn(supplied, name)) continue;
        const raw = supplied[name];
        if (typeof raw !== 'string' || /[\0\uD800-\uDFFF]/u.test(raw)) throw new Error('Ожидается исходный текст UTF-8');
        files[name] = raw;
        freshness[name] = core.digest(raw) === entry.sha256 ? 'same' : 'changed';
        sources.set(name, core.indexSource(raw));
    }
    if (Object.keys(supplied).some(name => !sources.has(name))) throw new Error('В снимке есть неописанный файл');

    // Bound repeated anchor searches independently of the serialized byte budget.
    let work = 512 * 1024 * 1024;
    function resolve(file, section) {
        const source = sources.get(file);
        if (!source) {
            const missing = item => ({...item, bindingError: 'Файл недоступен'});
            const result = missing(section);
            result.nodes = section.nodes.map(missing);
            if (section.groups) result.groups = section.groups.map(missing);
            return result;
        }
        work -= source.source.length * (1 + section.nodes.length + (section.groups?.length || 0));
        if (work < 0) throw new Error('Слишком много привязок к большим файлам');
        return core.resolveSection(source, section);
    }
    function bind(item) {
        const {binding, bindingError} = resolve(item.file, {range: item.range, nodes: []});
        return binding ? {...item, binding} : {...item, bindingError};
    }
    data.sections = data.sections.map(section => {
        const result = resolve(section.file, section);
        for (const node of result.nodes) if (node.callee) node.callee = bind(node.callee);
        return result;
    });
    if (Array.isArray(data.pseudocode)) data.pseudocode = data.pseudocode.map(bind);
    return {data, files, freshness};
}

// Server entry point. Input is a JSON value, never a path. Recompute all derived
// fields; only discard them in locations where the packer itself writes them.
export function validateSnapshot(snapshot) {
    const {data, files} = JSON.parse(serialize(snapshot));
    if (!files || typeof files !== 'object' || Array.isArray(files)) throw new Error('Ожидается объект files');
    function strip(item) {
        delete item.binding;
        delete item.bindingError;
    }
    for (const section of data.sections) {
        strip(section);
        for (const node of section.nodes) {
            strip(node);
            if (node.callee) strip(node.callee);
        }
        if (Array.isArray(section.groups)) section.groups.forEach(strip);
    }
    if (Array.isArray(data.pseudocode)) data.pseudocode.forEach(strip);
    core.validateAnalysis(data);
    checkLimits(data);
    const result = build(data, files);
    serialize(result);
    return result;
}

// On Linux pin each parent while opening the next component (openat via
// /proc/self/fd). Never follow a project symlink, including at the leaf.
function readText(root, name, budget) {
    let directory = root;
    let parent, fd;
    try {
        const parts = name.split('/');
        const leaf = parts.pop();
        for (const part of parts) {
            const next = path.join(directory, part);
            if (process.platform === 'linux') {
                const child = openSync(next, constants.O_DIRECTORY | constants.O_NOFOLLOW);
                if (parent !== undefined) closeSync(parent);
                parent = child;
                directory = `/proc/self/fd/${child}`;
            } else {
                if (!lstatSync(next).isDirectory()) throw new Error('Недопустимый каталог');
                directory = next;
            }
        }
        const file = path.join(directory, leaf);
        if (!lstatSync(file).isFile()) throw new Error('Ожидается обычный файл');
        fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        const stat = fstatSync(fd);
        if (!stat.isFile()) throw new Error('Ожидается обычный файл');
        if (stat.size > budget.left) throw new RangeError(SIZE_ERROR);
        const bytes = Buffer.allocUnsafe(stat.size + 1);
        let count = 0;
        while (count < bytes.length) {
            const n = readSync(fd, bytes, count, bytes.length - count, null);
            if (!n) break;
            count += n;
        }
        if (count !== stat.size) throw new Error('Размер файла изменился');
        budget.left -= count;
        const text = decoder.decode(bytes.subarray(0, count));
        if (text.includes('\0')) throw new Error('Двоичный файл');
        return text;
    } finally {
        if (fd !== undefined) closeSync(fd);
        if (parent !== undefined) closeSync(parent);
    }
}

function pack(root, analysis) {
    const name = path.relative(root, path.resolve(root, analysis)).split(path.sep).join('/');
    if (!name || name.split('/').includes('..') || /[\\:\x00-\x1f]/.test(name)) throw new Error('Нужен путь к JSON внутри ROOT');
    const base = realpathSync(root);
    if (process.platform !== 'linux') return packDirectory(base, name);
    const fd = openSync(base, constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
        return packDirectory(`/proc/self/fd/${fd}`, name);
    } finally {
        closeSync(fd);
    }
}

function packDirectory(base, name) {
    const data = core.parseAnalysis(readText(base, name, {left: MAX_BYTES}));
    checkLimits(data);
    const files = Object.create(null);
    const budget = {left: MAX_BYTES};
    for (const entry of data.entries) {
        if (entry.kind !== 'file') continue;
        try {
            files[entry.path] = readText(base, entry.path, budget);
        } catch (error) {
            // Missing, unsafe or non-text sources degrade to unavailable.
            if (error instanceof RangeError) throw error;
        }
    }
    return serialize(build(data, files));
}

// Node before 22.18 lacks import.meta.main. The skill directory may be a symlink.
if (import.meta.main ?? (process.argv[1] && path.basename(process.argv[1]) === 'pack.mjs'
    && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)) {
    try {
        if (process.argv.length !== 4) throw new Error('node pack.mjs ROOT ANALYSIS_JSON');
        process.stdout.write(pack(process.argv[2], process.argv[3]));
    } catch (error) {
        console.error(error.message.slice(0, 512));
        process.exitCode = 1;
    }
}
