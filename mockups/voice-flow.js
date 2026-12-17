// Standalone interaction study. Only the optional RMS meter uses live input.
const $ = id => document.getElementById(id);
const pill = $("pill");
const bars = Array.from({length: 54}, () => $("wave").appendChild(document.createElement("i")));
const samples = [
    ["Sí, incluye las tareas y quién se encarga de cada una.", "Añadiré una tabla con responsables y tareas pendientes."],
    ["Añade también la fecha de entrega.", "De acuerdo. Incluiré una columna con las fechas de entrega."],
    ["Agrupa las tareas por equipo.", "Las agruparé por equipo y las ordenaré por fecha."],
];
let turn = 0;
let conversation = false;
let state = "idle";
let pending, quiet, preview;
let offset = {x: 0, y: 0};
let drag, suppressClick = false;
let audio, stream, analyser, buffer;
let envelope = 0;
let history = bars.map(() => 0);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
function setShown(id, shown) { $(id).toggleAttribute("hidden", !shown); }
function isShown(id) { return !$(id).hasAttribute("hidden"); }

function position() {
    const chat = $("chat");
    const width = state === "recording" ? 252 : state === "voice" ? 226 :
        state === "processing" ? 94 : state === "playing" ? 88 : 44;
    const edge = Math.min(chat.clientWidth / 2, width / 2 + 6);
    const x = chat.clientWidth / 2 + offset.x;
    const y = $("composer").getBoundingClientRect().top - chat.getBoundingClientRect().top - 35 + offset.y;
    pill.style.left = `${Math.max(edge, Math.min(chat.clientWidth - edge, x))}px`;
    pill.style.top = `${Math.max(28, Math.min(chat.clientHeight - 28, y))}px`;
}
new ResizeObserver(position).observe($("chat"));
new ResizeObserver(position).observe($("composer"));
$("center").onclick = () => { offset = {x:0,y:0}; position(); };
$("panel").onclick = () => $("panel").setAttribute("aria-pressed", String(document.querySelector("aside").classList.toggle("open")));
pill.onpointerdown = e => {
    if (e.button !== 0 || e.target.closest("#end")) return;
    suppressClick = false;
    drag = {x:e.clientX, y:e.clientY, origin:offset, pointer:e.pointerId};
    e.target.setPointerCapture(e.pointerId);
};
pill.onpointermove = e => {
    if (!drag || drag.pointer !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!suppressClick && Math.hypot(dx,dy) < 5) return;
    suppressClick = true;
    offset = {x:drag.origin.x + dx, y:drag.origin.y + dy};
    position();
};
pill.onpointerup = () => { drag = null; };
pill.onpointercancel = () => {
    if (drag) offset = drag.origin;
    drag = null;
    position();
};
pill.addEventListener("click", e => {
    if (suppressClick && e.detail) {
        suppressClick = false;
        e.stopImmediatePropagation();
    }
}, true);

function show(next) {
    state = next;
    pill.dataset.state = next;
    const capture = next === "recording" || next === "voice";
    const busy = next === "processing" || next === "playing";
    setShown("mainAction", !(conversation && next === "voice"));
    setShown("mic", !conversation && (next === "idle" || next === "recording"));
    setShown("bubbles", conversation && next === "idle");
    setShown("breath", conversation && next === "listening");
    setShown("processing", next === "processing");
    setShown("speaker", next === "playing");
    setShown("wave", capture);
    setShown("end", capture || busy);
    setShown("cross", !busy);
    setShown("square", busy);
    const action = {
        idle:conversation ? "Activar conversación" : "Iniciar dictado",
        listening:"Terminar conversación", voice:"Terminar conversación",
        recording:"Transcribir · Enter", processing:"Detener transcripción", playing:"Detener lectura",
    }[next];
    $("mainAction").title = action;
    $("mainAction").setAttribute("aria-label", action);
    $("end").title = busy ? action : conversation ? "Cancelar conversación" : "Descartar dictado";
    $("end").setAttribute("aria-label", $("end").title);
    setShown("simulate", !analyser && conversation && ["listening","voice"].includes(next));
    $("simulate").textContent = next === "voice" ? "Hacer una pausa" : "Simular voz";
    $("hint").textContent = {
        idle:conversation ? "Pulsa las burbujas para iniciar la conversación." : "Pulsa el micrófono para empezar a dictar.",
        recording:"Pulsa Enter para transcribir o la ✕ para descartar el dictado.",
        listening:quiet ? "Pausa detectada. Si sigues hablando, la frase continúa." : "Escuchando. Pulsa el círculo para terminar.",
        voice:analyser ? "Voz detectada. Haz una pausa para enviar." : "Voz simulada. La frase terminará al hacer una pausa.",
        processing:"Transcribiendo… Pulsa ■ para descartar el resultado.",
        playing:"Simulando la lectura de la respuesta. Pulsa ■ para detenerla.",
    }[next];
    position();
}

function clearTimers() {
    clearTimeout(pending);
    clearTimeout(quiet);
    clearTimeout(preview);
    pending = quiet = preview = undefined;
}
function cancel() {
    clearTimers();
    history.fill(0);
    envelope = 0;
    show("idle");
}
function resume() {
    clearTimers();
    show(conversation && $("enabled").checked ? "listening" : "idle");
}
function speak() {
    if (state !== "listening" && state !== "voice") return;
    clearTimers();
    show("voice");
    if (!analyser) preview = setTimeout(pause, 2600);
}
function pause() {
    if (state !== "voice") return;
    clearTimers();
    quiet = setTimeout(processTurn, Number($("silence").value));
    show("listening");
}
function begin() {
    if (!conversation) {
        show("recording");
        return;
    }
    show("listening");
    if (!analyser) preview = setTimeout(speak, 1600);
}
function message(text, role) {
    const item = document.createElement("div");
    item.className = role;
    item.textContent = text;
    $("thread").appendChild(item);
    $("thread").scrollTop = $("thread").scrollHeight;
}
function submit(text, reply) {
    message(text,"me");
    message(reply,"answer");
    if (!$("read").checked || !$("enabled").checked) return resume();
    show("playing");
    pending = setTimeout(resume, 4700);
}
function processTurn() {
    clearTimers();
    show("processing");
    pending = setTimeout(() => {
        const [text,reply] = samples[turn++ % samples.length];
        if (conversation || $("auto").checked) {
            submit(text, reply);
        } else {
            $("text").value += ($("text").value.trim() ? " " : "") + text;
            resizeText();
            resume();
            $("hint").textContent = "Dictado listo. Puedes editarlo y pulsar Enter para enviarlo.";
            $("text").focus();
        }
    }, 2300);
}
function resizeText() {
    $("text").style.height = "auto";
    $("text").style.height = `${$("text").scrollHeight}px`;
    $("send").disabled = !$("text").value.trim();
}
$("text").oninput = resizeText;
$("send").onclick = () => {
    const text = $("text").value.trim();
    if (!text || ["processing","recording","voice"].includes(state)) return;
    clearTimers();
    $("text").value = "";
    resizeText();
    submit(text, samples[(turn + samples.length - 1) % samples.length][1]);
};
$("mainAction").onclick = () => {
    if (state === "idle") begin();
    else if (state === "recording") processTurn();
    else if (state === "playing") resume();
    else cancel();
};
$("end").onclick = () => state === "playing" ? resume() : cancel();
$("simulate").onclick = () => state === "voice" ? pause() : speak();
document.addEventListener("keydown", e => {
    if (e.isComposing || e.repeat || !["Enter","Escape"].includes(e.key)) return;
    if (e.key === "Escape" && state !== "idle") {
        e.preventDefault();
        cancel();
    } else if (e.key === "Enter" && !e.shiftKey) {
        if (state === "recording" && e.target !== $("end")) {
            e.preventDefault();
            processTurn();
        } else if (e.target === $("text")) {
            e.preventDefault();
            $("send").click();
        }
    }
});
function mode(value) {
    conversation = value;
    $("talk").setAttribute("aria-pressed", String(value));
    $("dictate").setAttribute("aria-pressed", String(!value));
    $("silence").disabled = !value;
    $("auto").disabled = value;
    if (!value) $("auto").checked = manualAuto;
    else $("auto").checked = true;
    $("enabled").checked = true;
    setShown("pill", true);
    cancel();
}
let manualAuto = false;
$("auto").onchange = () => { manualAuto = $("auto").checked; };
$("talk").onclick = () => mode(true);
$("dictate").onclick = () => mode(false);
function applyColor(value) {
    pill.style.setProperty("--accent", value);
    $("colorPicker").value = value;
}
$("color").onchange = () => {
    const value = $("color").value;
    if (value !== "custom") $("colorPicker").value = value;
    applyColor($("colorPicker").value);
};
$("colorPicker").oninput = () => {
    $("color").value = "custom";
    applyColor($("colorPicker").value);
};
$("enabled").onchange = () => {
    cancel();
    setShown("pill", $("enabled").checked);
    if (!isShown("pill")) {
        disconnect();
        $("hint").textContent = "Voz desactivada.";
    }
};

// Optional local amplitude only: no recorder, uploaded bytes or speech API.
function disconnect() {
    stream?.getTracks().forEach(track => track.stop());
    audio?.close();
    stream = audio = analyser = buffer = undefined;
    $("input").textContent = "Usar nivel del micrófono";
    $("privacy").textContent = "Simulación sin acceso al micrófono.";
}
$("input").onclick = async () => {
    if (stream) { disconnect(); cancel(); return; }
    $("input").disabled = true;
    try {
        stream = await navigator.mediaDevices.getUserMedia({audio:true});
        if (!$("enabled").checked) { disconnect(); return; }
        audio = new AudioContext();
        await audio.resume();
        analyser = audio.createAnalyser();
        analyser.fftSize = 2048;
        buffer = new Float32Array(analyser.fftSize);
        audio.createMediaStreamSource(stream).connect(analyser);
        $("input").textContent = "Desconectar micrófono";
        $("privacy").textContent = "Micrófono activo solo para medir volumen en local. No se guarda audio. La transcripción sigue siendo simulada.";
        cancel();
    } catch {
        disconnect();
        $("privacy").textContent = "Micrófono no disponible en esta vista. Puedes seguir con la voz simulada.";
    } finally { $("input").disabled = false; }
};
window.addEventListener("pagehide", disconnect);
let frame = 0;
setInterval(() => {
    if (!["listening","recording","voice"].includes(state)) return;
    let level = 0;
    if (analyser) {
        analyser.getFloatTimeDomainData(buffer);
        let energy = 0;
        for (const sample of buffer) energy += sample * sample;
        const rms = Math.sqrt(energy / buffer.length);
        level = rms > .002 ? Math.min(1,Math.log(rms / .002) / Math.log(125)) : 0;
    } else if (state !== "listening") {
        level = Math.sin(frame * .12) ** 4 * (.25 + .75 * Math.abs(Math.sin(frame * 1.4)));
    }
    frame++;
    envelope += (level - envelope) * (level > envelope ? .8 : .3);
    if (analyser && conversation) {
        if (state === "listening" && envelope >= .24) speak();
        if (state === "voice" && envelope < .16) pause();
    }
    history.shift();
    history.push(level);
    if (isShown("wave") && (!reduced.matches || frame % 8 === 0)) {
        bars.forEach((bar,i) => bar.style.height = 2 + 2 * Math.round(10 * history[i]) + "px");
    }
}, 40);
function initOrb() {
    const breath = $("breath"), canvas = $("orbCanvas");
    const gl = canvas.getContext("webgl", { antialias: true, alpha: false });
    if (!gl) return;
    const vertexSrc = `
        attribute vec2 a_position;
        void main() { gl_Position = vec4(a_position, 0.0, 1.0); }
    `;
    const fragmentSrc = `
        precision mediump float;
        uniform vec2 u_resolution;
        uniform float u_time;
        uniform vec3 u_accent;
        float blob(vec2 p, vec2 c, float radius) {
            float sigma = radius * 0.48;
            vec2 d = p - c;
            return exp(-dot(d, d) / (2.0 * sigma * sigma));
        }
        void main() {
            vec2 p = (gl_FragCoord.xy / u_resolution) * 2.0 - 1.0;
            vec3 bg = u_accent;
            float field = 0.0;
            vec3 weighted = vec3(0.0);
            for (int i = 0; i < 5; i++) {
                float fi = float(i);
                float t = u_time * (0.52 + fi * 0.045) + fi * 1.7;
                vec2 home = vec2(cos(fi * 2.2) * 0.22, sin(fi * 1.6) * 0.20);
                vec2 c = home + vec2(cos(t + fi * 0.5) * 0.20, sin(t * 1.08 + fi) * 0.25);
                float radius = 0.38 + 0.06 * sin(fi * 2.4);
                float weight = blob(p, c, radius);
                vec3 wax = mix(u_accent, vec3(1.0), 0.34 + 0.12 * fi + 0.04 * sin(u_time * 0.4 + fi));
                field += weight;
                weighted += wax * weight;
            }
            vec3 waxColor = field > 0.0001 ? weighted / field : weighted;
            float amount = clamp((1.0 - exp(-field * 2.5)) * 1.1, 0.0, 0.94);
            vec3 color = mix(bg, waxColor, amount);
            gl_FragColor = vec4(color, 1.0);
        }
    `;
    function shader(type, source) {
        const item = gl.createShader(type);
        gl.shaderSource(item, source);
        gl.compileShader(item);
        if (!gl.getShaderParameter(item, gl.COMPILE_STATUS)) {
            gl.deleteShader(item);
            return null;
        }
        return item;
    }
    const vertex = shader(gl.VERTEX_SHADER, vertexSrc);
    const fragment = shader(gl.FRAGMENT_SHADER, fragmentSrc);
    if (!vertex || !fragment) return;
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "a_position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const time = gl.getUniformLocation(program, "u_time");
    const accent = gl.getUniformLocation(program, "u_accent");
    const resolution = gl.getUniformLocation(program, "u_resolution");
    gl.uniform2f(resolution, canvas.width, canvas.height);
    function accentRGB() {
        const raw = getComputedStyle(pill).getPropertyValue("--accent").trim();
        let hex = raw.startsWith("#") ? raw.slice(1) : "405aff";
        if (hex.length === 3) hex = [...hex].map((part) => part + part).join("");
        const value = parseInt(hex, 16);
        if (!Number.isFinite(value) || hex.length !== 6) return [64 / 255, 90 / 255, 1];
        return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
    }
    function draw(seconds) {
        const rgb = accentRGB();
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform1f(time, seconds);
        gl.uniform3f(accent, rgb[0], rgb[1], rgb[2]);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    breath.classList.add("webgl");
    draw(0.9);
    const started = performance.now();
    function tick(now) {
        if (!breath.hasAttribute("hidden")) draw(reduced.matches ? 0.9 : 0.9 + (now - started) / 1000);
        requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
}
try { initOrb(); } catch {}
function resetControls() {
    $("text").value = "";
    $("enabled").checked = true;
    $("auto").checked = false;
    $("read").checked = true;
    $("silence").value = "1200";
    $("color").value = "#405aff";
    applyColor("#405aff");
    manualAuto = false;
    resizeText();
}
resetControls();
window.addEventListener("pageshow", resetControls);
mode(false);
