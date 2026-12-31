import { app } from "../../scripts/app.js";


const NODE_TYPE = "PowerPack_MultiGroupSelector_v2";
const STATE_PROPERTY = "powerMultiGroupSelectorV2";
const MODE_ACTIVE = 0;
const MODE_BYPASS = 4;


function isSelector(node) {
    return (
        node?.comfyClass === NODE_TYPE
        || node?.type === NODE_TYPE
        || node?.constructor?.comfyClass === NODE_TYPE
    );
}


function graphGroups(node) {
    const graph = node?.graph || app.graph;

    const groups = (
        graph?._groups
        || graph?.groups
        || []
    );

    return Array.isArray(groups)
        ? groups
        : Array.from(groups || []);
}


function groupId(group, index) {
    const raw = (
        group?.id
        ?? group?._id
        ?? group?.groupId
    );

    if (
        raw !== undefined
        && raw !== null
        && String(raw) !== ""
    ) {
        return String(raw);
    }

    return `index:${index}`;
}


function groupTitle(group, index) {
    return String(
        group?.title
        ?? group?._title
        ?? `Group ${index + 1}`
    );
}


function groupRecord(group, index) {
    return {
        id: groupId(group, index),
        title: groupTitle(group, index),
    };
}


function allGroupRecords(node) {
    return graphGroups(node).map(groupRecord);
}


function resolveGroup(node, record) {
    const groups = graphGroups(node);

    // Stable ID is authoritative.
    const byId = groups.find(
        (group, index) => (
            groupId(group, index)
            === String(record?.id)
        )
    );

    if (byId) return byId;

    // Title fallback exists only for old state lacking persistent group IDs.
    return groups.find(
        (group, index) => (
            groupTitle(group, index)
            === String(record?.title || "")
        )
    ) || null;
}


function nodeBounds(node) {
    const pos = node?.pos || [0, 0];
    const size = node?.size || [0, 0];

    return {
        left: Number(pos[0] || 0),
        top: Number(pos[1] || 0),
        right: Number(pos[0] || 0) + Number(size[0] || 0),
        bottom: Number(pos[1] || 0) + Number(size[1] || 0),
    };
}


function groupBounds(group) {
    const bounding = group?.bounding;

    if (Array.isArray(bounding) && bounding.length >= 4) {
        return {
            left: Number(bounding[0] || 0),
            top: Number(bounding[1] || 0),
            right: Number(bounding[0] || 0)
                + Number(bounding[2] || 0),
            bottom: Number(bounding[1] || 0)
                + Number(bounding[3] || 0),
        };
    }

    const pos = group?._pos || group?.pos || [0, 0];
    const size = group?._size || group?.size || [0, 0];

    return {
        left: Number(pos[0] || 0),
        top: Number(pos[1] || 0),
        right: Number(pos[0] || 0) + Number(size[0] || 0),
        bottom: Number(pos[1] || 0) + Number(size[1] || 0),
    };
}


function isNodeInsideBounds(node, group) {
    const n = nodeBounds(node);
    const g = groupBounds(group);

    const centerX = (n.left + n.right) / 2;
    const centerY = (n.top + n.bottom) / 2;

    return (
        centerX >= g.left
        && centerX <= g.right
        && centerY >= g.top
        && centerY <= g.bottom
    );
}


function groupNodes(node, group) {
    group?.recomputeInsideNodes?.();

    const graph = node?.graph || app.graph;
    const collected = [];

    const addCandidate = (candidate) => {
        if (
            candidate
            && candidate !== node
            && typeof candidate.mode === "number"
            && !collected.includes(candidate)
        ) {
            collected.push(candidate);
        }
    };

    const children = group?._children;

    if (children && typeof children[Symbol.iterator] === "function") {
        for (const child of children) {
            addCandidate(child);
        }
    }

    for (const child of group?._nodes || []) {
        addCandidate(child);
    }

    for (const child of group?.nodes || []) {
        addCandidate(child);
    }

    // Geometry is only a fallback when current group membership APIs gave
    // nothing. No repeated geometry polling exists.
    if (!collected.length) {
        for (const candidate of graph?._nodes || []) {
            if (
                candidate !== node
                && isNodeInsideBounds(candidate, group)
            ) {
                addCandidate(candidate);
            }
        }
    }

    return collected;
}


function defaultState() {
    return {
        version: 2,
        groups: [],
        activeId: null,
        allOff: false,
    };
}


function normalizeState(value) {
    let parsed = value;

    if (typeof value === "string") {
        try {
            parsed = JSON.parse(value);
        } catch {
            parsed = {};
        }
    }

    const groups = Array.isArray(parsed?.groups)
        ? parsed.groups
            .map((record) => ({
                id: String(record?.id ?? ""),
                title: String(record?.title ?? ""),
            }))
            .filter((record) => record.id || record.title)
        : [];

    let activeId = (
        parsed?.activeId !== undefined
        && parsed?.activeId !== null
    )
        ? String(parsed.activeId)
        : null;

    if (
        activeId
        && !groups.some((record) => record.id === activeId)
    ) {
        activeId = groups[0]?.id || null;
    }

    if (!activeId && groups.length) {
        activeId = groups[0].id;
    }

    return {
        version: 2,
        groups,
        activeId,
        allOff: Boolean(parsed?.allOff),
    };
}


function readState(node) {
    node.properties ||= {};

    const state = normalizeState(
        node.properties[STATE_PROPERTY]
        || defaultState()
    );

    node.properties[STATE_PROPERTY] = JSON.stringify(state);
    return state;
}


function writeState(node, state) {
    node.properties ||= {};
    node.properties[STATE_PROPERTY] = JSON.stringify(
        normalizeState(state)
    );

    node.setDirtyCanvas?.(true, true);
    app.graph?.setDirtyCanvas?.(true, true);
}


function selectedResolvedGroups(node, state = readState(node)) {
    return state.groups
        .map((record) => ({
            record,
            group: resolveGroup(node, record),
        }))
        .filter((item) => item.group);
}


function activeRecord(state) {
    return (
        state.groups.find(
            (record) => record.id === state.activeId
        )
        || state.groups[0]
        || null
    );
}


function activeLabel(node) {
    const state = readState(node);
    const active = activeRecord(state);

    if (!state.groups.length) {
        return "No groups selected";
    }

    if (state.allOff) {
        return "All selected groups bypassed";
    }

    if (!active) {
        return "No active group";
    }

    const group = resolveGroup(node, active);
    return group
        ? groupTitle(
            group,
            graphGroups(node).indexOf(group)
        )
        : `${active.title} (missing)`;
}


function setNodeMode(target, mode) {
    if (!target || target.mode === mode) return;

    // Direct assignment is the same mode property serialized by ComfyUI.
    target.mode = mode;

    target.setDirtyCanvas?.(true, true);
}


function applyStateOnce(node) {
    const state = readState(node);
    const selected = selectedResolvedGroups(node, state);
    const active = activeRecord(state);

    const desiredByNode = new Map();

    for (const { record, group } of selected) {
        const shouldEnable = (
            !state.allOff
            && active
            && record.id === active.id
        );

        for (const member of groupNodes(node, group)) {
            desiredByNode.set(
                member,
                shouldEnable
                    ? MODE_ACTIVE
                    : MODE_BYPASS
            );
        }
    }

    // One synchronous write pass. The selector does nothing after this loop.
    for (const [member, mode] of desiredByNode.entries()) {
        setNodeMode(member, mode);
    }

    node.graph?.setDirtyCanvas?.(true, true);
    node.setDirtyCanvas?.(true, true);
}


function groupNodeIdSet(node, group) {
    return new Set(
        groupNodes(node, group).map(
            (member) => String(member.id)
        )
    );
}


function overlapMessage(node, records) {
    const resolved = records
        .map((record) => ({
            record,
            group: resolveGroup(node, record),
        }))
        .filter((item) => item.group);

    const conflicts = [];

    for (let i = 0; i < resolved.length; i++) {
        const leftNodes = groupNodeIdSet(
            node,
            resolved[i].group
        );

        for (let j = i + 1; j < resolved.length; j++) {
            const rightNodes = groupNodeIdSet(
                node,
                resolved[j].group
            );

            const overlaps = [...leftNodes].some(
                (id) => rightNodes.has(id)
            );

            if (overlaps) {
                conflicts.push(
                    `${resolved[i].record.title} ↔ `
                    + resolved[j].record.title
                );
            }
        }
    }

    if (!conflicts.length) return "";

    return (
        "These selected groups overlap and contain some of the same nodes:\n\n"
        + conflicts.join("\n")
        + "\n\nSelect sibling alternatives only, not a parent group "
        + "together with one of its child groups."
    );
}


function cycleActive(node, direction) {
    const state = readState(node);

    if (!state.groups.length) return;

    const current = Math.max(
        0,
        state.groups.findIndex(
            (record) => record.id === state.activeId
        )
    );

    const next = (
        current
        + direction
        + state.groups.length
    ) % state.groups.length;

    state.activeId = state.groups[next].id;
    state.allOff = false;

    writeState(node, state);
    applyStateOnce(node);
    rebuildWidgets(node);
}


function chooseActive(node, record) {
    const state = readState(node);

    if (
        !state.groups.some(
            (candidate) => candidate.id === record.id
        )
    ) {
        return;
    }

    state.activeId = record.id;
    state.allOff = false;

    writeState(node, state);
    applyStateOnce(node);
    rebuildWidgets(node);
}


function openActiveMenu(node, event) {
    const state = readState(node);

    const items = state.groups.length
        ? state.groups.map((record) => ({
            content:
                `${record.id === state.activeId ? "● " : ""}`
                + record.title,
            callback: () => chooseActive(node, record),
        }))
        : [{
            content: "No groups selected",
            disabled: true,
        }];

    new LiteGraph.ContextMenu(items, {
        event,
        title: "Choose active group",
    });
}


function setAllOff(node, allOff) {
    const state = readState(node);

    if (!state.groups.length) return;

    state.allOff = Boolean(allOff);

    if (!state.activeId) {
        state.activeId = state.groups[0].id;
    }

    writeState(node, state);
    applyStateOnce(node);
    rebuildWidgets(node);
}


function makeDialogButton(label) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;

    Object.assign(button.style, {
        minHeight: "31px",
        padding: "6px 11px",
        border: "1px solid #666",
        borderRadius: "5px",
        color: "#eee",
        background: "#303030",
        cursor: "pointer",
    });

    return button;
}


function openGroupDialog(node) {
    const records = allGroupRecords(node);
    const state = readState(node);
    const selected = new Set(
        state.groups.map((record) => record.id)
    );

    const overlay = document.createElement("div");

    Object.assign(overlay.style, {
        position: "fixed",
        inset: "0",
        zIndex: "100000",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,0.72)",
    });

    const dialog = document.createElement("div");

    Object.assign(dialog.style, {
        width: "min(680px, 92vw)",
        maxHeight: "min(760px, 90vh)",
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        padding: "14px",
        color: "#eee",
        background: "#202020",
        border: "1px solid #666",
        borderRadius: "9px",
    });

    const title = document.createElement("div");
    title.textContent = "Select mutually exclusive groups";
    title.style.fontSize = "18px";
    title.style.fontWeight = "bold";

    const help = document.createElement("div");
    help.textContent =
        "Select sibling alternative groups. Do not select a parent group "
        + "together with a child group.";
    help.style.fontSize = "12px";
    help.style.opacity = "0.8";

    const list = document.createElement("div");

    Object.assign(list.style, {
        minHeight: "130px",
        overflowY: "auto",
        padding: "6px",
        border: "1px solid #555",
        borderRadius: "6px",
        background: "#151515",
    });

    if (!records.length) {
        const empty = document.createElement("div");
        empty.textContent = "No workflow groups found";
        empty.style.padding = "8px";
        list.append(empty);
    }

    for (const record of records) {
        const row = document.createElement("label");

        Object.assign(row.style, {
            display: "flex",
            alignItems: "center",
            gap: "9px",
            padding: "6px 7px",
            cursor: "pointer",
        });

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = selected.has(record.id);

        checkbox.onchange = () => {
            if (checkbox.checked) {
                selected.add(record.id);
            } else {
                selected.delete(record.id);
            }
        };

        const label = document.createElement("span");
        label.textContent = record.title;

        row.append(checkbox, label);
        list.append(row);
    }

    const footer = document.createElement("div");

    Object.assign(footer.style, {
        display: "flex",
        justifyContent: "space-between",
        gap: "8px",
    });

    const clear = makeDialogButton("Clear");
    const cancel = makeDialogButton("Cancel");
    const apply = makeDialogButton("Apply");
    apply.style.background = "#3d5368";
    apply.style.fontWeight = "bold";

    const right = document.createElement("div");
    right.style.display = "flex";
    right.style.gap = "8px";

    clear.onclick = () => {
        selected.clear();

        for (
            const checkbox
            of list.querySelectorAll('input[type="checkbox"]')
        ) {
            checkbox.checked = false;
        }
    };

    cancel.onclick = () => overlay.remove();

    apply.onclick = () => {
        const chosen = records.filter(
            (record) => selected.has(record.id)
        );

        const conflict = overlapMessage(node, chosen);

        if (conflict) {
            alert(conflict);
            return;
        }

        const oldState = readState(node);
        const oldActiveStillSelected = chosen.some(
            (record) => record.id === oldState.activeId
        );

        const nextState = {
            version: 2,
            groups: chosen,
            activeId: oldActiveStillSelected
                ? oldState.activeId
                : chosen[0]?.id || null,
            allOff: chosen.length
                ? oldState.allOff
                : false,
        };

        writeState(node, nextState);
        overlay.remove();

        // Applying the dialog is an explicit user action, so apply once now.
        applyStateOnce(node);
        rebuildWidgets(node);
    };

    overlay.onmousedown = (event) => {
        if (event.target === overlay) {
            overlay.remove();
        }
    };

    right.append(cancel, apply);
    footer.append(clear, right);
    dialog.append(title, help, list, footer);
    overlay.append(dialog);
    document.body.append(overlay);
}


function removeDynamicWidgets(node) {
    if (!Array.isArray(node.widgets)) return;

    for (let index = node.widgets.length - 1; index >= 0; index--) {
        if (node.widgets[index]?._powerSelectorV2Dynamic) {
            node.widgets.splice(index, 1);
        }
    }
}


function addButton(node, label, callback) {
    const widget = node.addWidget(
        "button",
        label,
        null,
        callback
    );

    widget._powerSelectorV2Dynamic = true;
    widget.serialize = false;
    return widget;
}


function resizeNode(node) {
    requestAnimationFrame(() => {
        const computed = node.computeSize?.() || [360, 180];

        node.setSize?.([
            Math.max(390, node.size?.[0] || 390),
            Math.max(computed[1], 185),
        ]);

        node.setDirtyCanvas?.(true, true);
    });
}


function rebuildWidgets(node) {
    removeDynamicWidgets(node);

    addButton(
        node,
        "Select groups",
        () => openGroupDialog(node)
    );

    addButton(
        node,
        "◀ Previous group",
        () => cycleActive(node, -1)
    );

    addButton(
        node,
        activeLabel(node),
        (event) => openActiveMenu(node, event)
    );

    addButton(
        node,
        "Next group ▶",
        () => cycleActive(node, 1)
    );

    const state = readState(node);

    addButton(
        node,
        state.allOff
            ? "Enable selected group"
            : "Disable all selected groups",
        () => setAllOff(node, !readState(node).allOff)
    );

    addButton(
        node,
        state.groups.length
            ? `${state.groups.length} groups selected`
            : "No groups selected",
        () => openGroupDialog(node)
    );

    resizeNode(node);
}


function attachSelector(node) {
    if (!isSelector(node)) return;
    if (node.__powerSelectorV2Attached) return;

    node.__powerSelectorV2Attached = true;
    node.properties ||= {};

    if (!node.properties[STATE_PROPERTY]) {
        node.properties[STATE_PROPERTY] = JSON.stringify(
            defaultState()
        );
    }

    // Deliberately do not apply group modes here.
    rebuildWidgets(node);
}


app.registerExtension({
    name: "powerpack.selector.v2.explicit_actions_only",

    async nodeCreated(node) {
        attachSelector(node);
    },

    loadedGraphNode(node) {
        attachSelector(node);
    },

    async afterConfigureGraph() {
        for (const node of app.graph?._nodes || []) {
            attachSelector(node);
        }
    },
});


// Test-only exports are harmless in the browser and make regression tests
// exercise the same functions that ship to the user.
globalThis.__PowerSelectorV2Test = {
    normalizeState,
    readState,
    writeState,
    groupNodes,
    applyStateOnce,
    cycleActive,
    chooseActive,
    setAllOff,
    attachSelector,
    overlapMessage,
    resolveGroup,
};
