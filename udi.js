// UDI 解析与生成（浏览器和 node 共用）
(function (root) {
  var GS = "\x1d";

  var FIXED = {
    "00": 18, "01": 14, "02": 14,
    "11": 6, "12": 6, "13": 6, "15": 6, "16": 6, "17": 6,
    "20": 2, "402": 17,
    "410": 13, "411": 13, "412": 13, "413": 13, "414": 13, "415": 13, "416": 13, "417": 13
  };
  var VARIABLE = {
    "10": 20, "21": 20, "22": 20, "30": 8, "37": 8,
    "90": 30, "91": 30, "92": 30, "93": 30, "94": 30, "95": 30, "96": 30, "97": 30, "98": 30, "99": 30,
    "240": 30, "241": 30, "250": 30, "251": 30, "400": 30, "710": 20, "711": 20, "712": 20, "713": 20, "714": 20
  };

  function lastDay(year, month) { return new Date(year, month, 0).getDate(); }

  // YYMMDD -> {dmy: DDMMYYYY, iso: YYYY-MM-DD}; DD=00 表示该月最后一天
  function gs1Date(yymmdd) {
    if (!/^\d{6}$/.test(yymmdd || "")) return null;
    var yy = +yymmdd.slice(0, 2), mm = +yymmdd.slice(2, 4), dd = +yymmdd.slice(4, 6);
    if (mm < 1 || mm > 12) return null;
    var year = 2000 + yy, day = dd === 0 ? lastDay(year, mm) : dd;
    if (day > lastDay(year, mm)) return null;
    return {
      dmy: String(day).padStart(2, "0") + String(mm).padStart(2, "0") + year,
      iso: year + "-" + String(mm).padStart(2, "0") + "-" + String(day).padStart(2, "0"),
      endOfMonth: dd === 0
    };
  }

  // 用户输入的日期 -> YYMMDD。接受 DDMMYYYY、YYYY-MM-DD、YYYYMMDD，也接受已经是 YYMMDD 的 6 位。
  function dateToYymmdd(s) {
    var raw = String(s || "").trim();
    if (!raw) return { ok: false, empty: true };
    var iso = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    var d, m, y;
    if (iso) { y = +iso[1]; m = +iso[2]; d = +iso[3]; }
    else {
      var digits = raw.replace(/\D/g, "");
      if (digits.length === 8 && /^(19|20)/.test(digits)) { y = +digits.slice(0, 4); m = +digits.slice(4, 6); d = +digits.slice(6, 8); }
      else if (digits.length === 8) { d = +digits.slice(0, 2); m = +digits.slice(2, 4); y = +digits.slice(4, 8); }
      else if (digits.length === 6) { y = 2000 + +digits.slice(0, 2); m = +digits.slice(2, 4); d = +digits.slice(4, 6); }
      else return { ok: false };
    }
    if (m < 1 || m > 12 || y < 2000 || y > 2099) return { ok: false };
    if (d === 0) d = lastDay(y, m);
    if (d < 1 || d > lastDay(y, m)) return { ok: false };
    return {
      ok: true,
      yymmdd: String(y).slice(2) + String(m).padStart(2, "0") + String(d).padStart(2, "0"),
      dmy: String(d).padStart(2, "0") + String(m).padStart(2, "0") + y
    };
  }

  function gtinCheckDigit(body) {
    var sum = 0;
    for (var i = 0; i < body.length; i++) {
      var n = +body[body.length - 1 - i];
      sum += n * (i % 2 === 0 ? 3 : 1);
    }
    return String((10 - (sum % 10)) % 10);
  }

  // 返回 {ok, reason, expected}
  function validateGtin14(g) {
    g = String(g || "").trim();
    if (!g) return { ok: false, reason: "empty" };
    if (!/^\d+$/.test(g)) return { ok: false, reason: "notdigits" };
    if (g.length !== 14) return { ok: false, reason: "length" };
    var exp = gtinCheckDigit(g.slice(0, 13));
    if (exp !== g[13]) return { ok: false, reason: "check", expected: g.slice(0, 13) + exp };
    return { ok: true };
  }

  function stripPrefix(s) {
    return s.replace(/^\][A-Za-z]\d/, "");
  }

  function normalize(input) {
    var s = String(input == null ? "" : input).replace(/^\uFEFF/, "");
    s = s.replace(/\u241d/g, GS).replace(/<(?:GS|FNC1)>/gi, GS).replace(/\{(?:GS|FNC1)\}/gi, GS);
    s = s.trim();
    s = stripPrefix(s);
    s = s.replace(/^[\x1d]+/, "");
    return s;
  }

  function lookup(s, i) {
    var four = s.slice(i, i + 4), three = s.slice(i, i + 3), two = s.slice(i, i + 2);
    if (/^3\d{3}$/.test(four) && /^(31[0-6]|32\d|33\d|34\d|35\d|36\d)/.test(four)) return { ai: four, fixed: 6 };
    if (four.length === 4 && FIXED[four] != null) return { ai: four, fixed: FIXED[four] };
    if (four.length === 4 && VARIABLE[four] != null) return { ai: four, max: VARIABLE[four] };
    if (three.length === 3 && FIXED[three] != null) return { ai: three, fixed: FIXED[three] };
    if (three.length === 3 && VARIABLE[three] != null) return { ai: three, max: VARIABLE[three] };
    if (/^\d{2}$/.test(two)) {
      if (FIXED[two] != null) return { ai: two, fixed: FIXED[two] };
      if (VARIABLE[two] != null) return { ai: two, max: VARIABLE[two] };
      return { ai: two, max: 30 };
    }
    return null;
  }

  function parseBracketed(s) {
    var ais = {}, re = /\((\d{2,4})\)\s*([^(]*)/g, m;
    while ((m = re.exec(s))) {
      var v = m[2].split(GS).join("").trim();
      if (ais[m[1]] == null) ais[m[1]] = v;
    }
    return ais;
  }

  function parseRaw(s) {
    var ais = {}, i = 0;
    s = s.replace(/[ \t\r\n]+/g, "");
    while (i < s.length) {
      if (s[i] === GS) { i++; continue; }
      var info = lookup(s, i);
      if (!info) break;
      i += info.ai.length;
      var value;
      if (info.fixed != null) {
        value = s.slice(i, i + info.fixed);
        if (value.length < info.fixed) break;
        i += info.fixed;
      } else {
        var end = s.indexOf(GS, i);
        if (end === -1) { value = s.slice(i, i + info.max); i += value.length; }
        else { value = s.slice(i, Math.min(end, i + info.max)); i = end + 1; }
      }
      if (ais[info.ai] == null) ais[info.ai] = value;
    }
    return ais;
  }

  // 解析 UDI。kind: "gs1" | "hibcc" | "unknown"
  function parseUdi(input) {
    var s = normalize(input);
    var out = { kind: "unknown", raw: s, ais: {}, di: "", lot: "", serial: "", prod: "", exp: "", prodInfo: null, expInfo: null };
    if (!s) return out;
    if (s[0] === "+") { out.kind = "hibcc"; return out; }
    var ais;
    if (/\(\d{2,4}\)/.test(s)) ais = parseBracketed(s);
    else ais = parseRaw(stripPrefix(s.replace(/[ \t\r\n]+/g, "")));
    out.ais = ais;
    out.di = ais["01"] || "";
    out.lot = ais["10"] || "";
    out.serial = ais["21"] || "";
    out.prodInfo = ais["11"] ? gs1Date(ais["11"]) : null;
    out.expInfo = ais["17"] ? gs1Date(ais["17"]) : null;
    out.prod = out.prodInfo ? out.prodInfo.dmy : (ais["11"] || "");
    out.exp = out.expInfo ? out.expInfo.dmy : (ais["17"] || "");
    if (out.di || out.lot || out.serial || ais["11"] || ais["17"]) out.kind = "gs1";
    return out;
  }

  // 按 (01)(11)(17)(10)(21) 顺序拼出人可读字符串。dates 传入 YYMMDD。
  function buildUdiHri(f) {
    var s = "";
    if (f.di) s += "(01)" + f.di;
    if (f.prod) s += "(11)" + f.prod;
    if (f.exp) s += "(17)" + f.exp;
    if (f.lot) s += "(10)" + f.lot;
    if (f.serial) s += "(21)" + f.serial;
    return s;
  }

  var api = { parseUdi: parseUdi, buildUdiHri: buildUdiHri, validateGtin14: validateGtin14, gtinCheckDigit: gtinCheckDigit, dateToYymmdd: dateToYymmdd, gs1Date: gs1Date };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  Object.keys(api).forEach(function (k) { root[k] = api[k]; });
})(typeof globalThis !== "undefined" ? globalThis : this);

// ---------- 页面部分 ----------
if (typeof document !== "undefined") (function () {
  var $ = function (id) { return document.getElementById(id); };
  var zxingLoading = null, bwipLoading = null;
  var pngs = {};
  var timer = 0;

  function loadScript(src) {
    return new Promise(function (ok, bad) {
      var s = document.createElement("script");
      s.src = src; s.onload = ok; s.onerror = function () { bad(new Error("载入失败 " + src)); };
      document.head.appendChild(s);
    });
  }
  function getZxing() {
    if (typeof ZXingWASM !== "undefined" && ZXingWASM.readBarcodes) return Promise.resolve(true);
    if (!zxingLoading) zxingLoading = loadScript("https://cdn.jsdelivr.net/npm/zxing-wasm@2.2.1/dist/iife/reader/index.js").then(function () { return true; }, function () { zxingLoading = null; return false; });
    return zxingLoading;
  }
  function getBwip() {
    if (typeof bwipjs !== "undefined" && bwipjs.toCanvas) return Promise.resolve(true);
    if (!bwipLoading) bwipLoading = loadScript("https://cdn.jsdelivr.net/npm/bwip-js@4.11.4/dist/bwip-js.js").then(function () { return true; }, function () { bwipLoading = null; return false; });
    return bwipLoading;
  }

  function setUdiStatus(msg, kind) {
    var el = $("udiStatus");
    el.textContent = msg || "";
    el.className = "udi-status" + (kind ? " " + kind : "");
  }

  function bytesToLatin1(b) {
    if (!b) return "";
    var a = b instanceof Uint8Array ? b : new Uint8Array(b), s = "";
    for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return s;
  }

  async function decodeFile(file) {
    if (!(await getZxing())) throw new Error("条码识别库没有加载成功，请检查网络后再试");
    var opts = { tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 8,
      formats: ["DataMatrix", "Code128", "QRCode", "Aztec", "PDF417", "DataBarExpanded", "Code39", "MicroQRCode"] };
    var found = await ZXingWASM.readBarcodes(file, opts);
    // 大图再缩一次试试（手机照片有时太大）
    if ((!found || !found.length) && typeof createImageBitmap === "function") {
      try {
        var bmp = await createImageBitmap(file);
        var scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
        if (scale < 1) {
          var c = document.createElement("canvas");
          c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
          c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
          found = await ZXingWASM.readBarcodes(c, opts);
        }
        if (bmp.close) bmp.close();
      } catch (e) {}
    }
    return (found || []).map(function (r) {
      var sym = r.symbologyIdentifier || "";
      var bytes = bytesToLatin1(r.bytes);
      var text = bytes || r.text || "";
      if (sym && !/^\][A-Za-z]\d/.test(text)) text = sym + text;
      return { text: text, hri: r.text || "", format: r.format || "", sym: sym };
    });
  }

  function showRaw(list) {
    var box = $("udiRaw");
    box.textContent = list.map(function (x) {
      return (x.format ? "[" + x.format + (x.sym ? " " + x.sym : "") + "] " : "") + (x.hri || x.text).replace(/\x1d/g, "<GS>");
    }).join("\n");
  }

  function fillFields(p) {
    $("udiDi").value = p.di || "";
    $("udiLot").value = p.lot || "";
    $("udiSn").value = p.serial || "";
    $("udiProd").value = p.prod || "";
    $("udiExp").value = p.exp || "";
    $("udiFields").hidden = false;
  }

  function handleDecoded(list) {
    showRaw(list);
    if (!list.length) {
      setUdiStatus("这张照片里没有认出条码。请靠近 UDI 的方块码（DataMatrix）或长条码，拍清楚、别反光。也可以在下面粘贴条码内容。", "err");
      return;
    }
    var parsed = list.map(function (x) { return { x: x, p: parseUdi(x.text) }; });
    var gs1 = parsed.filter(function (o) { return o.p.kind === "gs1" && o.p.di; });
    if (!gs1.length) gs1 = parsed.filter(function (o) { return o.p.kind === "gs1"; });
    if (gs1.length) {
      fillFields(gs1[0].p);
      var extra = gs1.length > 1 ? "（照片里有 " + gs1.length + " 个 UDI 码，已用第一个）" : "";
      setUdiStatus("已读到 UDI" + extra + "。下面的内容可以修改，改完按「生成 UDI 条码」。", "ok");
      $("udiFields").scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    var hib = parsed.filter(function (o) { return o.p.kind === "hibcc"; });
    $("udiFields").hidden = false;
    if (hib.length) {
      setUdiStatus("读到的是 HIBCC 格式的 UDI（以 + 开头）。这种格式暂不自动拆分，原文显示在上面，可手动填入下面各格。", "warn");
    } else {
      setUdiStatus("读到了条码，但里面没有 UDI 的 (01) 产品标识。原文显示在上面。", "warn");
    }
  }

  async function onUdiPic(e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    e.target.value = "";
    $("udiPreview").src = URL.createObjectURL(f);
    $("udiPreview").style.display = "block";
    setUdiStatus("正在识别条码…");
    try { handleDecoded(await decodeFile(f)); }
    catch (err) { setUdiStatus("识别失败：" + err.message, "err"); }
  }

  function parsePasted() {
    var t = $("udiPaste").value;
    if (!t.trim()) { setUdiStatus("请先粘贴条码内容。", "err"); return; }
    var p = parseUdi(t);
    $("udiRaw").textContent = t.replace(/\x1d/g, "<GS>");
    if (p.kind === "hibcc") { $("udiFields").hidden = false; setUdiStatus("这是 HIBCC 格式（以 + 开头），暂不自动拆分，请手动填入下面各格。", "warn"); return; }
    if (p.kind !== "gs1") { setUdiStatus("这段内容里没有找到 UDI 的 GS1 字段，例如 (01)、(17)、(10)、(21)。", "err"); return; }
    fillFields(p);
    setUdiStatus("已解析。下面的内容可以修改，改完按「生成 UDI 条码」。", "ok");
  }

  function collect() {
    var di = $("udiDi").value.trim();
    var lot = $("udiLot").value.trim();
    var sn = $("udiSn").value.trim();
    var prod = dateToYymmdd($("udiProd").value);
    var exp = dateToYymmdd($("udiExp").value);
    return { di: di, lot: lot, sn: sn, prod: prod, exp: exp };
  }

  function checkGtin() {
    var di = $("udiDi").value.trim();
    var el = $("udiGtinWarn");
    var v = validateGtin14(di);
    if (v.ok || v.reason === "empty") { el.hidden = true; el.textContent = ""; return v; }
    el.hidden = false;
    if (v.reason === "check") el.textContent = "⚠️ UDI-DI 校验位不对：最后一位应是 " + v.expected.slice(-1) + "（正确应为 " + v.expected + "）。请核对后再用。";
    else if (v.reason === "length") el.textContent = "⚠️ UDI-DI（GTIN）应为 14 位数字，现在是 " + di.length + " 位。";
    else el.textContent = "⚠️ UDI-DI（GTIN）应全部是数字。";
    return v;
  }

  function card(key, title, note) {
    var d = document.createElement("div");
    d.className = "card udi-card";
    d.innerHTML = "<b>" + title + "</b>" + (note ? '<div class="udi-note">' + note + "</div>" : "");
    var img = document.createElement("img");
    img.className = "udi-img" + (key === "dm" ? " dm" : "");
    img.alt = title;
    d.appendChild(img);
    var hri = document.createElement("div");
    hri.className = "udi-hri";
    d.appendChild(hri);
    var msg = document.createElement("div");
    msg.className = "udi-msg";
    d.appendChild(msg);
    var btn = document.createElement("button");
    btn.className = "btn gray udi-save";
    btn.textContent = "保存 PNG";
    btn.onclick = function () { savePng(key); };
    d.appendChild(btn);
    return { el: d, img: img, hri: hri, msg: msg, btn: btn };
  }

  function draw(c, key, opts, hri, name) {
    var canvas = document.createElement("canvas");
    try {
      bwipjs.toCanvas(canvas, opts);
      var url = canvas.toDataURL("image/png");
      c.img.src = url;
      c.img.style.display = "";
      c.hri.textContent = hri;
      c.msg.textContent = "";
      c.btn.style.display = "";
      pngs[key] = { url: url, name: name };
    } catch (e) {
      c.img.style.display = "none";
      c.hri.textContent = "";
      c.btn.style.display = "none";
      c.msg.textContent = "这个内容不能做成条码：" + String(e.message || e).replace(/^bwipp\.\w+#\d+:\s*/, "");
      delete pngs[key];
    }
  }

  function savePng(key) {
    var p = pngs[key];
    if (!p) return;
    var a = document.createElement("a");
    a.href = p.url; a.download = p.name + ".png";
    document.body.appendChild(a); a.click(); a.remove();
  }

  async function makeUdi() {
    var out = $("udiOut");
    var f = collect();
    checkGtin();
    out.innerHTML = "";
    if (!f.di) { out.innerHTML = '<div class="card">请先填写 UDI-DI（GTIN）。</div>'; return; }
    var bad = [];
    if (!f.prod.ok && !f.prod.empty) bad.push("生产日期");
    if (!f.exp.ok && !f.exp.empty) bad.push("有效期");
    if (bad.length) { out.innerHTML = '<div class="card">' + bad.join("、") + "请写成 DDMMYYYY，例如 04112029；不需要可以留空。</div>"; return; }
    if (!(await getBwip())) { out.innerHTML = '<div class="card">条码生成库没有加载成功，请检查网络后再试。</div>'; return; }

    var hri = buildUdiHri({ di: f.di, prod: f.prod.ok ? f.prod.yymmdd : "", exp: f.exp.ok ? f.exp.yymmdd : "", lot: f.lot, serial: f.sn });
    var dm = card("dm", "UDI · GS1 DataMatrix（方形码，UDI 最常用）", "");
    var c1 = card("c128", "UDI · GS1-128（长条码）", "");
    out.appendChild(dm.el); out.appendChild(c1.el);
    draw(dm, "dm", { bcid: "gs1datamatrix", text: hri, scale: 8, padding: 6, backgroundcolor: "FFFFFF" }, hri, "UDI-DataMatrix-" + f.di);
    draw(c1, "c128", { bcid: "gs1-128", text: hri, parse: true, scale: 4, height: 18, includetext: false, paddingleft: 12, paddingright: 12, paddingtop: 6, paddingbottom: 6, backgroundcolor: "FFFFFF" }, hri, "UDI-GS1-128-" + f.di);
    out.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function clearUdi() {
    ["udiDi", "udiLot", "udiSn", "udiProd", "udiExp", "udiPaste"].forEach(function (id) { $(id).value = ""; });
    $("udiOut").innerHTML = ""; $("udiRaw").textContent = ""; $("udiPreview").style.display = "none";
    $("udiGtinWarn").hidden = true; pngs = {};
    setUdiStatus("拍 UDI 标签，或选一张 UDI 照片。");
  }

  function init() {
    $("udiCam").onchange = onUdiPic;
    $("udiGal").onchange = onUdiPic;
    $("udiParseBtn").onclick = parsePasted;
    $("udiMake").onclick = makeUdi;
    $("udiClear").onclick = clearUdi;
    $("udiDi").addEventListener("input", checkGtin);
    // 主页面拍的照片也顺便找 UDI 条码；没找到不打扰原来的读字结果
    ["cam", "gal"].forEach(function (id) {
      $(id).addEventListener("change", function (e) {
        var f = e.target.files && e.target.files[0];
        if (!f) return;
        decodeFile(f).then(function (list) {
          var hit = list.some(function (x) { var p = parseUdi(x.text); return p.kind === "gs1" && p.di; });
          if (hit) handleDecoded(list);
        }).catch(function () {});
      }, true);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
