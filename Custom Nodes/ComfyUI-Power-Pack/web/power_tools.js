import { app } from "../../scripts/app.js";

const IDS = Object.freeze({
    GROUPS: "PowerPack_FastGroupsBypasser_v1",
    SELECTOR: "PowerPack_MultiGroupSelector_v1",
    ROUTER: "PowerPack_OutputRouter_v1",
});


const CONTROLLER_TIMERS_KEY = Symbol.for(
    "powerpack.controllerTimers.v1"
);

const controllerTimers =
    globalThis[CONTROLLER_TIMERS_KEY] || new Map();

globalThis[CONTROLLER_TIMERS_KEY] = controllerTimers;

// Stop timers created by an earlier evaluation of this same canonical script.
for (const timers of controllerTimers.values()) {
    for (const timer of timers.values()) {
        clearInterval(timer);
    }
}
controllerTimers.clear();


function controllerIsInGraph(node) {
    const graph = node?.graph;
    if (!graph) return false;

    if (Array.isArray(graph._nodes)) {
        return graph._nodes.includes(node);
    }

    return graph.getNodeById?.(node.id) === node;
}


function getControllerTimerMap(node) {
    let timers = controllerTimers.get(node);

    if (!timers) {
        timers = new Map();
        controllerTimers.set(node, timers);
    }

    return timers;
}


function clearControllerTimer(node, key) {
    const timers = controllerTimers.get(node);
    const timer = timers?.get(key);

    if (timer != null) {
        clearInterval(timer);
        timers.delete(key);
    }

    if (timers && timers.size === 0) {
        controllerTimers.delete(node);
    }
}


function clearControllerTimers(node) {
    const timers = controllerTimers.get(node);

    if (timers) {
        for (const timer of timers.values()) {
            clearInterval(timer);
        }
    }

    controllerTimers.delete(node);
}


function clearEveryControllerTimer() {
    for (const [node, timers] of controllerTimers.entries()) {
        for (const timer of timers.values()) {
            clearInterval(timer);
        }

        controllerTimers.delete(node);
    }
}


function setControllerInterval(node, key, callback, delay) {
    clearControllerTimer(node, key);

    const timer = setInterval(() => {
        if (!controllerIsInGraph(node)) {
            clearControllerTimer(node, key);
            return;
        }

        callback();
    }, delay);

    getControllerTimerMap(node).set(key, timer);
    return timer;
}


function installControllerCleanup(node) {
    // Clear timer handles stored directly by older Power Pack versions.
    if (node.__powerPackSelectorTimer != null) {
        clearInterval(node.__powerPackSelectorTimer);
        node.__powerPackSelectorTimer = null;
    }

    if (node.__powerPackGroupsTimer != null) {
        clearInterval(node.__powerPackGroupsTimer);
        node.__powerPackGroupsTimer = null;
    }

    if (node.__powerPackCleanupInstalled) return;

    node.__powerPackCleanupInstalled = true;
    const previousOnRemoved = node.onRemoved;

    node.onRemoved = function () {
        clearControllerTimers(this);

        this.__powerPackGroupsAttached = false;
        this.__powerPackSelectorAttached = false;
        this.__powerPackRouterAttached = false;

        return previousOnRemoved?.apply(this, arguments);
    };
}

function matchesNode(node, id) {
    return node?.comfyClass === id || node?.type === id;
}

function findWidget(node, name) {
    return node.widgets?.find((widget) => widget.name === name);
}

function hideWidget(widget) {
    if (!widget) return;
    widget.type = "hidden";
    widget.hidden = true;
    widget.disabled = true;
    widget.computeSize = () => [0, -4];
    widget.draw = () => {};
    widget.mouse = () => false;
    widget.serialize = true;
}

function setNodeWidth(node, minimum = 360) {
    const width = Math.max(Number(node.size?.[0] || 0), minimum);
    if (node.size?.[0] !== width) {
        node.setSize([width, node.size?.[1] || 140]);
    }
}

function updateNodeHeight(node, element, minimum = 120) {
    requestAnimationFrame(() => {
        const height = Math.max(minimum, element.scrollHeight + 70);
        node.setSize([Math.max(node.size?.[0] || 360, 360), height]);
        node.setDirtyCanvas(true, true);
    });
}

function makeButton(text, className = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.className = `power-pack-button ${className}`.trim();
    return button;
}

function groupTitle(group, index) {
    return String(group?.title || group?._title || `Group ${index + 1}`);
}

function isComfyGraphNode(value) {
    if (!value || typeof value !== "object") return false;

    if (typeof LGraphNode !== "undefined" && value instanceof LGraphNode) {
        return true;
    }

    return (
        "mode" in value
        && Array.isArray(value.pos)
        && Array.isArray(value.size)
    );
}

function nodesInsideGroup(group) {
    group?.recomputeInsideNodes?.();

    // Current ComfyUI stores group contents in a Set named _children.
    // This must be checked before the older _nodes compatibility paths.
    if (
        group?._children
        && typeof group._children[Symbol.iterator] === "function"
    ) {
        const children = Array.from(group._children)
            .filter(isComfyGraphNode);

        if (children.length || group._children.size === 0) {
            return children;
        }
    }

    // Compatibility with older LiteGraph/ComfyUI group representations.
    if (Array.isArray(group?._nodes)) {
        const nodes = group._nodes.filter(isComfyGraphNode);
        if (nodes.length || group._nodes.length === 0) return nodes;
    }

    if (Array.isArray(group?.nodes)) {
        const nodes = group.nodes.filter(isComfyGraphNode);
        if (nodes.length || group.nodes.length === 0) return nodes;
    }

    // Final geometry fallback.
    const graphNodes = app.graph?._nodes || [];
    const position = group?._pos || group?.pos || [0, 0];
    const size = group?._size || group?.size || [0, 0];
    const left = position[0];
    const top = position[1];
    const right = left + size[0];
    const bottom = top + size[1];

    return graphNodes.filter((node) => {
        const centerX = node.pos[0] + node.size[0] / 2;
        const centerY = node.pos[1] + node.size[1] / 2;

        return (
            centerX >= left
            && centerX <= right
            && centerY >= top
            && centerY <= bottom
        );
    });
}

function setNodeMode(node, mode) {
    if (!node) return;

    // Direct mode assignment is how ComfyUI and rgthree apply bypass state.
    // 0 = enabled/always, 4 = bypass.
    node.mode = mode;
    node.graph?.setDirtyCanvas?.(true, true);
}



const GROUP_PRESET_STATE_VERSION = 1;


function groupPersistentId(group, index) {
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

    return "";
}


function groupRecord(group, index, enabled = null) {
    const record = {
        id: groupPersistentId(group, index),
        title: groupTitle(group, index),
    };

    if (enabled !== null) {
        record.enabled = Boolean(enabled);
    }

    return record;
}


function resolveGroupRecord(record) {
    const groups = orderedGroups();

    if (record?.id) {
        const byId = groups.find(
            (group, index) => (
                groupPersistentId(group, index)
                === String(record.id)
            )
        );

        if (byId) return byId;
    }

    return groups.find(
        (group, index) => (
            groupTitle(group, index)
            === String(record?.title || "")
        )
    ) || null;
}


function defaultGroupPresetState() {
    return {
        version: GROUP_PRESET_STATE_VERSION,
        presets: [],
        currentPreset: -1,
    };
}


function normalizeGroupPresetState(value) {
    let parsed = value;

    if (typeof parsed === "string") {
        try {
            parsed = JSON.parse(parsed || "{}");
        } catch {
            parsed = {};
        }
    }

    const presets = Array.isArray(parsed?.presets)
        ? parsed.presets
            .map((preset) => ({
                name: String(preset?.name || "").trim(),
                groups: Array.isArray(preset?.groups)
                    ? preset.groups
                        .map((record) => ({
                            id: String(record?.id || ""),
                            title: String(record?.title || ""),
                            enabled: Boolean(record?.enabled),
                        }))
                        .filter((record) => (
                            record.id || record.title
                        ))
                    : [],
            }))
            .filter((preset) => preset.name)
        : [];

    let currentPreset = Number(parsed?.currentPreset);

    if (
        !Number.isInteger(currentPreset)
        || currentPreset < 0
        || currentPreset >= presets.length
    ) {
        currentPreset = -1;
    }

    return {
        version: GROUP_PRESET_STATE_VERSION,
        presets,
        currentPreset,
    };
}


function readGroupPresetState(node) {
    const widget = (
        node._powerGroupStateWidget
        || findWidget(node, "power_group_state")
    );

    const state = normalizeGroupPresetState(
        widget?.value
        || defaultGroupPresetState()
    );

    node._powerGroupPresetState = state;
    return state;
}


function writeGroupPresetState(node) {
    const widget = (
        node._powerGroupStateWidget
        || findWidget(node, "power_group_state")
    );

    const state = normalizeGroupPresetState(
        node._powerGroupPresetState
        || defaultGroupPresetState()
    );

    node._powerGroupPresetState = state;

    if (widget) {
        widget.value = JSON.stringify(state);
        widget.callback?.(widget.value);
    }

    node.setDirtyCanvas?.(true, true);
}


function configureGroupStateWidget(node) {
    const widget = findWidget(node, "power_group_state");
    if (!widget) return;

    node._powerGroupStateWidget = widget;

    // Hidden visually, but still first-class serialized workflow state.
    widget.type = "hidden";
    widget.hidden = true;
    widget.disabled = false;
    widget.serialize = true;
    widget.computeSize = () => [0, -4];
    widget.draw = () => {};
    widget.mouse = () => false;

    widget.serializeValue = async () => {
        writeGroupPresetState(node);
        return widget.value;
    };

    readGroupPresetState(node);
    writeGroupPresetState(node);
}


function captureCurrentGroupConfiguration(node) {
    return orderedGroups().map((group, index) => (
        groupRecord(
            group,
            index,
            groupIsEnabled(group, node)
        )
    ));
}


function groupConfigurationSignature(records) {
    return records
        .map((record) => (
            `${record.id}|${record.title}|`
            + `${record.enabled ? 1 : 0}`
        ))
        .join("||");
}


function currentConfigurationMatchesPreset(node, preset) {
    if (!preset) return false;

    return (
        groupConfigurationSignature(
            captureCurrentGroupConfiguration(node)
        )
        === groupConfigurationSignature(
            preset.groups || []
        )
    );
}


function currentGroupPresetLabel(node) {
    const state = (
        node._powerGroupPresetState
        || readGroupPresetState(node)
    );

    if (state.currentPreset < 0) {
        return state.presets.length
            ? "Choose preset"
            : "No presets saved";
    }

    const preset = state.presets[state.currentPreset];

    if (!preset) return "Choose preset";

    return currentConfigurationMatchesPreset(node, preset)
        ? preset.name
        : `${preset.name} *`;
}


function applyGroupPreset(node, index) {
    const state = (
        node._powerGroupPresetState
        || readGroupPresetState(node)
    );

    const preset = state.presets[index];
    if (!preset) return;

    // Missing saved groups and newly added groups are left untouched.
    for (const record of preset.groups) {
        const group = resolveGroupRecord(record);
        if (!group) continue;

        setGroupEnabled(
            group,
            node,
            Boolean(record.enabled)
        );
    }

    state.currentPreset = index;
    writeGroupPresetState(node);

    node.__powerPackGroupSignature = "";
    rebuildGroupWidgets(node);
}


function cycleGroupPreset(node, direction) {
    const state = (
        node._powerGroupPresetState
        || readGroupPresetState(node)
    );

    if (!state.presets.length) return;

    const current = state.currentPreset >= 0
        ? state.currentPreset
        : 0;

    const next = (
        current
        + direction
        + state.presets.length
    ) % state.presets.length;

    applyGroupPreset(node, next);
}


function openGroupPresetMenu(node, event) {
    const state = (
        node._powerGroupPresetState
        || readGroupPresetState(node)
    );

    const items = state.presets.map((preset, index) => ({
        content:
            `${index === state.currentPreset ? "● " : ""}`
            + preset.name,
        callback: () => applyGroupPreset(node, index),
    }));

    if (state.currentPreset >= 0) {
        items.push(
            null,
            {
                content: "Delete current preset",
                callback: () => {
                    state.presets.splice(
                        state.currentPreset,
                        1
                    );
                    state.currentPreset = -1;
                    writeGroupPresetState(node);
                    rebuildGroupWidgets(node);
                },
            }
        );
    }

    new LiteGraph.ContextMenu(
        items.length
            ? items
            : [{
                content: "No presets saved",
                disabled: true,
            }],
        {
            event,
            title: "Power group presets",
        }
    );
}


function saveCurrentGroupPreset(node, event) {
    const state = (
        node._powerGroupPresetState
        || readGroupPresetState(node)
    );

    const currentName = (
        state.currentPreset >= 0
            ? state.presets[state.currentPreset]?.name || ""
            : ""
    );

    app.canvas.prompt(
        "Preset name",
        currentName,
        (value) => {
            const name = String(value || "").trim();
            if (!name) return;

            const existing = state.presets.findIndex(
                (preset) => (
                    preset.name.toLowerCase()
                    === name.toLowerCase()
                )
            );

            const snapshot = {
                name,
                groups: captureCurrentGroupConfiguration(node),
            };

            if (existing >= 0) {
                state.presets[existing] = snapshot;
                state.currentPreset = existing;
            } else {
                state.presets.push(snapshot);
                state.currentPreset = state.presets.length - 1;
            }

            writeGroupPresetState(node);
            rebuildGroupWidgets(node);
        },
        event
    );
}


function removeGroupWidgets(node) {
    if (!Array.isArray(node.widgets)) return;

    for (let index = node.widgets.length - 1; index >= 0; index--) {
        if (node.widgets[index]?._powerPackGroupDynamic) {
            node.widgets.splice(index, 1);
        }
    }
}

function orderedGroups() {
    return [...(app.graph?._groups || [])].sort((left, right) => {
        const leftPos = left?._pos || left?.pos || [0, 0];
        const rightPos = right?._pos || right?.pos || [0, 0];

        return (
            Number(leftPos[1] || 0) - Number(rightPos[1] || 0)
            || Number(leftPos[0] || 0) - Number(rightPos[0] || 0)
        );
    });
}

function groupIsEnabled(group, controllerNode) {
    const members = nodesInsideGroup(group).filter(
        (member) => member !== controllerNode
    );

    if (!members.length) return false;
    return members.some((member) => member.mode !== 4);
}

function setGroupEnabled(group, controllerNode, enabled) {
    for (const member of nodesInsideGroup(group)) {
        if (member === controllerNode) continue;
        setNodeMode(member, enabled ? 0 : 4);
    }

    app.graph?.setDirtyCanvas?.(true, true);
}

function groupSignature(node) {
    return orderedGroups().map((group, index) => {
        const members = nodesInsideGroup(group).filter(
            (member) => member !== node
        );

        const memberModes = members
            .map((member) => `${member.id}:${member.mode}`)
            .join(",");

        return `${groupTitle(group, index)}|${memberModes}`;
    }).join("||");
}

function rebuildGroupWidgets(node) {
    removeGroupWidgets(node);

    const groups = orderedGroups();

    const bypassAll = node.addWidget(
        "button",
        "Bypass all",
        null,
        () => {
            for (const group of groups) {
                setGroupEnabled(group, node, false);
            }

            node.__powerPackGroupSignature = "";
            rebuildGroupWidgets(node);
        }
    );
    bypassAll._powerPackGroupDynamic = true;
    bypassAll.serialize = false;

    const enableAll = node.addWidget(
        "button",
        "Enable all",
        null,
        () => {
            for (const group of groups) {
                setGroupEnabled(group, node, true);
            }

            node.__powerPackGroupSignature = "";
            rebuildGroupWidgets(node);
        }
    );
    enableAll._powerPackGroupDynamic = true;
    enableAll.serialize = false;

    const previousPreset = node.addWidget(
        "button",
        "◀ Previous preset",
        null,
        () => cycleGroupPreset(node, -1)
    );
    previousPreset._powerPackGroupDynamic = true;
    previousPreset.serialize = false;

    const presetMenu = node.addWidget(
        "button",
        currentGroupPresetLabel(node),
        null,
        (event) => openGroupPresetMenu(node, event)
    );
    presetMenu._powerPackGroupDynamic = true;
    presetMenu.serialize = false;

    const nextPreset = node.addWidget(
        "button",
        "Next preset ▶",
        null,
        () => cycleGroupPreset(node, 1)
    );
    nextPreset._powerPackGroupDynamic = true;
    nextPreset.serialize = false;

    const savePreset = node.addWidget(
        "button",
        "➕ Save current as preset",
        null,
        (event) => saveCurrentGroupPreset(node, event)
    );
    savePreset._powerPackGroupDynamic = true;
    savePreset.serialize = false;

    for (const [index, group] of groups.entries()) {
        const toggle = node.addWidget(
            "toggle",
            groupTitle(group, index),
            groupIsEnabled(group, node),
            (enabled) => {
                setGroupEnabled(
                    group,
                    node,
                    Boolean(enabled)
                );

                node.__powerPackGroupSignature = "";
                rebuildGroupWidgets(node);
            }
        );

        // Native ComfyUI/LiteGraph toggle:
        // group name on the left, switch on the right.
        toggle._powerPackGroupDynamic = true;
        toggle.serialize = false;
    }

    const computed = node.computeSize();

    node.setSize([
        Math.max(node.size?.[0] || 300, 300),
        Math.max(computed[1], 150),
    ]);

    node.setDirtyCanvas(true, true);
    node.__powerPackGroupSignature = groupSignature(node);
}


function attachGroupsBypasser(node) {
    if (node.__powerPackGroupsAttached) return;
    node.__powerPackGroupsAttached = true;

    configureGroupStateWidget(node);
    rebuildGroupWidgets(node);

    installControllerCleanup(node);

    node.__powerPackGroupsTimer = setControllerInterval(
        node,
        "groups-refresh",
        () => {
            const nextSignature = groupSignature(node);

            if (
                nextSignature
                !== node.__powerPackGroupSignature
            ) {
                rebuildGroupWidgets(node);
            }
        },
        600
    );
}


const SELECTOR_PROPERTY = "powerMultiGroupSelectorState";

function readSelectorState(node) {
    let parsed = {};

    try {
        parsed = JSON.parse(
            node.properties?.[SELECTOR_PROPERTY]
            || '{"groups":[],"activeIndex":-1}'
        );
    } catch {
        parsed = {};
    }

    const groups = Array.isArray(parsed?.groups)
        ? parsed.groups
            .map((name) => String(name || "").trim())
            .filter(Boolean)
        : [];

    let activeIndex = Number(parsed?.activeIndex);
    if (!Number.isInteger(activeIndex)) activeIndex = groups.length ? 0 : -1;
    if (!groups.length) activeIndex = -1;
    if (groups.length) {
        activeIndex = Math.max(0, Math.min(groups.length - 1, activeIndex));
    }

    const allOff = Boolean(parsed?.allOff);

    return { groups, activeIndex, allOff };
}

function writeSelectorState(node, state) {
    node.properties ||= {};
    node.properties[SELECTOR_PROPERTY] = JSON.stringify({
        groups: [...state.groups],
        activeIndex: state.activeIndex,
        allOff: Boolean(state.allOff),
    });
    node.setDirtyCanvas(true, true);
}

function groupByTitle(title) {
    return orderedGroups().find(
        (group, index) => groupTitle(group, index) === title
    );
}

function selectorActiveName(node) {
    const state = readSelectorState(node);

    if (!state.groups.length) {
        return "No groups selected";
    }

    if (state.allOff) {
        return "All selected groups off";
    }

    if (state.activeIndex < 0) {
        return "No active group";
    }

    const name = state.groups[state.activeIndex];
    return groupByTitle(name) ? name : `${name} (missing)`;
}

function applySelectorState(node) {
    const state = readSelectorState(node);

    if (!state.groups.length) {
        node.__powerPackSelectorAppliedSignature = "";
        return;
    }

    const activeName =
        state.activeIndex >= 0
            ? state.groups[state.activeIndex]
            : null;

    for (const name of state.groups) {
        const group = groupByTitle(name);
        if (!group) continue;

        setGroupEnabled(
            group,
            node,
            !state.allOff && name === activeName
        );
    }

    node.__powerPackSelectorAppliedSignature =
        selectorRuntimeSignature(node);
    node.setDirtyCanvas(true, true);
}

function selectorRuntimeSignature(node) {
    const state = readSelectorState(node);

    const selectedState = state.groups.map((name) => {
        const group = groupByTitle(name);
        if (!group) return `${name}:missing`;

        const modes = nodesInsideGroup(group)
            .filter((member) => member !== node)
            .map((member) => `${member.id}:${member.mode}`)
            .join(",");

        return `${name}:${modes}`;
    }).join("|");

    return JSON.stringify(state) + "::" + selectedState;
}

function setSelectorActiveIndex(node, index) {
    const state = readSelectorState(node);
    if (!state.groups.length) return;

    state.activeIndex =
        ((index % state.groups.length) + state.groups.length)
        % state.groups.length;
    state.allOff = false;

    writeSelectorState(node, state);
    applySelectorState(node);
    rebuildSelectorWidgets(node);
}


function setSelectorAllOff(node, allOff) {
    const state = readSelectorState(node);
    if (!state.groups.length) return;

    state.allOff = Boolean(allOff);

    if (state.activeIndex < 0) {
        state.activeIndex = 0;
    }

    writeSelectorState(node, state);
    applySelectorState(node);
    rebuildSelectorWidgets(node);
}

function cycleSelector(node, direction) {
    const state = readSelectorState(node);
    if (!state.groups.length) return;

    const current = state.activeIndex >= 0 ? state.activeIndex : 0;
    setSelectorActiveIndex(node, current + direction);
}

function openSelectorActiveMenu(node, event) {
    const state = readSelectorState(node);

    const items = state.groups.map((name, index) => ({
        content:
            `${index === state.activeIndex ? "● " : ""}`
            + name,
        callback: () => setSelectorActiveIndex(node, index),
    }));

    new LiteGraph.ContextMenu(
        items.length
            ? items
            : [{
                content: "No groups selected",
                disabled: true,
            }],
        {
            event,
            title: "Active group",
        }
    );
}

function selectorButton(text) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;

    Object.assign(button.style, {
        minHeight: "29px",
        padding: "5px 10px",
        border: "1px solid #666",
        borderRadius: "5px",
        background: "#303030",
        color: "#eee",
        cursor: "pointer",
    });

    return button;
}

function showGroupSelectionDialog(node) {
    const groups = orderedGroups();
    const state = readSelectorState(node);
    const selected = new Set(state.groups);

    const overlay = document.createElement("div");
    Object.assign(overlay.style, {
        position: "fixed",
        inset: "0",
        zIndex: "100000",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,0.70)",
    });

    const dialog = document.createElement("div");
    Object.assign(dialog.style, {
        width: "min(620px, 92vw)",
        maxHeight: "min(720px, 88vh)",
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        padding: "14px",
        color: "#eee",
        background: "#202020",
        border: "1px solid #666",
        borderRadius: "10px",
    });

    const title = document.createElement("div");
    title.textContent = "Select mutually exclusive groups";
    title.style.fontSize = "18px";
    title.style.fontWeight = "bold";

    const description = document.createElement("div");
    description.textContent =
        "Only the active group will be enabled. "
        + "All other selected groups will be bypassed.";
    description.style.fontSize = "12px";
    description.style.opacity = "0.8";

    const list = document.createElement("div");
    Object.assign(list.style, {
        flex: "1",
        minHeight: "120px",
        overflowY: "auto",
        padding: "6px",
        background: "#151515",
        border: "1px solid #555",
        borderRadius: "6px",
    });

    if (!groups.length) {
        const empty = document.createElement("div");
        empty.textContent = "No workflow groups found";
        empty.style.padding = "8px";
        empty.style.opacity = "0.7";
        list.append(empty);
    }

    for (const [index, group] of groups.entries()) {
        const name = groupTitle(group, index);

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
        checkbox.checked = selected.has(name);
        checkbox.onchange = () => {
            checkbox.checked
                ? selected.add(name)
                : selected.delete(name);
        };

        const label = document.createElement("span");
        label.textContent = name;

        row.append(checkbox, label);
        list.append(row);
    }

    const footer = document.createElement("div");
    Object.assign(footer.style, {
        display: "flex",
        justifyContent: "space-between",
        gap: "8px",
    });

    const clear = selectorButton("Clear");
    const right = document.createElement("div");
    right.style.display = "flex";
    right.style.gap = "8px";

    const cancel = selectorButton("Cancel");
    const apply = selectorButton("Apply");
    apply.style.fontWeight = "bold";
    apply.style.background = "#3d5368";

    clear.onclick = () => {
        selected.clear();
        for (const checkbox of list.querySelectorAll('input[type="checkbox"]')) {
            checkbox.checked = false;
        }
    };

    cancel.onclick = () => overlay.remove();

    apply.onclick = () => {
        const oldState = readSelectorState(node);
        const oldActiveName =
            oldState.groups[oldState.activeIndex] || null;

        const orderedSelected = groups
            .map((group, index) => groupTitle(group, index))
            .filter((name) => selected.has(name));

        let activeIndex = orderedSelected.indexOf(oldActiveName);
        if (activeIndex < 0) {
            activeIndex = orderedSelected.length ? 0 : -1;
        }

        writeSelectorState(node, {
            groups: orderedSelected,
            activeIndex,
            allOff: oldState.allOff,
        });

        overlay.remove();
        applySelectorState(node);
        rebuildSelectorWidgets(node);
    };

    overlay.onmousedown = (event) => {
        if (event.target === overlay) overlay.remove();
    };

    right.append(cancel, apply);
    footer.append(clear, right);
    dialog.append(title, description, list, footer);
    overlay.append(dialog);
    document.body.append(overlay);
}

function createSelectorNavigatorWidget(node) {
    return {
        name: "power_multi_group_selector_navigator",
        type: "custom",
        value: null,
        serialize: false,
        _powerPackSelectorDynamic: true,
        _mouseDownInside: false,

        computeSize() {
            return [
                Math.max(node.size?.[0] || 320, 320),
                26,
            ];
        },

        draw(ctx, currentNode, width, y, height) {
            const h = Math.min(height || 26, 26);
            const centerY = y + h / 2;
            const left = 6;
            const right = width - 6;
            const arrowWidth = 36;
            const activeName = selectorActiveName(currentNode);
            const selectorState = readSelectorState(currentNode);
            const hasActiveGroup =
                selectorState.groups.length > 0
                && !selectorState.allOff;

            ctx.save();

            ctx.fillStyle = "#2b2b2b";
            ctx.strokeStyle = "#555";
            ctx.lineWidth = 1;
            ctx.beginPath();

            if (ctx.roundRect) {
                ctx.roundRect(left, y + 1, right - left, h - 2, 5);
            } else {
                ctx.rect(left, y + 1, right - left, h - 2);
            }

            ctx.fill();
            ctx.stroke();

            // Green active marker, matching the Power Pack visual language.
            ctx.fillStyle = hasActiveGroup ? "#7fc97f" : "#666";
            ctx.beginPath();
            ctx.arc(left + 12, centerY, 5, 0, Math.PI * 2);
            ctx.fill();

            ctx.font = "12px Arial";
            ctx.textBaseline = "middle";
            ctx.fillStyle = LiteGraph.WIDGET_TEXT_COLOR;

            ctx.textAlign = "center";
            ctx.fillText("◀", left + arrowWidth, centerY);
            ctx.fillText("▶", right - arrowWidth / 2, centerY);

            let label = activeName;
            const maxWidth = width - 130;
            while (
                label.length > 3
                && ctx.measureText(label + "…").width > maxWidth
            ) {
                label = label.slice(0, -1);
            }
            if (label !== activeName) label += "…";

            ctx.fillText(label, width / 2, centerY);
            ctx.restore();
        },

        mouse(event, pos, currentNode) {
            const type = event?.type || "";

            event?.preventDefault?.();
            event?.stopPropagation?.();

            if (type === "pointerdown" || type === "mousedown") {
                this._mouseDownInside = true;
                return true;
            }

            if (type === "pointerup" || type === "mouseup" || type === "click") {
                if (!this._mouseDownInside && type !== "click") return true;
                this._mouseDownInside = false;

                const x = pos[0];

                if (x < 75) {
                    cycleSelector(currentNode, -1);
                } else if (x > currentNode.size[0] - 55) {
                    cycleSelector(currentNode, 1);
                } else {
                    openSelectorActiveMenu(currentNode, event);
                }

                return true;
            }

            return true;
        },
    };
}

function removeSelectorWidgets(node) {
    if (!Array.isArray(node.widgets)) return;

    for (let index = node.widgets.length - 1; index >= 0; index--) {
        if (node.widgets[index]?._powerPackSelectorDynamic) {
            node.widgets.splice(index, 1);
        }
    }
}

function rebuildSelectorWidgets(node) {
    removeSelectorWidgets(node);

    const selectGroups = node.addWidget(
        "button",
        "Select groups",
        null,
        () => showGroupSelectionDialog(node)
    );
    selectGroups._powerPackSelectorDynamic = true;
    selectGroups.serialize = false;

    node.addCustomWidget(createSelectorNavigatorWidget(node));

    const state = readSelectorState(node);

    const allOffButton = node.addWidget(
        "button",
        state.allOff ? "Enable selected group" : "Disable all groups",
        null,
        () => {
            setSelectorAllOff(node, !readSelectorState(node).allOff);
        }
    );
    allOffButton._powerPackSelectorDynamic = true;
    allOffButton.serialize = false;

    const status = node.addWidget(
        "button",
        state.groups.length
            ? `${state.groups.length} selected`
            : "No groups selected",
        null,
        () => showGroupSelectionDialog(node)
    );
    status._powerPackSelectorDynamic = true;
    status.serialize = false;

    const computed = node.computeSize();
    node.setSize([
        Math.max(node.size?.[0] || 320, 320),
        Math.max(computed[1], 105),
    ]);
    node.setDirtyCanvas(true, true);
}

function attachMultiGroupSelector(node) {
    if (!node.__powerPackSelectorAttached) {
        node.__powerPackSelectorAttached = true;
        installControllerCleanup(node);

        node.properties ||= {};

        if (!node.properties[SELECTOR_PROPERTY]) {
            node.properties[SELECTOR_PROPERTY] =
                '{"groups":[],"activeIndex":-1,"allOff":false}';
        }
    }

    // Loading or reopening a workflow never changes group modes.
    // Workflow JSON already stores each node's mode. The selector acts only
    // when the user explicitly clicks an arrow, menu item, or all-off button.
    rebuildSelectorWidgets(node);
}


function routeTargetNames(node, outputIndex) {
    const links = node.outputs?.[outputIndex]?.links || [];
    const names = [];
    for (const linkId of links) {
        const link = node.graph?.links?.[linkId] || app.graph?.links?.[linkId];
        const target = node.graph?.getNodeById?.(link?.target_id) || app.graph?.getNodeById?.(link?.target_id);
        if (target) names.push(target.title || target.type || `Node ${target.id}`);
    }
    return [...new Set(names)];
}

function attachOutputRouter(node) {
    if (node.__powerPackRouterAttached) return;
    node.__powerPackRouterAttached = true;

    const routeWidget = findWidget(node, "route");
    hideWidget(routeWidget);

    const root = document.createElement("div");
    root.className = "power-pack-root power-pack-router";
    const previous = makeButton("◀", "arrow");
    const select = document.createElement("select");
    select.className = "power-pack-route-select";
    const next = makeButton("▶", "arrow");
    root.append(previous, select, next);

    let signature = "";
    const connectedIndices = () => {
        const result = [];
        for (let index = 0; index < 16; index++) {
            if ((node.outputs?.[index]?.links || []).length) result.push(index);
        }
        return result;
    };
    const choices = () => connectedIndices().length ? connectedIndices() : [...Array(16).keys()];
    const targetLabel = (index) => {
        const names = routeTargetNames(node, index);
        if (!names.length) return `Route ${index + 1}`;
        if (names.length === 1) return names[0];
        return `${names[0]} +${names.length - 1}`;
    };
    const getSelected = () => {
        const value = Math.max(0, Math.min(15, Number(routeWidget?.value || 0)));
        const available = choices();
        return available.includes(value) ? value : available[0];
    };
    const setSelected = (index) => {
        if (routeWidget) {
            routeWidget.value = index;
            routeWidget.callback?.(index);
        }
        select.value = String(index);
        node.setDirtyCanvas(true, true);
    };
    const render = () => {
        const available = choices();
        const newSignature = available.map((index) => `${index}:${targetLabel(index)}`).join("|");
        if (newSignature !== signature) {
            signature = newSignature;
            select.replaceChildren();
            for (const index of available) {
                const option = document.createElement("option");
                option.value = String(index);
                option.textContent = targetLabel(index);
                select.append(option);
                if (node.outputs?.[index]) {
                    node.outputs[index].label = targetLabel(index);
                    node.outputs[index].name = targetLabel(index);
                }
            }
        }
        setSelected(getSelected());
    };
    const move = (direction) => {
        const available = choices();
        const current = getSelected();
        let position = available.indexOf(current);
        if (position < 0) position = 0;
        position = (position + direction + available.length) % available.length;
        setSelected(available[position]);
    };

    previous.onclick = () => move(-1);
    next.onclick = () => move(1);
    select.onchange = () => setSelected(Number(select.value));

    const domWidget = node.addDOMWidget("power_router_ui", "POWER_PACK_UI", root, {
        hideOnZoom: false,
        getMinHeight: () => 42,
        getHeight: () => 42,
    });
    domWidget.serialize = false;
    setNodeWidth(node, 400);
    updateNodeHeight(node, root, 120);
    render();

    installControllerCleanup(node);

    setControllerInterval(
        node,
        "router-refresh",
        render,
        600
    );
}

function attachNode(node) {
    const isGroups = matchesNode(node, IDS.GROUPS);
    const isRouter = matchesNode(node, IDS.ROUTER);

    if (isGroups || isRouter) {
        installControllerCleanup(node);
    }

    if (isGroups) attachGroupsBypasser(node);
    if (isRouter) attachOutputRouter(node);
}

function injectStyles() {
    if (document.getElementById("power-pack-tools-v12-styles")) return;
    const style = document.createElement("style");
    style.id = "power-pack-tools-v12-styles";
    style.textContent = `
        .power-pack-root { width:100%; box-sizing:border-box; padding:6px; display:flex; flex-direction:column; gap:6px; font-family:Arial,sans-serif; color:var(--fg-color,#ddd); }
        .power-pack-button,.power-pack-root button { min-height:28px; border:1px solid #666; border-radius:5px; background:#303030; color:#eee; cursor:pointer; padding:4px 9px; }
        .power-pack-button.primary { background:#3d5368; }
        .power-pack-button.arrow { flex:0 0 34px; padding:3px; }
        .power-pack-two-buttons { display:grid; grid-template-columns:1fr 1fr; gap:5px; }
        .power-pack-group-rows { display:flex; flex-direction:column; gap:4px; }
        .power-pack-group-row { display:flex; align-items:center; gap:7px; min-height:29px; padding:3px 5px; border:1px solid #555; border-radius:5px; background:#272727; }
        .power-pack-group-row button { flex:1; min-width:0; text-align:left; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; background:transparent; border-color:transparent; }
        .power-pack-router { display:flex; flex-direction:row; align-items:center; gap:5px; }
        .power-pack-route-select { flex:1 1 auto; min-width:0; height:30px; border:1px solid #666; border-radius:5px; background:#222; color:#eee; padding:3px 7px; }
        .power-pack-empty { padding:6px; opacity:.75; font-size:12px; }
    `;
    document.head.append(style);
}

app.registerExtension({
    name: "powerpack.tools.v1_19.group_presets",

    async setup() {
        injectStyles();
    },

    async beforeConfigureGraph() {
        clearEveryControllerTimer();
    },

    async nodeCreated(node) {
        injectStyles();
        attachNode(node);
    },

    loadedGraphNode(node) {
        attachNode(node);
    },

    async afterConfigureGraph() {
        for (const node of app.graph?._nodes || []) {
            attachNode(node);
        }
    },
});
