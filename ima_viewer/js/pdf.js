/*
 * pdf.js - a minimal "canvas" that writes a vector PDF.
 *
 * It implements the part of the CanvasRenderingContext2D API that the viewer
 * uses to draw its charts (fillRect, paths with moveTo/lineTo/arcTo/rect,
 * fill, clip, save/restore, fillText/measureText, fillStyle, font, textAlign,
 * textBaseline), so the same drawing code can produce a PDF. Text uses the
 * standard PDF fonts Helvetica and Helvetica-Bold (not embedded).
 *
 *   const pdf = new PdfCanvas(widthPx, heightPx);
 *   draw(pdf);                         // the normal canvas drawing code
 *   const blob = await pdf.toBlob();   // application/pdf
 *
 * The page has exactly the size of the drawing (1 px = 0.75 pt, as 96 dpi),
 * scaled down only if it would exceed the maximum PDF page size (200 inch).
 *
 * Part of IMACPP, GNU General Public License v3 or later.
 */
(function (root) {
  "use strict";

  const MAX_PT = 14400;            // largest page size most PDF readers accept
  const fmt = (v) => (Math.abs(v) < 1e-6 ? "0" : String(+v.toFixed(3)));

  // Colour string (#rgb, #rrggbb, rgb(), rgba()) -> "r g b" in 0..1
  function pdfColor(c) {
    c = String(c).trim();
    let r = 0, g = 0, b = 0;
    let m;
    if ((m = c.match(/^#([0-9a-f]{3})$/i))) [r, g, b] = m[1].split("").map((h) => parseInt(h + h, 16));
    else if ((m = c.match(/^#([0-9a-f]{6})/i))) [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    else if ((m = c.match(/^rgba?\(([^)]*)\)/i))) [r, g, b] = m[1].split(",").map((x) => parseFloat(x));
    return [r, g, b].map((v) => fmt(v / 255)).join(" ");
  }

  // Text as a PDF string in WinAnsiEncoding.
  const WIN_ANSI = { 0x2013: 0x96, 0x2014: 0x97, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2026: 0x85, 0x20ac: 0x80 };
  function pdfString(s) {
    let out = "(";
    for (const ch of String(s)) {
      let code = ch.codePointAt(0);
      if (code > 255) code = WIN_ANSI[code] || 63;              // '?' for other characters
      if (code === 40 || code === 41 || code === 92) out += "\\" + ch;
      else if (code < 32 || code > 126) out += "\\" + code.toString(8).padStart(3, "0");
      else out += ch;
    }
    return out + ")";
  }

  class PdfCanvas {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.scale = Math.min(0.75, MAX_PT / Math.max(width, height));
      this.ops = [];
      this.path = [];
      this.cur = [0, 0];
      this.start = [0, 0];
      this.state = { fillStyle: "#000000", font: "10px sans-serif", textAlign: "start", textBaseline: "alphabetic" };
      this.stack = [];
      this.lastColor = null;
      this.measure = document.createElement("canvas").getContext("2d");
      // flip the y axis and scale: from here on, canvas coordinates can be used
      this.ops.push(`${fmt(this.scale)} 0 0 ${fmt(-this.scale)} 0 ${fmt(height * this.scale)} cm`);
    }

    get fillStyle() { return this.state.fillStyle; }
    set fillStyle(v) { this.state.fillStyle = v; }
    get font() { return this.state.font; }
    set font(v) { this.state.font = v; }
    get textAlign() { return this.state.textAlign; }
    set textAlign(v) { this.state.textAlign = v; }
    get textBaseline() { return this.state.textBaseline; }
    set textBaseline(v) { this.state.textBaseline = v; }

    save() { this.stack.push(Object.assign({}, this.state)); this.ops.push("q"); this.lastColor = null; }
    restore() { if (this.stack.length) this.state = this.stack.pop(); this.ops.push("Q"); this.lastColor = null; }
    setTransform() { /* drawing is done in CSS pixels; the page transform is fixed */ }

    color() {
      const c = pdfColor(this.state.fillStyle);
      if (c !== this.lastColor) { this.ops.push(c + " rg"); this.lastColor = c; }
    }

    // paths
    beginPath() { this.path = []; }
    moveTo(x, y) { this.path.push(`${fmt(x)} ${fmt(y)} m`); this.cur = [x, y]; this.start = [x, y]; }
    lineTo(x, y) { this.path.push(`${fmt(x)} ${fmt(y)} l`); this.cur = [x, y]; }
    closePath() { this.path.push("h"); this.cur = this.start.slice(); }
    rect(x, y, w, h) { this.path.push(`${fmt(x)} ${fmt(y)} ${fmt(w)} ${fmt(h)} re`); this.cur = [x, y]; this.start = [x, y]; }
    // arcTo as in the canvas specification, the arc as one cubic Bezier curve
    arcTo(x1, y1, x2, y2, r) {
      const [x0, y0] = this.cur;
      const ax = x0 - x1, ay = y0 - y1, bx = x2 - x1, by = y2 - y1;
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (!this.path.length) this.moveTo(x1, y1);
      if (r === 0 || la === 0 || lb === 0) { this.lineTo(x1, y1); return; }
      const ux = ax / la, uy = ay / la, vx = bx / lb, vy = by / lb;
      const cos = ux * vx + uy * vy;
      if (Math.abs(cos) > 1 - 1e-9) { this.lineTo(x1, y1); return; }   // collinear
      const theta = Math.acos(cos);                                    // angle at the corner
      const d = r / Math.tan(theta / 2);                               // corner -> tangent points
      const t1 = [x1 + ux * d, y1 + uy * d], t2 = [x1 + vx * d, y1 + vy * d];
      const k = (4 / 3) * Math.tan((Math.PI - theta) / 4) * r;         // control point distance
      this.lineTo(t1[0], t1[1]);
      const c1 = [t1[0] - ux * k, t1[1] - uy * k], c2 = [t2[0] - vx * k, t2[1] - vy * k];
      this.path.push(`${fmt(c1[0])} ${fmt(c1[1])} ${fmt(c2[0])} ${fmt(c2[1])} ${fmt(t2[0])} ${fmt(t2[1])} c`);
      this.cur = t2;
    }
    fill() { if (!this.path.length) return; this.color(); this.ops.push(this.path.join("\n") + "\nf"); }
    clip() { if (this.path.length) this.ops.push(this.path.join("\n") + "\nW n"); }
    fillRect(x, y, w, h) { this.color(); this.ops.push(`${fmt(x)} ${fmt(y)} ${fmt(w)} ${fmt(h)} re f`); }

    // text
    fontInfo() {
      const f = this.state.font;
      const size = parseFloat((f.match(/([\d.]+)px/) || [0, 10])[1]);
      const weight = parseInt((f.match(/\b([1-9]00)\b/) || [0, 400])[1], 10);
      const bold = weight >= 600 || /\bbold\b/.test(f);
      return { size, bold, css: (bold ? "bold " : "") + size + "px Helvetica, Arial, sans-serif" };
    }
    measureText(text) { this.measure.font = this.fontInfo().css; return this.measure.measureText(String(text)); }
    fillText(text, x, y) {
      const fi = this.fontInfo(), w = this.measureText(text).width;
      const align = this.state.textAlign, base = this.state.textBaseline;
      if (align === "center") x -= w / 2;
      else if (align === "right" || align === "end") x -= w;
      // baseline offsets for Helvetica (ascent about 0.72 em)
      if (base === "top" || base === "hanging") y += fi.size * 0.76;
      else if (base === "middle") y += fi.size * 0.36;
      else if (base === "bottom" || base === "ideographic") y -= fi.size * 0.21;
      this.color();
      this.ops.push(`BT /${fi.bold ? "F2" : "F1"} ${fmt(fi.size)} Tf 1 0 0 -1 ${fmt(x)} ${fmt(y)} Tm ${pdfString(text)} Tj ET`);
    }

    // the PDF file
    async toBlob() {
      const enc = new TextEncoder();
      let content = enc.encode(this.ops.join("\n"));
      let filter = "";
      if (typeof CompressionStream !== "undefined") {
        try {
          const stream = new Blob([content]).stream().pipeThrough(new CompressionStream("deflate"));
          content = new Uint8Array(await new Response(stream).arrayBuffer());
          filter = " /Filter /FlateDecode";
        } catch (e) { /* keep uncompressed */ }
      }
      const W = fmt(this.width * this.scale), H = fmt(this.height * this.scale);
      const objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
        null,                                                         // content stream
      ];
      // header, with a comment of bytes > 127 that marks the file as binary
      const parts = [new Uint8Array([...enc.encode("%PDF-1.4\n%"), 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])];
      const offsets = [];
      let length = parts[0].length;
      const push = (bytes) => { parts.push(bytes); length += bytes.length; };
      objects.forEach((obj, i) => {
        offsets.push(length);
        if (obj === null) {
          push(enc.encode(`${i + 1} 0 obj\n<< /Length ${content.length}${filter} >>\nstream\n`));
          push(content);
          push(enc.encode("\nendstream\nendobj\n"));
        } else push(enc.encode(`${i + 1} 0 obj\n${obj}\nendobj\n`));
      });
      const xref = length;
      let tail = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
      for (const o of offsets) tail += String(o).padStart(10, "0") + " 00000 n \n";
      tail += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
      push(enc.encode(tail));
      return new Blob(parts, { type: "application/pdf" });
    }
  }

  root.PdfCanvas = PdfCanvas;
})(this);
