import {closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import core from './analysis.mjs';
import {MAX_BYTES, SIZE_ERROR, serialize, checkLimits, build} from "./snapshot.mjs";
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});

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
