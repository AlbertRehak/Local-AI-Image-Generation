import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const NODE_TYPES = new Set(["AiHoney_PowerMultiLoRA_2"]);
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
        trigger: entry?.trigger ?? null,
        source: entry?.source || "",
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
    const prefs=settings().prefs;
    for(const row of state.loras) if(prefs[row.name])row.trigger=prefs[row.name].trigger??null;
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
    syncTriggers(node);
    removeDynamicWidgets(node);

    for (const [label, action] of [["Import · screenshot / text",openImport],["Settings · triggers / mappings",openSettings]]) {
        const w=node.addWidget("button",label,null,()=>Promise.resolve(action(node)).catch(e=>alert(String(e))));
        w._powerPackDynamic=true;w.serialize=false;
    }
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
                strength: defaults(name,settings()).weight,
                trigger: defaults(name,settings()).trigger,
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
    name: "aihoney.multi.v2",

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

const catalog=[]; // Public build ships without any personal model profiles.

// V2 import logic. Only a selected local filename can be passed to the loader.
const DBKEY="AiHoney.LoRA.v2.1";
function settings(){
    const s=JSON.parse(localStorage.getItem(DBKEY)||"{}");
    return {map:{},prefs:{},...s,fallback:s.beta2?s.fallback:1,beta2:true};
}
function persist(s){localStorage.setItem(DBKEY,JSON.stringify(s))}
const suffix=/\(\s*(?:t\s+|trigger\s*=\s*)([^)]*)\)/i;
const leaf=n=>n.split(/[\\/]/).pop();
const automatic=n=>(leaf(n).match(suffix)?.[1]||"").split(",").map(x=>x.trim()).filter(Boolean).join(", ");
const num=v=>v==null||String(v).trim()===""||!Number.isFinite(Number(String(v).replace(",",".")))?null:Number(String(v).replace(",","."));
const keyOf=r=>JSON.stringify([r.name.toLowerCase().trim(),r.version?.toLowerCase().trim()||""]);
function parseResources(input){
    const out=[];
    const put=(name,w,version="")=>{
        if(typeof name==="string"&&name.trim()&&name!=="None")out.push({name:name.trim(),weight:num(w),version:String(version||"")});
    };
    function tags(t){
        for(const m of t.matchAll(/<lora:([^:>]+):([+-]?[\d.,]+)(?::[^>]*)?>/gi))put(m[1],m[2]);
    }
    const text=input.trim();
    if(/^[\[{]/.test(text)){
        let obj;
        try{obj=JSON.parse(text)}catch{}
        if(obj){
            const list=obj.resources||obj.meta?.resources||obj.civitaiResources||(Array.isArray(obj)?obj:[]);
            if(Array.isArray(list))for(const r of list){
                if(/lora/i.test(r?.type||r?.modelType||""))put(r.modelName||r.name,r.weight??r.strength,r.versionName);
            }
            if(out.length)return out;
            const graph=typeof obj.prompt==="object" ? obj.prompt:obj;
            for(const node of Object.values(graph.nodes||graph)){
                if(!node||node.mode===2||node.mode===4)continue;
                const type=node.class_type||node.type||"";
                const i=node.inputs||{}, v=node.widgets_values||[];
                if(/lora/i.test(type)){
                    if(/^LoraLoader(ModelOnly)?$/i.test(type))put(i.lora_name??v[0],i.strength_model??v[1]);
                    else if(typeof i.lora_name==="string")put(i.lora_name,i.strength_model??i.strength);
                    for(const row of Object.values(node.class_type?i:v)){
                        if(row?.on!==false&&typeof row?.lora==="string")put(row.lora,row.strength);
                        if(typeof row==="string"&&row.includes('"loras"')){
                            try{for(const r of JSON.parse(row).loras)if(r.enabled!==false)put(r.name,r.strength)}catch{}
                        }else if(typeof row==="string")tags(row);
                    }
                }
            }
            if(!out.length&&typeof obj.prompt==="string")tags(obj.prompt);
            return out;
        }
    }
    tags(text);
    if(out.length)return out;
    const lines=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    const badge=/^(.*?)\s*\bL[O0]RA\b\s*([+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+))?\s*$/i;
    for(let i=0;i<lines.length;i++){
        const line=lines[i];
        if(/^(prompt\b|other metadata|show less)/i.test(line))break;
        const m=line.match(badge);
        if(m){
            const name=m[1].trim()||lines[i-1];
            let j=i+1,w=m[2];
            if(w==null&&num(lines[j])!=null)w=lines[j++];
            const v=lines[j]||"";
            put(name,w,/^(?:show |prompt|other metadata)|\b(?:L[O0]RA|checkpoint)\b/i.test(v)?"":v);
        }
    }
    if(!out.length&&!/steps:|checkpoint|resources used|generation data/i.test(text))
        for(const line of lines){
            const m=line.match(/^(.+?)\s*(?:\||\t|:)\s*([+-]?[\d.,]+)$/);
            if(m)put(m[1],m[2]);
            else if(/\.safetensors$/i.test(line))put(line);
        }
    return out;
}
function identity(n){
    return leaf(n).replace(/\.(safetensors|ckpt|pt)$/i,"").replace(suffix,"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"");
}
function version(n){
    return n.replace(suffix,"").match(/v(\d+(?:\.\d+)?)(?!\d)/i)?.[1];
}
function tokens(n){
    return [...new Set(n.replace(suffix,"").replace(/\.safetensors$/i,"").replace(/([a-z])([A-Z])/g,"$1 $2").toLowerCase().replace(/krea(?:[ _-]*2)?|\bv\d+(?:\.\d+)?\b/g," ").match(/[\p{L}\d]{3,}/gu)||[])];
}
function resolve(r,names,s){
    const saved=s.map[keyOf(r)] || s.map[keyOf({name:r.name})];
    if(!saved){
        const same=new Set(Object.entries(s.map).filter(([k])=>{
            const [label,v]=JSON.parse(k);
            return cleanTitle(label)===cleanTitle(r.name)&&(!v||cleanTitle(v)===cleanTitle(r.version||""));
        }).map(([,n])=>n));
        if(same.size===1&&names.includes([...same][0]))return {match:[...same][0],why:"Saved",options:names};
    }
    if(saved)return {match:names.includes(saved)?saved:"",why:names.includes(saved)?"Saved":"Saved file missing",options:names};
    const profile=titles.get(cleanTitle(r.name));
    const candidates=profile?names.filter(n=>seeded(n)===profile):[];
    if(candidates.length===1){
        const n=candidates[0],local=version(leaf(n)),source=version(r.version);
        const clash=local&&source&&Number(local)!==Number(source);
        return {match:clash?"":n,why:clash?"Check version":"Notes match",options:[n,...names.filter(x=>x!==n)]};
    }
    const id=identity(r.name);
    const v=version(r.version)||version(r.name);
    const a=tokens(r.name);
    const ranked=names.map(n=>{
        const b=tokens(leaf(n)),u=version(leaf(n));
        const count=a.filter(t=>b.includes(t)).length;
        const score=2*count/(a.length+b.length||1);
        const exact=id&&identity(n)===id&&!(/[/]/.test(r.name)&&!r.name.toLowerCase().endsWith(".safetensors"));
        const clash=v!=null&&u!=null&&Number(v)!==Number(u);
        return {n,score:exact?2:score,clash};
    }).sort((a,b)=>b.score-a.score);
    const best=ranked[0], unique=best&&best.score-(ranked[1]?.score||0)>.14;
    const truncated=/…|\.\.\./.test(r.name);
    const ok=!truncated&&unique&&!best.clash&&(best.score===2&&id.length>=4||best.score===1&&a.length>=2);
    return {match:ok?best.n:"",why:ok?"Name match":best?.clash?"Check version":"Review",options:ranked.map(o=>o.n)};
}
const cleanTitle=n=>n.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"");
const titles=new Map(catalog.map(c=>[cleanTitle(c.title),c]));
const aliases=new Map(catalog.filter(c=>c.alias).map(c=>[c.alias,c]));
function seeded(n){
    const id=identity(n);
    return aliases.get(id)||titles.get(id)||catalog.find(c=>c.alias?.length>=24&&id.startsWith(c.alias)&&/^\d+$/.test(id.slice(c.alias.length)));
}
function defaults(n,s,source=""){
    const p=s.prefs[n]||{};
    const mapped=Object.keys(s.map).find(k=>s.map[k]===n&&titles.has(cleanTitle(JSON.parse(k)[0])));
    const seed=catalog.find(c=>c.title===p.profile)||seeded(n)||titles.get(cleanTitle(source))||(mapped?titles.get(cleanTitle(JSON.parse(mapped)[0])):null);
    return {trigger:p.trigger??seed?.trigger??automatic(n),weight:p.weight??seed?.weight??s.fallback,seed};
}
function syncTriggers(node){
    const s=settings();
    for(const row of node._powerLoraState.loras){
        const d=defaults(row.name,s,row.source?.split(" · ")[0]);
        if(s.prefs[row.name]?.trigger!=null||d.seed||row.trigger==null)row.trigger=d.trigger;
    }
}
function merge(state,items,s,force=false){
    const selected=new Map();
    for(const r of items){
        if(!r.match)continue;
        const prior=selected.get(r.match);
        if(!prior||prior.weight==null&&r.weight!=null)selected.set(r.match,r);
    }
    if(!selected.size&&!force)return false;
    for(const row of state.loras)row.enabled=false;
    for(const r of selected.values()){
        const pref=defaults(r.match,s,r.name);
        let row=state.loras.find(e=>e.name.replaceAll("\\","/")===r.match.replaceAll("\\","/"));
        if(!row){row={name:r.match};state.loras.push(row)}
        row.enabled=true;
        row.trigger=pref.trigger;
        row.strength=r.weight??pref.weight;
        row.source=r.name+(r.version?" · "+r.version:"");
    }
    return true;
}
function modal(title){
    const d=document.createElement("dialog");
    d.className="ahv2";
    const style=document.createElement("style");
    style.textContent=`
    dialog.ahv2{box-sizing:border-box;width:min(850px,96vw);height:min(820px,91dvh);background:#151c26;color:#eff4fa;border:1px solid #495568;border-radius:16px;padding:0;font:15px/1.45 system-ui;overflow:auto;overscroll-behavior:contain}
    .ahv2::backdrop{background:#070b12b8}
    .ahv2 *{box-sizing:border-box;overflow-wrap:anywhere}
    .ahv2 section,.ahv2 header{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    .ahv2 header{position:sticky;top:0;background:#1b2533;padding:14px 18px;z-index:2;font-size:18px}
    .ahv2 strong{flex:1}
    .ahv2 main{padding:16px}
    .ahv2 button,.ahv2 input,.ahv2 select,.ahv2 textarea{background:#29374a;color:#fff;border:1px solid #40516a;border-radius:8px;padding:10px;font:16px system-ui;max-width:100%;min-height:44px}
    .ahv2 button{cursor:pointer;touch-action:manipulation}
    .ahv2 button.primary{background:#87e0cb;color:#102637;font-weight:600}
    .ahv2 button:disabled{opacity:.5}
    .ahv2 textarea{display:block;width:100%;margin:12px 0;background:#101721}
    .ahv2 article{padding:14px;margin:12px 0;border:1px solid #334255;border-radius:12px;background:#1d2735}
    .ahv2 section{margin:8px 0}
    .ahv2 small{font-size:14px;color:#b9c9df}
    .ahv2 input[type=number]{width:106px}
    .ahv2 select,.ahv2 input[type=text]{min-width:120px;flex:1}
    .ahv2 output{display:block;color:#9be3db;padding:8px 0;white-space:pre-wrap}`;
    d.append(style);
    const head=el(d,"header");el(head,"strong",title);button(head,"Done",()=>d.close(),true);
    const body=el(d,"main");
    for(const ev of ["keydown","keyup","pointerdown","mousedown","wheel","paste"])d.addEventListener(ev,e=>e.stopPropagation());
    d.onclose=()=>d.remove();
    document.body.append(d);d.showModal();return body;
}
function el(p,t,v){const e=document.createElement(t);if(v!=null)e.textContent=v;p.append(e);return e}
function button(p,t,cb,primary=false){
    const b=el(p,"button",t);
    if(primary)b.className="primary";
    b.onclick=async()=>{try{await cb()}catch(e){alert(String(e))}};return b;
}
function field(p,type,value,change){
    const f=el(p,"input");f.type=type;f.value=value??"";
    if(type==="number")f.step="any";
    f.onchange=()=>change(f.value);return f;
}
function choose(p,names,selected,change){
    const sel=el(p,"select");
    sel.add(new Option("Choose local LoRA…",""));
    for(const n of names)sel.add(new Option(n,n));
    sel.value=selected;sel.onchange=()=>change(sel.value);
    return sel;
}
function refresh(node){
    markPresetDirty(node);rebuildNode(node);node.graph?.change?.();
}
function openImport(node){
    const body=modal("Import resources");
    const actions=el(body,"section");
    const file=el(body,"input");file.type="file";file.accept="image/*,.json,.txt";file.hidden=true;
    button(actions,"Photos / Files",()=>file.click(),true);
    const mode=el(actions,"select");
    mode.add(new Option("Auto · metadata or screenshot","auto"));
    mode.add(new Option("Screenshot OCR","ocr"));
    mode.add(new Option("Embedded metadata only","metadata"));
    const area=el(body,"textarea");area.rows=4;
    area.placeholder="Touch and hold here → Paste screenshot or text. You can also drop a file.";
    const bar=el(body,"section");
    button(bar,"Read text",()=>run(area.value),true);
    const undo=button(bar,"Undo import",()=>{
        node._powerLoraState=before;before=null;undo.disabled=true;
        node._ahLast=null;applied=false;items=[];list.replaceChildren();rebuildNode(node);node.graph?.change?.();status.textContent="Restored previous rows.";
    });undo.disabled=true;
    const status=el(body,"output"),list=el(body,"div");
    button(bar,"Test OCR",async()=>{
        if(busy)return;
        busy=true;
        status.textContent="Testing the PC OCR service…";
        try{
            const c=document.createElement("canvas");c.width=650;c.height=100;
            const ctx=c.getContext("2d");ctx.fillStyle="#222630";ctx.fillRect(0,0,c.width,c.height);
            ctx.font="28px Arial";ctx.fillStyle="#fff";ctx.fillText("Studio Light",22,59);ctx.fillText("LORA 0.75",450,59);
            const blob=await new Promise(resolve=>c.toBlob(resolve));
            const res=await api.fetchApi("/aihoney-v2/read?mode=ocr",{method:"POST",headers:{"X-AiHoney":"2","Content-Type":"application/octet-stream"},body:blob});
            if(!res.ok)throw Error("HTTP "+res.status);
            const d=await res.json();if(d.error)throw Error(d.error);
            const r=parseResources(d.text)[0];
            status.textContent=(r?.weight===.75&&/studio light/i.test(r.name)?"OCR passed":"Check OCR result")+" · "+d.text;
        }catch(e){status.textContent=String(e)}finally{busy=false}
    });
    let before=null,busy=false,items=[],names=[],s=settings();
    let applied=false;
    function commit(){
        if(!before)before=clone(node._powerLoraState);
        if(merge(node._powerLoraState,items,s,applied)){
            applied=true;refresh(node);undo.disabled=false;
        }
        node._ahLast={source:items.map(({name,version,weight})=>({name,version,weight})),text:area.value,stack:JSON.stringify(node._powerLoraState.loras),applied};
    }
    function draw(){
        list.replaceChildren();
        const count=items.filter(r=>r.match).length;
        status.textContent=items.length?`${count} matched · ${items.length-count} to review. ${applied?'Only matching files are on.':'No changes applied.'}`:"No LoRAs found. Paste Resources used or use a tighter crop. ";
        for(const r of items){
            const card=el(list,"article");
            const heading=el(card,"section");
            el(heading,"strong",r.name+"  "+(r.version||""));
            const dismiss=button(heading,"×",()=>{
                items=items.filter(x=>x!==r);
                if(applied)commit();
                else if(node._ahLast)node._ahLast.source=items.map(({name,weight,version})=>({name,weight,version}));
                draw();
                if(!items.length)status.textContent="All detections dismissed.";
            });
            dismiss.title="Dismiss detection";
            const line=el(card,"section");
            const sel=choose(line,r.options,r.pending??r.match,n=>{r.pending=n});
            button(line,"Use & remember",()=>{
                const n=sel.value;if(!n)return;
                s.map[keyOf(r)]=n;persist(s);
                r.match=n;r.why="Saved";commit();draw();
            });
            const info=el(card,"section");
            const w=r.weight??defaults(r.match,s,r.name).weight;
            el(info,"small",r.why+" · "+(r.weight==null?"Default":"Source")+" weight");
            field(info,"number",w,v=>{
                if(num(v)==null)return;
                r.weight=num(v);
                if(r.match&&applied)commit();
            });
            if(r.match){
                const label=el(info,"small",defaults(r.match,s,r.name).trigger);
                label.style.cssText="max-width:275px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
            }
            else if(r.options[0])el(card,"small","First candidate · "+r.options[0]);
        }
    }
    async function run(value){
        if(busy)return;
        busy=true;status.textContent="Reading resources…";
        try{
            let text=value;
            if(typeof value!=="string"){
                if(/\.(txt|json)$/i.test(value.name||""))text=await value.text();
                else{
                    const res=await api.fetchApi("/aihoney-v2/read?mode="+mode.value,{method:"POST",headers:{"X-AiHoney":"2","Content-Type":"application/octet-stream"},body:value});
                    if(!res.ok)throw Error("Read failed (HTTP "+res.status+"). Try a smaller crop.");
                    const data=await res.json();if(data.error)throw Error(data.error);
                    text=data.text;
                }
            }
            area.value=text;
            const source=parseResources(text);
            names=await fetchLoraNames();
            if(!body.isConnected)return;
            s=settings();items=source.map(r=>({...r,...resolve(r,names,s)}));
            before=clone(node._powerLoraState);undo.disabled=true;applied=false;
            commit();draw();
        }catch(e){status.textContent=String(e)}finally{busy=false}
    }
    area.onpaste=e=>{
        const f=e.clipboardData?.files?.[0]||Array.from(e.clipboardData?.items||[]).find(i=>i.type.startsWith("image/"))?.getAsFile();
        const t=e.clipboardData?.getData("text/plain");
        if(f||t){e.preventDefault();run(f||t)}
    };
    file.onchange=()=>{if(file.files[0])run(file.files[0]);file.value=""};
    body.ondragover=e=>e.preventDefault();
    body.ondrop=e=>{e.preventDefault();e.stopPropagation();if(e.dataTransfer.files[0])run(e.dataTransfer.files[0])};
    if(node._ahLast){
        area.value=node._ahLast.text;
        fetchLoraNames().then(n=>{
            if(busy||before)return;
            names=n;items=node._ahLast.source.map(r=>({...r,...resolve(r,names,s)}));draw();
            applied=!!node._ahLast.applied && node._ahLast.stack===JSON.stringify(node._powerLoraState.loras)
                && items.every(r=>!r.match||node._powerLoraState.loras.some(e=>e.enabled&&e.name===r.match));
            if(applied){before=clone(node._powerLoraState);draw()}
            else status.textContent="Last read · press Read text to apply again.";
        }).catch(e=>status.textContent=String(e));
    }
}
async function openSettings(node){
    const body=modal("LoRA library · Beta 2");
    const s=settings(),top=el(body,"section");
    el(top,"small","Fallback strength");
    field(top,"number",s.fallback,v=>{if(num(v)!=null){s.fallback=num(v);persist(s);drawRows()}});
    let names=[],stackOnly=false,page=0;
    async function scan(){names=await fetchLoraNames();page=0;drawRows();drawMaps()}
    button(top,"Refresh files",scan);
    const tabs=el(body,"section");
    const rowsTab=button(tabs,"All files",()=>view(false,false),true);
    const stackTab=button(tabs,"In loader",()=>view(true,false));
    const mapTab=button(tabs,"Mappings",()=>view(false,true));
    const search=field(body,"text","",()=>{});
    search.placeholder="Search name, trigger or mapping";
    search.style.width="100%";
    const rows=el(body,"div"),maps=el(body,"div");
    maps.hidden=true;
    function view(stack,mapping){
        page=0;stackOnly=stack;maps.hidden=!mapping;rows.hidden=mapping;search.hidden=mapping;
        for(const b of [rowsTab,stackTab,mapTab])b.className=b===(mapping?mapTab:stack?stackTab:rowsTab)?"primary":"";
        drawRows();
    }
    search.oninput=()=>{page=0;drawRows()};
    el(body,"small","Defaults and mappings are stored in this browser at this ComfyUI address.");
    function drawRows(){
        rows.replaceChildren();
        const active=new Map(node._powerLoraState.loras.map(r=>[r.name,r]));
        const q=search.value.toLowerCase().trim();
        const files=(stackOnly?[...active.keys()]:[...new Set([...names,...active.keys()])]).filter(n=>{
            const d=defaults(n,s);
            return [n,d.trigger,d.seed?.title,...Object.keys(s.map).filter(k=>s.map[k]===n)].join(" ").toLowerCase().includes(q);
        });
        const nav=el(rows,"section");
        page=Math.min(page,Math.max(0,Math.ceil(files.length/12)-1));
        el(nav,"strong",files.length+" files · page "+(page+1));
        if(page)button(nav,"Previous",()=>{page--;drawRows()});
        if((page+1)*12<files.length)button(nav,"Next",()=>{page++;drawRows()});
        for(const name of files.slice(page*12,page*12+12)){
            const row=active.get(name),card=el(rows,"article");
            el(card,"strong",name);
            const pref=s.prefs[name]??={};
            const d=defaults(name,s,row?.source?.split(" · ")[0]);
            const from=Object.keys(s.map).filter(k=>s.map[k]===name).map(k=>JSON.parse(k).filter(Boolean).join(" · "));
            el(card,"div",from.join(" / ")||row?.source||d.seed?.title||"");
            if(row){
                const line=el(card,"section");
                button(line,row.enabled?"On":"Off",()=>{row.enabled=!row.enabled;refresh(node);drawRows()});
                el(line,"small","Current");
                field(line,"number",row.strength,v=>{if(num(v)!=null)setStrength(node,row,num(v))});
            }else el(card,"small","Outside loader");
            const tr=el(card,"section");
            const f=field(tr,"text",d.trigger,()=>{});
            f.style.cssText="min-width:120px;max-width:290px;text-overflow:ellipsis;white-space:nowrap;overflow:hidden";
            f.placeholder="No trigger";f.title=d.trigger;
            function updateTrigger(){
                persist(s);
                f.value=defaults(name,s,row?.source?.split(" · ")[0]).trigger;f.title=f.value;
                if(row){row.trigger=f.value;refresh(node)}
                msg.textContent="Saved trigger";
            }
            button(tr,"Save default trigger",()=>{pref.trigger=f.value.trim();updateTrigger()});
            button(tr,"Reset",()=>{delete pref.trigger;updateTrigger()});
            const weights=el(card,"section");
            el(weights,"small","Default");
            const w=field(weights,"number",d.weight,()=>{});
            if(row)button(weights,"Use current",()=>{w.value=row.strength});
            button(weights,"Save default weight",()=>{
                const weight=num(w.value);if(weight==null){msg.textContent="Enter a number";return}
                pref.weight=weight;persist(s);msg.textContent="Saved weight "+weight;
            });
            button(weights,"Reset",()=>{delete pref.weight;persist(s);w.value=defaults(name,s).weight;msg.textContent="Weight reset"});
            const msg=el(card,"output");
        }
    }
    function drawMaps(){
        maps.replaceChildren();
        el(maps,"strong","Saved mappings · "+names.length+" files available");
        const add=el(maps,"article"),alias=field(add,"text","",()=>{});
        alias.placeholder="External LoRA name";
        const v=field(add,"text","",()=>{});v.placeholder="Version (blank matches all)";
        const line=el(add,"section"),sel=choose(line,names,"",()=>{});
        button(line,"Save mapping",()=>{
            if(!alias.value.trim()||!sel.value)return;
            s.map[keyOf({name:alias.value,version:v.value})]=sel.value;persist(s);drawMaps();
        });
        for(const [k,n] of Object.entries(s.map)){
            const card=el(maps,"article");
            el(card,"div",JSON.parse(k).join("  ") + (names.includes(n)?"":" · missing "+n));
            const line=el(card,"section");
            choose(line,names,n,val=>{if(val){s.map[k]=val;persist(s)}});
            button(line,"Forget",()=>{delete s.map[k];persist(s);drawMaps()});
        }
    }
    drawRows();await scan();
}
