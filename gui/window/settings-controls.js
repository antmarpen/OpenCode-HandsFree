const ui = require("@opencode/ui");

function rowProps(id, title, description) {
    const props = { key: id, id, title };
    if (description !== undefined && description !== null && description !== "") {
        props.description = description;
    }
    return props;
}

function textRow(rt, opts) {
    return ui.settingsRow(
        rowProps(opts.id, opts.title, opts.description),
        ui.box(
            {
                key: `${opts.id}-field-box`,
                w: opts.width || 260,
                shrink: true,
            },
            [
                ui.field({
                    key: `${opts.id}-field`,
                    editor: opts.editor,
                    label: opts.title,
                    placeholder: opts.placeholder || undefined,
                    secure: opts.secure === true,
                    w: "full",
                }),
            ]
        )
    );
}

function sliderRow(rt, opts) {
    return ui.settingsRow(
        rowProps(opts.id, opts.title, opts.description),
        ui.row({ key: `${opts.id}-slider-row`, gap: 12, align: "center", shrink: true }, [
            ui.box({ key: `${opts.id}-slider-box`, w: opts.width || 220, shrink: true }, [
                ui.slider({
                    key: `${opts.id}-slider`,
                    label: opts.title,
                    value: opts.value,
                    min: opts.min,
                    max: opts.max,
                    step: opts.step,
                    onChange: (event) =>
                        opts.onChange(
                            event && Number.isFinite(event.numberValue)
                                ? event.numberValue
                                : event && event.value
                        ),
                }),
            ]),
            ui.box(
                {
                    key: `${opts.id}-field-box`,
                    w: opts.fieldWidth || 80,
                    shrink: true,
                },
                [
                    ui.field({
                        key: `${opts.id}-field`,
                        editor: opts.editor,
                        label: opts.title,
                        placeholder: opts.placeholder || undefined,
                        w: "full",
                    }),
                ]
            ),
        ])
    );
}

function numberRow(rt, opts) {
    return ui.settingsRow(
        rowProps(opts.id, opts.title, opts.description),
        ui.box(
            {
                key: `${opts.id}-field-box`,
                w: opts.width || 120,
                shrink: true,
            },
            [
                ui.field({
                    key: `${opts.id}-field`,
                    editor: opts.editor,
                    label: opts.title,
                    placeholder: opts.placeholder || undefined,
                    w: "full",
                }),
            ]
        )
    );
}

function switchRow(rt, opts) {
    return ui.settingsRow(
        rowProps(opts.id, opts.title, opts.description),
        ui.switch({
            key: `${opts.id}-switch`,
            label: opts.title,
            checked: opts.checked === true,
            disabled: opts.disabled === true,
            onChange: (event) => opts.onChange(event && event.checked === true),
        })
    );
}

function colorRow(rt, opts) {
    return ui.settingsRow(
        rowProps(opts.id, opts.title, opts.description),
        ui.row({ key: `${opts.id}-color-row`, gap: 8, align: "center", shrink: true }, [
            ui.box({
                key: `${opts.id}-swatch`,
                w: 22,
                h: 22,
                radius: 11,
                fill: opts.color,
                border: "border-strong",
            }),
            ui.box({ key: `${opts.id}-field-box`, w: opts.width || 128, shrink: true }, [
                ui.field({
                    key: `${opts.id}-hex-field`,
                    editor: opts.editor,
                    label: opts.title,
                    placeholder: opts.placeholder || "#405aff",
                    secure: false,
                    mono: true,
                    w: "full",
                }),
            ]),
        ])
    );
}

function selectRow(rt, opts) {
    return ui.settingsRow(
        rowProps(opts.id, opts.title, opts.description),
        ui.select({
            key: `${opts.id}-select`,
            label: opts.title,
            value: opts.value,
            options: opts.options,
            disabled: opts.disabled === true,
            onChange: (event) => opts.onChange(event && event.value !== undefined ? event.value : ""),
        })
    );
}

function pickerRow(rt, opts) {
    const options = Array.isArray(opts.options) ? opts.options : [];
    const current = options.find((option) => option.value === opts.value);
    const label =
        (current ? current.label : opts.value ? opts.valueLabel : "") ||
        opts.value ||
        opts.placeholder ||
        opts.title;
    const trigger = ui.row(
        {
            key: `${opts.id}-trigger`,
            role: "button",
            label: opts.title,
            focusable: true,
            shrink: true,
            gap: 4,
            align: "center",
            px: 4,
            py: 2,
            radius: 6,
            hover: "surface-hover",
            hoverTransition: "instant",
            onPress: () => {
                if (opts.loading !== true) void opts.onOpen();
            },
        },
        [
            ui.text(label, {
                size: 13,
                weight: "regular",
                lineHeight: 20,
                color: current || opts.valueLabel || opts.value ? "text-base" : "text-muted",
                truncate: true,
                maxW: 240,
            }),
            opts.loading === true
                ? ui.loader({ key: `${opts.id}-loading`, size: 12 })
                : ui.icon("chevron-down", {
                      key: `${opts.id}-chevron`,
                      size: 14,
                      color: "icon-weak",
                  }),
        ]
    );
    return ui.settingsRow(rowProps(opts.id, opts.title, opts.description), trigger);
}

function secretRow(rt, opts) {
    const status = opts.configured
        ? rt.I18n.T("settings.keySet")
        : rt.I18n.T("settings.keyMissing");
    const description = opts.description
        ? `${opts.description} · ${status}`
        : status;
    const children = [
        ui.box(
            {
                key: `${opts.id}-field-box`,
                w: 200,
                shrink: true,
            },
            [
                ui.field({
                    key: `${opts.id}-field`,
                    editor: opts.editor,
                    label: opts.title,
                    placeholder: "sk-...",
                    secure: true,
                    w: "full",
                }),
            ]
        ),
        ui.iconButton({
            key: `${opts.id}-save`,
            icon: "check",
            label: rt.I18n.T("settings.save"),
            help: rt.I18n.T("settings.save"),
            size: "small",
            variant: "neutral",
            onPress: () => opts.onSave(),
        }),
    ];
    if (opts.configured) {
        children.push(
            ui.iconButton({
                key: `${opts.id}-remove`,
                icon: "trash",
                label: rt.I18n.T("settings.remove"),
                help: rt.I18n.T("settings.remove"),
                size: "small",
                variant: "ghost",
                onPress: () => opts.onRemove(),
            })
        );
    }
    return ui.settingsRow(
        rowProps(opts.id, opts.title, description),
        ui.row({ key: `${opts.id}-control`, gap: 8, align: "center", shrink: true }, children)
    );
}

function buttonRow(rt, opts) {
    return ui.settingsRow(
        rowProps(opts.id, opts.title, opts.description),
        ui.row(
            {
                key: `${opts.id}-button`,
                role: "button",
                label: opts.title,
                focusable: true,
                shrink: true,
                px: 10,
                py: 5,
                radius: 6,
                hover: "surface-hover",
                hoverTransition: "instant",
                onPress: () => {
                    if (opts.loading !== true) void opts.onPress();
                },
            },
            [
                opts.loading === true
                    ? ui.loader({ key: `${opts.id}-loading`, size: 12 })
                    : ui.text(opts.buttonLabel || opts.title, { size: 13, weight: "medium" }),
            ]
        )
    );
}

module.exports = {
    textRow,
    numberRow,
    sliderRow,
    switchRow,
    colorRow,
    selectRow,
    pickerRow,
    secretRow,
    buttonRow,
    rowProps,
};
