import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const NODE_TYPES = new Set([
    "PowerPack_MultiLoraLoader_v1",
    "PowerPack_MultiLoraLoader_v2",
]);
const ROW_HEIGHT = 24;
const LEFT_WIDTH = 34;
const RIGHT_WIDTH = 104;
const STRENGTH_ARROW_WIDTH = 22;
const STRENGTH_STEP = 0.05;
const STRENGTH_DRAG_STEP = 0.01;
const DEFAULT_STATE = {
    version: 1,
    loras: [],
    presets: [],
    currentPreset: -1,
    dirty: false,
};

async function fetchLoraNames() {
    const response = await api.fetchApi("/object_info/LoraLoader");
    if (!response.ok) {
        throw new Error(`Unable to read LoRA list: HTTP ${response.status}`);
    }
    const objectInfo = await response.json();
    const values = objectInfo?.LoraLoader?.input?.required?.lora_name?.[0];
    return Array.isArray(values)
        ? [...values].sort((a, b) => a.localeCompare(b))
        : [];
}

function hideDataWidget(widget) {
    widget.type = "hidden";
    widget.hidden = true;
    widget.disabled = true;
    widget.computeSize = () => [0, -4];
    widget.draw = () => {};
    widget.mouse = () => false;
    widget.serialize = true;
}

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function normalizeEntry(entry) {
    return {
        name: String(entry?.name || ""),
        enabled: entry?.enabled !== false,
        strength: Number.isFinite(Number(entry?.strength))
            ? Number(entry.strength)
            : Number.isFinite(Number(entry?.strength_model))
                ? Number(entry.strength_model)
                : 1.0,
    };
}

function normalizeState(value) {
    let parsed;
    try {
        parsed = JSON.parse(value || "{}");
    } catch {
        parsed = {};
    }

    if (Array.isArray(parsed)) {
        return {
            ...clone(DEFAULT_STATE),
            loras: parsed.map(normalizeEntry).filter((entry) => entry.name),
        };
    }

    return {
        version: 1,
        loras: Array.isArray(parsed?.loras)
            ? parsed.loras.map(normalizeEntry).filter((entry) => entry.name)
            : [],
        presets: Array.isArray(parsed?.presets)
            ? parsed.presets.map((preset) => ({
                name: String(preset?.name || "").trim(),
                loras: Array.isArray(preset?.loras)
                    ? preset.loras.map(normalizeEntry).filter((entry) => entry.name)
                    : [],
            })).filter((preset) => preset.name)
            : [],
        currentPreset: Number.isInteger(parsed?.currentPreset)
            ? parsed.currentPreset
            : -1,
        dirty: Boolean(parsed?.dirty),
    };
}

function readState(node) {
    return normalizeState(node._multiLoraDataWidget?.value);
}

function writeState(node) {
    if (node._multiLoraDataWidget) {
        node._multiLoraDataWidget.value = JSON.stringify(node._powerLoraState);
    }
}


function liveNodeWidth(node, fallback = 440) {
    const width = Number(node?.size?.[0]);
    return Number.isFinite(width) && width > 0
        ? width
        : fallback;
}

function fitText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let result = text;
    while (
        result.length > 3
        && ctx.measureText(result + "…").width > maxWidth
    ) {
        result = result.slice(0, -1);
    }
    return result + "…";
}

function markPresetDirty(node) {
    if (node._powerLoraState.currentPreset >= 0) {
        node._powerLoraState.dirty = true;
    }
    writeState(node);
}

function roundedStrength(value) {
    return Math.round(Number(value) * 100) / 100;
}

function setStrength(node, entry, value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return;

    entry.strength = roundedStrength(number);
    markPresetDirty(node);
    node.setDirtyCanvas(true, true);
}

function stepStrength(node, entry, direction, fine = false) {
    const step = fine ? 0.01 : STRENGTH_STEP;
    setStrength(
        node,
        entry,
        Number(entry.strength ?? 1.0) + step * direction
    );
}

function openExactStrengthDialog(node, entry, redraw = null) {
    const overlay = document.createElement("div");
    Object.assign(overlay.style, {
        position: "fixed",
        inset: "0",
        zIndex: "100001",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,0.70)",
    });

    const dialog = document.createElement("div");
    Object.assign(dialog.style, {
        width: "min(340px, 90vw)",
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
    title.textContent = "Set LoRA strength";
    title.style.fontSize = "16px";
    title.style.fontWeight = "bold";

    const input = document.createElement("input");
    input.type = "number";
    input.step = "0.01";
    input.value = String(Number(entry.strength ?? 1.0));
    Object.assign(input.style, {
        width: "100%",
        boxSizing: "border-box",
        padding: "8px 9px",
        color: "#fff",
        background: "#111",
        border: "1px solid #777",
        borderRadius: "5px",
    });

    const controls = document.createElement("div");
    Object.assign(controls.style, {
        display: "flex",
        justifyContent: "flex-end",
        gap: "8px",
    });

    const makeDialogButton = (label) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        Object.assign(button.style, {
            minHeight: "29px",
            padding: "5px 11px",
            border: "1px solid #666",
            borderRadius: "5px",
            background: "#303030",
            color: "#eee",
            cursor: "pointer",
        });
        return button;
    };

    const cancel = makeDialogButton("Cancel");
    const apply = makeDialogButton("Apply");
    apply.style.background = "#3d5368";

    const close = () => overlay.remove();
    const commit = () => {
        const value = Number(input.value);
        if (!Number.isFinite(value)) return;
        setStrength(node, entry, value);
        redraw?.();
        close();
    };

    cancel.onclick = close;
    apply.onclick = commit;
    input.onkeydown = (event) => {
        if (event.key === "Enter") commit();
        if (event.key === "Escape") close();
    };
    overlay.onmousedown = (event) => {
        if (event.target === overlay) close();
    };

    controls.append(cancel, apply);
    dialog.append(title, input, controls);
    overlay.append(dialog);
    document.body.append(overlay);

    input.focus();
    input.select();
}

function openRowMenu(node, entry, event) {
    new LiteGraph.ContextMenu(
        [
            {
                content: entry.enabled !== false ? "Disable" : "Enable",
                callback: () => {
                    entry.enabled = entry.enabled === false;
                    markPresetDirty(node);
                    rebuildNode(node);
                },
            },
            {
                content: "Set exact strength…",
                callback: () => {
                    const rowWidget = node.widgets?.find(
                        (widget) => widget?.entry === entry
                    );

                    openExactStrengthDialog(
                        node,
                        entry,
                        () => rowWidget?.triggerRedraw?.(node)
                    );
                },
            },
            null,
            {
                content: "Remove",
                callback: () => {
                    const index = node._powerLoraState.loras.indexOf(entry);
                    if (index >= 0) {
                        node._powerLoraState.loras.splice(index, 1);
                        markPresetDirty(node);
                        rebuildNode(node);
                    }
                },
            },
        ],
        {
            event,
            title: entry.name,
        }
    );
}




class PowerPackBaseWidget {
    constructor(name) {
        this.name = name;
        this.type = "custom";
        this.options = {};
        this.value = null;
        this.y = 0;
        this.last_y = 0;
        this.disabled = false;

        this.mouseDowned = null;
        this.isMouseDownedAndOver = false;
        this.hitAreas = {};
        this.downedHitAreasForMove = [];
        this.downedHitAreasForClick = [];

        // ComfyUI frontend >= 1.45 WidgetLegacy writes its host width onto
        // the shared custom-widget object after drawing. LiteGraph then uses
        // that narrowed widget.width for hit testing, although this row draws
        // across the full node width. The first arrow press works, later ones
        // are rejected before mouse() is reached, and rebuilding gives one
        // temporary working press.
        //
        // This row always derives geometry from node.size[0], so external
        // widget.width writes must be ignored.
        Object.defineProperty(this, "width", {
            configurable: true,
            get: () => undefined,
            set: () => {},
        });
    }

    triggerRedraw(node) {
        // WidgetLegacy / Nodes 2.0 attaches this hook to the widget.
        this.triggerDraw?.();

        // Retain compatibility with the legacy canvas.
        node?.setDirtyCanvas?.(true, false);
        app.canvas?.setDirty?.(true, false);
    }

    serializeValue() {
        return this.value;
    }

    clickWasWithinBounds(pos, bounds) {
        const xStart = bounds[0];
        const xEnd = xStart + (
            bounds.length > 2
                ? bounds[2]
                : bounds[1]
        );

        const clickedX = (
            pos[0] >= xStart
            && pos[0] <= xEnd
        );

        if (bounds.length === 2) {
            return clickedX;
        }

        return (
            clickedX
            && pos[1] >= bounds[1]
            && pos[1] <= bounds[1] + bounds[3]
        );
    }

    mouse(event, pos, node) {
        // This intentionally follows rgthree's real custom-widget lifecycle:
        // pointerdown -> pointermove -> pointerup. No mouse/click aliases.
        if (event.type === "pointerdown") {
            this.mouseDowned = [...pos];
            this.isMouseDownedAndOver = true;
            this.downedHitAreasForMove.length = 0;
            this.downedHitAreasForClick.length = 0;

            let anyHandled = false;

            for (const part of Object.values(this.hitAreas)) {
                if (!this.clickWasWithinBounds(pos, part.bounds)) {
                    continue;
                }

                if (part.onMove) {
                    this.downedHitAreasForMove.push(part);
                }

                if (part.onClick) {
                    this.downedHitAreasForClick.push(part);
                }

                if (part.onDown) {
                    const handled = part.onDown.apply(
                        this,
                        [event, pos, node, part]
                    );
                    anyHandled = (
                        anyHandled
                        || handled === true
                    );
                }

                part.wasMouseClickedAndIsOver = true;
            }

            const ownHandled = this.onMouseDown(
                event,
                pos,
                node
            );

            return ownHandled ?? anyHandled;
        }

        if (event.type === "pointerup") {
            if (!this.mouseDowned) {
                return true;
            }

            this.downedHitAreasForMove.length = 0;

            const wasMouseDownedAndOver =
                this.isMouseDownedAndOver;

            // Exact rgthree ordering: clear down state before callbacks.
            this.cancelMouseDown();

            let anyHandled = false;

            for (const part of Object.values(this.hitAreas)) {
                if (
                    part.onUp
                    && this.clickWasWithinBounds(
                        pos,
                        part.bounds
                    )
                ) {
                    const handled = part.onUp.apply(
                        this,
                        [event, pos, node, part]
                    );
                    anyHandled = (
                        anyHandled
                        || handled === true
                    );
                }

                part.wasMouseClickedAndIsOver = false;
            }

            for (const part of this.downedHitAreasForClick) {
                if (
                    this.clickWasWithinBounds(
                        pos,
                        part.bounds
                    )
                ) {
                    const handled = part.onClick.apply(
                        this,
                        [event, pos, node, part]
                    );
                    anyHandled = (
                        anyHandled
                        || handled === true
                    );
                }
            }

            this.downedHitAreasForClick.length = 0;

            if (wasMouseDownedAndOver) {
                const handled = this.onMouseClick(
                    event,
                    pos,
                    node
                );
                anyHandled = (
                    anyHandled
                    || handled === true
                );
            }

            const ownHandled = this.onMouseUp(
                event,
                pos,
                node
            );

            return ownHandled ?? anyHandled;
        }

        if (event.type === "pointermove") {
            this.isMouseDownedAndOver =
                Boolean(this.mouseDowned);

            if (
                this.mouseDowned
                && (
                    pos[0] < 15
                    || pos[0] > node.size[0] - 15
                    || pos[1] < this.last_y
                    || pos[1] > (
                        this.last_y
                        + LiteGraph.NODE_WIDGET_HEIGHT
                    )
                )
            ) {
                this.isMouseDownedAndOver = false;
            }

            for (const part of Object.values(this.hitAreas)) {
                if (
                    this.downedHitAreasForMove.includes(part)
                ) {
                    part.onMove.apply(
                        this,
                        [event, pos, node, part]
                    );
                }

                if (
                    this.downedHitAreasForClick.includes(part)
                ) {
                    part.wasMouseClickedAndIsOver =
                        this.clickWasWithinBounds(
                            pos,
                            part.bounds
                        );
                }
            }

            const ownHandled = this.onMouseMove(
                event,
                pos,
                node
            );

            return ownHandled ?? true;
        }

        return false;
    }

    cancelMouseDown() {
        this.mouseDowned = null;
        this.isMouseDownedAndOver = false;
        this.downedHitAreasForMove.length = 0;
    }

    onMouseDown() {}
    onMouseUp() {}
    onMouseClick() {}
    onMouseMove() {}
}


class PowerPackLoraRowWidget extends PowerPackBaseWidget {
    constructor(node, entry, index) {
        super(`lora_row_${index}`);

        this.node = node;
        this.entry = entry;
        this.value = entry;
        this.serialize = false;
        this._powerPackDynamic = true;
        this.haveMouseMovedStrength = false;

        this.hitAreas = {
            toggle: {
                bounds: [0, 0],
                onDown: this.onToggleDown,
            },
            lora: {
                bounds: [0, 0],
                onClick: this.onLoraClick,
            },
            strengthDec: {
                bounds: [0, 0],
                onClick: this.onStrengthDec,
            },
            strengthVal: {
                bounds: [0, 0],
                onClick: this.onStrengthValue,
            },
            strengthInc: {
                bounds: [0, 0],
                onClick: this.onStrengthInc,
            },
            strengthAny: {
                bounds: [0, 0],
                onMove: this.onStrengthMove,
            },
        };
    }

    computeSize() {
        return [440, ROW_HEIGHT];
    }

    draw(ctx, currentNode, ignoredWidth, y, height) {
        this.last_y = y;

        const width = liveNodeWidth(currentNode);
        const h = Math.min(
            height || ROW_HEIGHT,
            ROW_HEIGHT
        );

        const enabled = this.entry.enabled !== false;
        const rowLeft = 6;
        const rowRight = width - 6;
        const centerY = y + h / 2;

        ctx.save();

        ctx.fillStyle = enabled
            ? "#2b2b2b"
            : "#1d1d1d";
        ctx.strokeStyle = "#555";
        ctx.lineWidth = 1;
        ctx.beginPath();

        if (ctx.roundRect) {
            ctx.roundRect(
                rowLeft,
                y + 1,
                Math.max(1, rowRight - rowLeft),
                h - 2,
                5
            );
        } else {
            ctx.rect(
                rowLeft,
                y + 1,
                Math.max(1, rowRight - rowLeft),
                h - 2
            );
        }

        ctx.fill();
        ctx.stroke();

        const toggleStart = 6;
        const toggleEnd = LEFT_WIDTH;
        const switchX = 18;

        this.hitAreas.toggle.bounds = [
            toggleStart,
            toggleEnd - toggleStart,
        ];

        ctx.fillStyle = enabled
            ? "#7fc97f"
            : "#666";
        ctx.beginPath();
        ctx.arc(
            switchX,
            centerY,
            6,
            0,
            Math.PI * 2
        );
        ctx.fill();

        const strengthAreaStart =
            width - RIGHT_WIDTH - 6;
        const nameX = LEFT_WIDTH;
        const nameWidth = Math.max(
            40,
            strengthAreaStart - nameX - 7
        );

        this.hitAreas.lora.bounds = [
            nameX,
            nameWidth,
        ];

        ctx.font = "12px Arial";
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        ctx.fillStyle = enabled
            ? LiteGraph.WIDGET_TEXT_COLOR
            : "#777";

        ctx.fillText(
            fitText(
                ctx,
                String(
                    this.entry.name
                    || "Unnamed LoRA"
                ),
                nameWidth
            ),
            nameX,
            centerY
        );

        const controlX = strengthAreaStart + 2;
        const controlY = y + 3;
        const controlWidth = RIGHT_WIDTH - 8;
        const controlHeight = h - 6;
        const valueX = (
            controlX
            + STRENGTH_ARROW_WIDTH
        );
        const valueWidth = (
            controlWidth
            - STRENGTH_ARROW_WIDTH * 2
        );
        const incrementX = valueX + valueWidth;

        this.hitAreas.strengthDec.bounds = [
            controlX,
            STRENGTH_ARROW_WIDTH,
        ];
        this.hitAreas.strengthVal.bounds = [
            valueX,
            valueWidth,
        ];
        this.hitAreas.strengthInc.bounds = [
            incrementX,
            STRENGTH_ARROW_WIDTH,
        ];
        this.hitAreas.strengthAny.bounds = [
            controlX,
            controlWidth,
        ];

        ctx.fillStyle = enabled
            ? "#363636"
            : "#242424";
        ctx.strokeStyle = "#666";
        ctx.lineWidth = 1;
        ctx.beginPath();

        if (ctx.roundRect) {
            ctx.roundRect(
                controlX,
                controlY,
                controlWidth,
                controlHeight,
                4
            );
        } else {
            ctx.rect(
                controlX,
                controlY,
                controlWidth,
                controlHeight
            );
        }

        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = "#555";
        ctx.beginPath();
        ctx.moveTo(valueX, controlY + 2);
        ctx.lineTo(
            valueX,
            controlY + controlHeight - 2
        );
        ctx.moveTo(incrementX, controlY + 2);
        ctx.lineTo(
            incrementX,
            controlY + controlHeight - 2
        );
        ctx.stroke();

        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = enabled
            ? LiteGraph.WIDGET_TEXT_COLOR
            : "#777";

        ctx.fillText(
            "◀",
            controlX + STRENGTH_ARROW_WIDTH / 2,
            centerY
        );
        ctx.fillText(
            Number(
                this.entry.strength ?? 1.0
            ).toFixed(2),
            valueX + valueWidth / 2,
            centerY
        );
        ctx.fillText(
            "▶",
            incrementX + STRENGTH_ARROW_WIDTH / 2,
            centerY
        );

        ctx.restore();
    }

    onToggleDown(event, pos, node) {
        this.entry.enabled =
            this.entry.enabled === false;

        markPresetDirty(this.node);
        this.cancelMouseDown();
        this.triggerRedraw(node);
        return true;
    }

    onLoraClick(event) {
        openRowMenu(
            this.node,
            this.entry,
            event
        );
        this.cancelMouseDown();
        return true;
    }

    onStrengthDec(event, pos, node) {
        stepStrength(
            this.node,
            this.entry,
            -1,
            Boolean(event?.shiftKey)
        );
        this.triggerRedraw(node);
        return true;
    }

    onStrengthInc(event, pos, node) {
        stepStrength(
            this.node,
            this.entry,
            1,
            Boolean(event?.shiftKey)
        );
        this.triggerRedraw(node);
        return true;
    }

    onStrengthMove(event, pos, node) {
        const delta = Number(
            event?.deltaX
            ?? event?.movementX
            ?? 0
        );

        if (!Number.isFinite(delta) || delta === 0) {
            return true;
        }

        this.haveMouseMovedStrength = true;

        setStrength(
            this.node,
            this.entry,
            Number(this.entry.strength ?? 1.0)
                + delta * STRENGTH_DRAG_STEP
        );

        this.triggerRedraw(node);
        return true;
    }

    onStrengthValue() {
        if (this.haveMouseMovedStrength) {
            return true;
        }

        openExactStrengthDialog(
            this.node,
            this.entry,
            () => this.triggerRedraw(this.node)
        );
        return true;
    }

    onMouseUp() {
        this.haveMouseMovedStrength = false;
        return true;
    }
}


function createLoraRowWidget(node, entry, index) {
    return new PowerPackLoraRowWidget(
        node,
        entry,
        index
    );
}


function currentPresetLabel(node) {
    const state = node._powerLoraState;
    const preset = state.presets[state.currentPreset];
    if (!preset) return "No preset";
    return `${preset.name}${state.dirty ? " *" : ""}`;
}

function applyPreset(node, index) {
    const state = node._powerLoraState;
    if (!state.presets.length) return;

    const normalized =
        ((index % state.presets.length) + state.presets.length)
        % state.presets.length;

    state.currentPreset = normalized;
    state.loras = clone(state.presets[normalized].loras);
    state.dirty = false;
    writeState(node);
    rebuildNode(node);
}

function cyclePreset(node, direction) {
    const state = node._powerLoraState;
    if (!state.presets.length) return;

    const current =
        state.currentPreset >= 0
            ? state.currentPreset
            : direction > 0
                ? -1
                : 0;

    applyPreset(node, current + direction);
}

function openPresetMenu(node, event) {
    const state = node._powerLoraState;

    const items = state.presets.map((preset, index) => ({
        content: `${index === state.currentPreset ? "● " : ""}${preset.name}`,
        callback: () => applyPreset(node, index),
    }));

    if (state.currentPreset >= 0) {
        items.push(
            null,
            {
                content: "Delete current preset",
                callback: () => {
                    state.presets.splice(state.currentPreset, 1);
                    state.currentPreset = -1;
                    state.dirty = false;
                    writeState(node);
                    rebuildNode(node);
                },
            }
        );
    }

    new LiteGraph.ContextMenu(
        items.length
            ? items
            : [{ content: "No presets saved", disabled: true }],
        {
            event,
            title: "Power LoRA presets",
        }
    );
}

function saveCurrentAsPreset(node, event) {
    const state = node._powerLoraState;
    const currentName =
        state.currentPreset >= 0
            ? state.presets[state.currentPreset]?.name || ""
            : "";

    app.canvas.prompt(
        "Preset name",
        currentName,
        (value) => {
            const name = String(value || "").trim();
            if (!name) return;

            const existing = state.presets.findIndex(
                (preset) => preset.name.toLowerCase() === name.toLowerCase()
            );

            const snapshot = {
                name,
                loras: clone(state.loras),
            };

            if (existing >= 0) {
                state.presets[existing] = snapshot;
                state.currentPreset = existing;
            } else {
                state.presets.push(snapshot);
                state.currentPreset = state.presets.length - 1;
            }

            state.dirty = false;
            writeState(node);
            rebuildNode(node);
        },
        event
    );
}

function createPresetWidget(node) {
    const widget = {
        name: "power_preset_navigator",
        type: "custom",
        value: null,
        serialize: false,
        _powerPackDynamic: true,
        _mouseDownInside: false,

        computeSize() {
            return [440, ROW_HEIGHT];
        },

        draw(ctx, currentNode, ignoredWidth, y, height) {
            const width = liveNodeWidth(currentNode);
            const h = Math.min(
                height || ROW_HEIGHT,
                ROW_HEIGHT
            );

            const centerY = y + h / 2;
            const left = 6;
            const right = width - 6;
            const arrowWidth = 34;

            ctx.save();

            ctx.fillStyle = "#2b2b2b";
            ctx.strokeStyle = "#555";
            ctx.beginPath();

            if (ctx.roundRect) {
                ctx.roundRect(
                    left,
                    y + 1,
                    Math.max(1, right - left),
                    h - 2,
                    5
                );
            } else {
                ctx.rect(
                    left,
                    y + 1,
                    Math.max(1, right - left),
                    h - 2
                );
            }

            ctx.fill();
            ctx.stroke();

            ctx.font = "12px Arial";
            ctx.textBaseline = "middle";
            ctx.textAlign = "center";
            ctx.fillStyle = LiteGraph.WIDGET_TEXT_COLOR;

            ctx.fillText(
                "◀",
                left + arrowWidth / 2,
                centerY
            );

            ctx.fillText(
                "▶",
                right - arrowWidth / 2,
                centerY
            );

            ctx.fillText(
                fitText(
                    ctx,
                    currentPresetLabel(node),
                    Math.max(
                        20,
                        width - arrowWidth * 2 - 30
                    )
                ),
                width / 2,
                centerY
            );

            ctx.restore();
        },

        mouse(event, pos, currentNode) {
            const type = event?.type || "";

            event?.preventDefault?.();
            event?.stopPropagation?.();

            if (type === "click" || type === "dblclick") {
                return true;
            }

            if (
                type === "pointerdown"
                || type === "mousedown"
            ) {
                this._mouseDownInside = true;
                return true;
            }

            if (
                type === "pointerup"
                || type === "mouseup"
            ) {
                if (!this._mouseDownInside) {
                    return true;
                }

                this._mouseDownInside = false;

                const x = Number(pos?.[0] ?? 0);
                const width = liveNodeWidth(currentNode);

                if (x < 45) {
                    cyclePreset(node, -1);
                } else if (x > width - 45) {
                    cyclePreset(node, 1);
                } else {
                    openPresetMenu(node, event);
                }

                return true;
            }

            if (
                type === "pointercancel"
                || type === "mouseleave"
            ) {
                this._mouseDownInside = false;
                return true;
            }

            return true;
        },
    };

    Object.defineProperty(widget, "width", {
        configurable: true,
        get: () => undefined,
        set: () => {},
    });

    return widget;
}


function removeDynamicWidgets(node) {
    if (!Array.isArray(node.widgets)) return;

    for (let index = node.widgets.length - 1; index >= 0; index--) {
        if (node.widgets[index]?._powerPackDynamic) {
            node.widgets.splice(index, 1);
        }
    }
}

function setNodeHeight(node) {
    const size = node.computeSize();
    node.setSize([
        Math.max(node.size?.[0] || 440, 440),
        Math.max(size[1], 120),
    ]);
    node.setDirtyCanvas(true, true);
}


function everyLoraDisabled(node) {
    const entries = node._powerLoraState?.loras || [];
    return entries.length > 0
        && entries.every((entry) => entry.enabled === false);
}

function setEveryLoraEnabled(node, enabled) {
    for (const entry of node._powerLoraState?.loras || []) {
        // Exact same field used by each manual row toggle.
        entry.enabled = Boolean(enabled);
    }

    markPresetDirty(node);
    writeState(node);
    rebuildNode(node);
}

function hideObsoleteV2Boolean(node) {
    const obsoleteWidget = node.widgets?.find(
        (widget) => widget.name === "disable_all_loras"
    );

    if (!obsoleteWidget) return;

    // The V2 backend ignores this input. Reset it so old saved values cannot
    // confuse the UI or prompt data.
    obsoleteWidget.value = false;
    obsoleteWidget.serializeValue = async () => false;
    obsoleteWidget.type = "hidden";
    obsoleteWidget.hidden = true;
    obsoleteWidget.disabled = false;
    obsoleteWidget.computeSize = () => [0, -4];
    obsoleteWidget.draw = () => {};
    obsoleteWidget.mouse = () => false;
    obsoleteWidget.serialize = true;
}

function rebuildNode(node) {
    removeDynamicWidgets(node);

    const addButton = node.addWidget(
        "button",
        "➕ Add multiple LoRAs",
        null,
        async () => {
            try {
                showMultiSelectDialog(node, await fetchLoraNames());
            } catch (error) {
                console.error("[Power Pack]", error);
                alert(String(error));
            }
        }
    );
    addButton._powerPackDynamic = true;
    addButton.serialize = false;

    const allLorasAreOff = everyLoraDisabled(node);
    const allButton = node.addWidget(
        "button",
        allLorasAreOff
            ? "Enable all LoRAs"
            : "Disable all LoRAs",
        null,
        () => {
            setEveryLoraEnabled(
                node,
                everyLoraDisabled(node)
            );
        }
    );
    allButton._powerPackDynamic = true;
    allButton.serialize = false;

    node.addCustomWidget(createPresetWidget(node));

    const savePresetButton = node.addWidget(
        "button",
        "➕ Save current as preset",
        null,
        (event) => {
            saveCurrentAsPreset(node, event);
        }
    );
    savePresetButton._powerPackDynamic = true;
    savePresetButton.serialize = false;

    node._powerLoraState.loras.forEach((entry, index) => {
        node.addCustomWidget(createLoraRowWidget(node, entry, index));
    });

    writeState(node);
    setNodeHeight(node);
}

function styledButton(text) {
    const button = document.createElement("button");
    button.textContent = text;
    Object.assign(button.style, {
        padding: "8px 12px",
        border: "1px solid #777",
        borderRadius: "6px",
        background: "#333",
        color: "#fff",
        cursor: "pointer",
    });
    return button;
}

function showMultiSelectDialog(node, loraNames) {
    const existing = new Set(
        node._powerLoraState.loras.map((entry) => entry.name)
    );
    const selected = new Set();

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
        width: "min(820px, 92vw)",
        height: "min(760px, 88vh)",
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
    title.textContent = "Add multiple LoRAs";
    title.style.fontSize = "18px";
    title.style.fontWeight = "bold";

    const search = document.createElement("input");
    search.placeholder = "Search by filename or folder...";
    Object.assign(search.style, {
        width: "100%",
        boxSizing: "border-box",
        padding: "9px 10px",
        color: "#fff",
        background: "#111",
        border: "1px solid #777",
        borderRadius: "6px",
    });

    const status = document.createElement("div");
    status.style.fontSize = "12px";

    const list = document.createElement("div");
    Object.assign(list.style, {
        flex: "1",
        overflowY: "auto",
        padding: "6px",
        background: "#151515",
        border: "1px solid #555",
        borderRadius: "6px",
    });

    const render = () => {
        const query = search.value.trim().toLowerCase();
        const visible = loraNames.filter((name) =>
            name.toLowerCase().includes(query)
        );

        list.replaceChildren();

        for (const name of visible) {
            const alreadyAdded = existing.has(name);

            const row = document.createElement("label");
            Object.assign(row.style, {
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "5px 7px",
                opacity: alreadyAdded ? "0.45" : "1",
                cursor: alreadyAdded ? "not-allowed" : "pointer",
            });

            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.disabled = alreadyAdded;
            checkbox.checked = selected.has(name);
            checkbox.addEventListener("change", () => {
                checkbox.checked ? selected.add(name) : selected.delete(name);
                status.textContent = `${selected.size} selected`;
            });

            const label = document.createElement("span");
            label.textContent = alreadyAdded
                ? `${name} (already added)`
                : name;
            label.style.wordBreak = "break-all";

            row.append(checkbox, label);
            list.append(row);
        }

        status.textContent =
            `${selected.size} selected · ${visible.length} shown`;
    };

    const footer = document.createElement("div");
    Object.assign(footer.style, {
        display: "flex",
        justifyContent: "space-between",
        gap: "8px",
    });

    const left = document.createElement("div");
    const right = document.createElement("div");
    left.style.display = right.style.display = "flex";
    left.style.gap = right.style.gap = "8px";

    const selectVisible = styledButton("Select visible");
    const clear = styledButton("Clear");
    const cancel = styledButton("Cancel");
    const add = styledButton("Add selected");

    add.style.fontWeight = "bold";

    selectVisible.onclick = () => {
        const query = search.value.trim().toLowerCase();

        for (const name of loraNames) {
            if (
                !existing.has(name)
                && name.toLowerCase().includes(query)
            ) {
                selected.add(name);
            }
        }
        render();
    };

    clear.onclick = () => {
        selected.clear();
        render();
    };

    cancel.onclick = () => overlay.remove();

    add.onclick = () => {
        for (const name of selected) {
            node._powerLoraState.loras.push({
                name,
                enabled: true,
                strength: 1.0,
            });
        }

        markPresetDirty(node);
        overlay.remove();
        rebuildNode(node);
    };

    search.addEventListener("input", render);
    overlay.addEventListener("mousedown", (event) => {
        if (event.target === overlay) {
            overlay.remove();
        }
    });

    left.append(selectVisible, clear);
    right.append(cancel, add);
    footer.append(left, right);
    dialog.append(title, search, status, list, footer);
    overlay.append(dialog);
    document.body.append(overlay);

    render();
    search.focus();
}

app.registerExtension({
    name: "powerpack.multi_lora.canonical.v1_16.widgetlegacy_width_fix",

    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (!NODE_TYPES.has(nodeData.name)) return;

        const originalCreated = nodeType.prototype.onNodeCreated;

        nodeType.prototype.onNodeCreated = function () {
            const result = originalCreated?.apply(this, arguments);

            hideObsoleteV2Boolean(this);

            this._multiLoraDataWidget = this.widgets?.find(
                (widget) => widget.name === "lora_data"
            );

            if (this._multiLoraDataWidget) {
                hideDataWidget(this._multiLoraDataWidget);
            }

            this._powerLoraState = readState(this);
            rebuildNode(this);

            return result;
        };

        const originalConfigure = nodeType.prototype.onConfigure;

        nodeType.prototype.onConfigure = function () {
            const result = originalConfigure?.apply(this, arguments);

            queueMicrotask(() => {
                hideObsoleteV2Boolean(this);

                this._multiLoraDataWidget = this.widgets?.find(
                    (widget) => widget.name === "lora_data"
                );

                if (this._multiLoraDataWidget) {
                    hideDataWidget(this._multiLoraDataWidget);
                }

                this._powerLoraState = readState(this);
                rebuildNode(this);
            });

            return result;
        };

        const originalSerialize = nodeType.prototype.onSerialize;

        nodeType.prototype.onSerialize = function (data) {
            writeState(this);
            return originalSerialize?.call(this, data);
        };

        const originalResize = nodeType.prototype.onResize;

        nodeType.prototype.onResize = function (size) {
            const result = originalResize?.apply(this, arguments);
            this.setDirtyCanvas(true, true);
            return result;
        };
    },
});
