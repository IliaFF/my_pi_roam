export function projectGraph(section, expanded = new Set()) {
    const folded = (section.groups || []).filter(group => group.id && !expanded.has(group.id));
    const owner = new Map(folded.flatMap(group => group.nodes.map(id => [id, group.id])));
    const nodes = section.nodes.filter(node => !owner.has(node.id));
    for (const group of folded) {
        const members = section.nodes.filter(node => group.nodes.includes(node.id));
        const first = [...members].sort((a, b) => a.row - b.row || a.column - b.column)[0];
        nodes.push({...group, row: first.row, column: first.column, kind: 'action', collapsed: true,
            summary: group.summary + ` · Свернуто: ${members.length} узлов, условий: ${members.filter(node => node.kind === 'condition').length}, выходов: ${members.filter(node => node.kind === 'exit').length}.`});
    }
    const edges = [], seen = new Set();
    for (const edge of section.edges) {
        const from = owner.get(edge.from) || edge.from, to = owner.get(edge.to) || edge.to;
        if (from === to && edge.from !== edge.to) continue;
        const key = JSON.stringify([from, to, edge.label]);
        if (!seen.has(key)) { edges.push({...edge, from, to}); seen.add(key); }
    }
    return {...section, nodes, edges, entry: owner.get(section.entry) || section.entry};
}
