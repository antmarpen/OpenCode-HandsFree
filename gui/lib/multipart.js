const { utf8Bytes, concatBytes } = require("./base64");

function headerDisposition(name, filename, contentType) {
    let value = `Content-Disposition: form-data; name="${name}"`;
    if (filename) {
        value += `; filename="${filename}"`;
    }
    if (contentType) {
        value += `\r\nContent-Type: ${contentType}`;
    }
    return value;
}

/** Builds a multipart/form-data body as bytes; Psychoscript has no FormData. */
function buildMultipart(boundary, fields, file) {
    const parts = [];
    for (const [name, value] of fields) {
        parts.push(utf8Bytes(`--${boundary}\r\n${headerDisposition(name)}\r\n\r\n${String(value)}\r\n`));
    }
    if (file) {
        parts.push(
            utf8Bytes(
                `--${boundary}\r\n${headerDisposition(file.field, file.filename, file.contentType)}\r\n\r\n`
            )
        );
        parts.push(file.bytes);
        parts.push(utf8Bytes("\r\n"));
    }
    parts.push(utf8Bytes(`--${boundary}--\r\n`));
    return concatBytes(parts);
}

module.exports = { buildMultipart };
