/* جرد — أدوات الملفات: CSV و Excel (xlsx) من غير أي مكتبة خارجية.
   SheetKit.toCsv(rows) / SheetKit.parseCsv(text) / SheetKit.xlsxBytes(sheets) / SheetKit.readXlsx(buf) */
(function (g) {
  "use strict";

  /* ---------- CSV ---------- */
  function toCsv(rows) {
    return "\uFEFF" + rows.map(function (r) {
      return r.map(function (c) {
        var s = c == null ? "" : String(c);
        return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(",");
    }).join("\r\n") + "\r\n";
  }
  function sniff(text) {
    var head = text.slice(0, 4000).split(/\r?\n/).slice(0, 5).join("\n");
    var c = (head.match(/,/g) || []).length, s = (head.match(/;/g) || []).length, t = (head.match(/\t/g) || []).length;
    if (t > c && t > s) return "\t";
    if (s > c) return ";";
    return ",";
  }
  function parseCsv(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var d = sniff(text), rows = [], row = [], cur = "", q = false, i = 0;
    while (i < text.length) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i += 2; continue; } q = false; i++; continue; }
        cur += ch; i++; continue;
      }
      if (ch === '"') { q = true; i++; continue; }
      if (ch === d) { row.push(cur); cur = ""; i++; continue; }
      if (ch === "\r") { i++; continue; }
      if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; i++; continue; }
      cur += ch; i++;
    }
    if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ""; }); });
  }

  /* ---------- CRC32 + ZIP (stored, بدون ضغط) ---------- */
  var CRC_T = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
    return t;
  })();
  function crc32(u8) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function utf8(s) { return new TextEncoder().encode(s); }
  function zipStore(files) {
    var parts = [], central = [], offset = 0, now = new Date();
    var dtime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() / 2)) & 0xFFFF;
    var ddate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
    files.forEach(function (f) {
      var name = utf8(f.name), data = f.data, crc = crc32(data);
      var lh = new Uint8Array(30 + name.length);
      var dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true); dv.setUint16(10, dtime, true); dv.setUint16(12, ddate, true);
      dv.setUint32(14, crc, true); dv.setUint32(18, data.length, true); dv.setUint32(22, data.length, true);
      dv.setUint16(26, name.length, true); dv.setUint16(28, 0, true);
      lh.set(name, 30);
      parts.push(lh, data);
      var ch = new Uint8Array(46 + name.length);
      var cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, dtime, true); cv.setUint16(14, ddate, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true); cv.setUint32(42, offset, true);
      ch.set(name, 46);
      central.push(ch);
      offset += lh.length + data.length;
    });
    var cdSize = central.reduce(function (a, c) { return a + c.length; }, 0);
    var eocd = new Uint8Array(22), ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
    var all = parts.concat(central, [eocd]);
    var total = all.reduce(function (a, p) { return a + p.length; }, 0);
    var out = new Uint8Array(total), pos = 0;
    all.forEach(function (p) { out.set(p, pos); pos += p.length; });
    return out;
  }

  /* ---------- XLSX ---------- */
  function xesc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]; })
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
  }
  function colName(n) { var s = ""; n = n + 1; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  function sheetXml(rows) {
    var body = rows.map(function (r, ri) {
      var cells = r.map(function (c, ci) {
        var ref = colName(ci) + (ri + 1);
        var style = ri === 0 ? ' s="1"' : "";
        if (c == null || c === "") return '<c r="' + ref + '"' + style + '/>';
        if (typeof c === "number" && isFinite(c)) return '<c r="' + ref + '"' + style + '><v>' + c + '</v></c>';
        return '<c r="' + ref + '" t="inlineStr"' + style + '><is><t xml:space="preserve">' + xesc(c) + '</t></is></c>';
      }).join("");
      return '<row r="' + (ri + 1) + '">' + cells + '</row>';
    }).join("");
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + body + '</sheetData></worksheet>';
  }
  function xlsxBytes(sheets) {
    if (!Array.isArray(sheets)) sheets = [{ name: "Sheet1", rows: sheets }];
    var files = [];
    files.push({ name: "[Content_Types].xml", data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join("") +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '</Types>') });
    files.push({ name: "_rels/.rels", data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>') });
    files.push({ name: "xl/workbook.xml", data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      sheets.map(function (s, i) { return '<sheet name="' + xesc(String(s.name || ("Sheet" + (i + 1))).slice(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join("") +
      '</sheets></workbook>') });
    files.push({ name: "xl/_rels/workbook.xml.rels", data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join("") +
      '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>') });
    files.push({ name: "xl/styles.xml", data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>') });
    sheets.forEach(function (s, i) { files.push({ name: "xl/worksheets/sheet" + (i + 1) + ".xml", data: utf8(sheetXml(s.rows || [])) }); });
    return zipStore(files);
  }

  /* ---------- قراءة xlsx ---------- */
  async function inflateRaw(u8) {
    if (typeof DecompressionStream === "undefined") throw new Error("no-inflate");
    var ds = new DecompressionStream("deflate-raw");
    var stream = new Blob([u8]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function unzip(u8) {
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var eocd = -1;
    for (var i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error("bad-zip");
    var n = dv.getUint16(eocd + 10, true), cdOff = dv.getUint32(eocd + 16, true);
    var out = {}, p = cdOff;
    for (var k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      var method = dv.getUint16(p + 10, true);
      var csize = dv.getUint32(p + 20, true);
      var nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      var lho = dv.getUint32(p + 42, true);
      var name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
      var lnameLen = dv.getUint16(lho + 26, true), lextra = dv.getUint16(lho + 28, true);
      var start = lho + 30 + lnameLen + lextra;
      var raw = u8.subarray(start, start + csize);
      out[name] = { method: method, raw: raw };
      p += 46 + nlen + elen + clen;
    }
    return out;
  }
  async function readXlsx(buf) {
    var u8 = new Uint8Array(buf);
    var z = await unzip(u8);
    var sheetName = Object.keys(z).filter(function (n) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(n); }).sort()[0];
    if (!sheetName) throw new Error("no-sheet");
    async function text(name) {
      if (!z[name]) return "";
      var e = z[name];
      var bytes = e.method === 0 ? e.raw : await inflateRaw(e.raw);
      return new TextDecoder().decode(bytes);
    }
    var shared = [];
    var ss = await text("xl/sharedStrings.xml");
    if (ss) {
      var doc = new DOMParser().parseFromString(ss, "application/xml");
      Array.prototype.forEach.call(doc.getElementsByTagName("si"), function (si) {
        var ts = si.getElementsByTagName("t"), s = "";
        for (var i = 0; i < ts.length; i++) s += ts[i].textContent;
        shared.push(s);
      });
    }
    var xml = await text(sheetName);
    var d2 = new DOMParser().parseFromString(xml, "application/xml");
    var rows = [];
    Array.prototype.forEach.call(d2.getElementsByTagName("row"), function (row) {
      var arr = [];
      Array.prototype.forEach.call(row.getElementsByTagName("c"), function (c) {
        var ref = c.getAttribute("r") || "";
        var m = ref.match(/^([A-Z]+)/); var ci = 0;
        if (m) { for (var i = 0; i < m[1].length; i++) ci = ci * 26 + (m[1].charCodeAt(i) - 64); ci -= 1; }
        var t = c.getAttribute("t"), v = "";
        if (t === "s") { var iv = c.getElementsByTagName("v")[0]; v = iv ? (shared[+iv.textContent] || "") : ""; }
        else if (t === "inlineStr") { var iss = c.getElementsByTagName("t"); v = iss.length ? iss[0].textContent : ""; }
        else { var vv = c.getElementsByTagName("v")[0]; v = vv ? vv.textContent : ""; }
        arr[ci] = v;
      });
      for (var i = 0; i < arr.length; i++) if (arr[i] == null) arr[i] = "";
      rows.push(arr);
    });
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ""; }); });
  }

  var SheetKit = { toCsv: toCsv, parseCsv: parseCsv, xlsxBytes: xlsxBytes, readXlsx: readXlsx, zipStore: zipStore };
  g.SheetKit = SheetKit;
  if (typeof module !== "undefined" && module.exports) module.exports = SheetKit;
})(typeof window !== "undefined" ? window : globalThis);
