import core from './analysis.mjs';

const MAX_BYTES = 3 * 1024 * 1024;
const SIZE_ERROR = 'Размер снимка или входного файла превышает 3 МиБ';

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
export {MAX_BYTES, SIZE_ERROR, serialize, checkLimits, build};
