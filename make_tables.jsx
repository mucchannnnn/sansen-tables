// 梗概用 三線表ジェネレータ（Illustrator ExtendScript）
// data.js の TABLES を読み、表ごとに .ai と確認用 .png を書き出す。
#target illustrator

var HERE = File($.fileName).parent;
$.evalFile(File(HERE + "/data.js")); // TABLES
var OUT_DIR = HERE.fsName.replace(/\\/g, "/") + "/out";
if (!Folder(OUT_DIR).exists) Folder(OUT_DIR).create();

// ---- 規定（試作値） ----
var SPEC = {
    font: "MS-Mincho",
    fontFallback: "KozMinPr6N-Regular",
    size: 8,          // pt（原則8pt）
    leading: 12,      // pt（複数行セルの行送り）
    padV: 3,          // pt セル上下の余白
    padH: 3,          // pt 列間の余白（片側）
    edgeH: 1.5,       // pt 表の左右端の内側余白
    ruleOuter: 0.75,  // pt 上端・下端の罫線
    ruleHead: 0.25,   // pt 見出し下の二重線（1本あたり）
    ruleHeadGap: 1.0, // pt 二重線の2本の間のすき間
    headAlign: "center", // 見出し行は各列の中央揃え
    tsume: 50         // % 約物の詰め
};

var log = [];
var FB_USED = null;
var DEBUG = false;
var TSUME_ERR = false;

function getFont() {
    try { return app.textFonts.getByName(SPEC.font); }
    catch (e) { log.push("font fallback: " + SPEC.fontFallback); return app.textFonts.getByName(SPEC.fontFallback); }
}

function black(doc) {
    var c = new CMYKColor(); c.cyan = 0; c.magenta = 0; c.yellow = 0; c.black = 100; return c;
}

function hline(doc, x0, x1, y, w) {
    var p = doc.pathItems.add();
    p.setEntirePath([[x0, y], [x1, y]]);
    p.filled = false; p.stroked = true;
    p.strokeWidth = w; p.strokeColor = black(doc);
    p.strokeCap = StrokeCap.BUTTENDCAP;
    return p;
}

// セル1つ分のエリア内文字を作り、行数を返す
var YAKUMONO = "【】〈〉｛｝（）「」『』《》［］〔〕＜＞"; // 括弧だけ詰める（読点・中黒は詰めると窮屈）

function styleText(tf, font, align) {
    var ca = tf.textRange.characterAttributes;
    ca.textFont = font; ca.size = SPEC.size;
    ca.autoLeading = false; ca.leading = SPEC.leading;
    ca.fillColor = black(tf.layer.parent);
    tf.textRange.paragraphAttributes.justification = align;
    // 約物（括弧・読点・中黒）の前後のアキを詰める
    var chs = tf.textRange.characters;
    for (var i = 0; i < chs.length; i++) {
        if (YAKUMONO.indexOf(chs[i].contents) >= 0) {
            try { chs[i].characterAttributes.Tsume = SPEC.tsume; } catch (e) { if (!TSUME_ERR) { TSUME_ERR = true; log.push("Tsume not available: " + e); } }
        }
    }
}

function cell(doc, font, text, left, top, width, align) {
    var rect = doc.pathItems.rectangle(top, left, width, 500);
    var tf = doc.textFrames.areaText(rect);
    // 折り返しが要るときは、1行目に収まる最後の「，」の後で改行する
    var done = [], rest = text;
    // data.js で "\n" を書いた所は必ずそこで改行する（「，」の無い長い文の改行位置を手で決めるとき用）
    if (text.indexOf("\n") >= 0) { var parts = text.split("\n"); rest = parts.pop(); done = parts; }
    for (var guard = 0; guard < 10; guard++) {
        tf.contents = done.concat([rest]).join("\r");
        styleText(tf, font, align);
        app.redraw();
        var paras = tf.paragraphs;
        var last = paras[paras.length - 1];
        if (last.lines.length <= 1) break;
        var L = last.lines[0].characters.length;
        // 1行目に収まる「，」のうち、前後の長さが一番揃うものを選ぶ
        // （後ろがまだ1行に収まらないなら、収まる最後の「，」で切って次の周回で続きを切る）
        var idx = -1, best = 1e9;
        var restFits = rest.length <= L * 2 - 1;
        for (var p = rest.indexOf("，"); p >= 0 && p < L; p = rest.indexOf("，", p + 1)) {
            if (p <= 0) continue;
            var score = restFits ? Math.abs((p + 1) - (rest.length - p - 1)) : -p;
            if ((p + 1) <= L && score < best && (!restFits || rest.length - p - 1 <= L)) { best = score; idx = p; }
        }
        if (idx <= 0) break; // 「，」が無ければ自然な折り返しに任せる
        done.push(rest.substring(0, idx + 1));
        rest = rest.substring(idx + 1);
    }
    var ca = tf.textRange.characterAttributes;
    ca.textFont = font; ca.size = SPEC.size;
    ca.autoLeading = false; ca.leading = SPEC.leading;
    ca.fillColor = black(doc);
    tf.textRange.paragraphAttributes.justification = align;
    var fbOk = false;
    var tries = ["EMBOXHEIGHT", "CAPHEIGHT", "ASCENT"];
    for (var q = 0; q < tries.length && !fbOk; q++) {
        try { tf.textRange.paragraphAttributes.firstBaseline = FirstBaselineType[tries[q]]; fbOk = tries[q]; }
        catch (e1) { try { tf.firstBaseline = FirstBaselineType[tries[q]]; fbOk = tries[q]; } catch (e2) {} }
    }
    if (FB_USED === null) { FB_USED = fbOk; log.push("firstBaseline: " + fbOk); }
    app.redraw();
    var n = Math.max(1, tf.lines.length);
    return { tf: tf, lines: n };
}

function textBlockHeight(n) { return (n - 1) * SPEC.leading + SPEC.size; }

function build(t) {
    var doc = app.documents.add(DocumentColorSpace.CMYK, t.width + 40, 400);
    var font = getFont();
    var W = t.width;
    var cols = t.cols; // [{align: "left"|"center"|"right"}] 最後の列以外は最長の文字列に合わせて自動で幅を決め、残りを最後の列に回す
    // 見出しセル：headerSpan があれば複数列にまたがる（例 [2,1] → 1つ目の見出しが1〜2列目の中央）
    var hdr = [], c0 = 0;
    for (var hi = 0; hi < t.header.length; hi++) {
        var sp = (t.headerSpan && t.headerSpan[hi]) ? t.headerSpan[hi] : 1;
        hdr.push({ text: t.header[hi], c0: c0, c1: c0 + sp - 1 });
        c0 += sp;
    }
    // 列幅の計測用：1列だけの見出しはその列の文字として数える
    var hdrRow = []; for (var q0 = 0; q0 < cols.length; q0++) hdrRow.push("");
    for (var q1 = 0; q1 < hdr.length; q1++) if (hdr[q1].c0 === hdr[q1].c1) hdrRow[hdr[q1].c0] = hdr[q1].text;
    var rowsAll = [hdrRow].concat(t.rows);
    var xs = [0]; var x = 0;
    for (var i = 0; i < cols.length - 1; i++) {
        var mw = 0;
        for (var r0 = 0; r0 < rowsAll.length; r0++) {
            var s = rowsAll[r0][i] || "";
            if (s === "") continue;
            var pt = doc.textFrames.pointText([0, 0]);
            pt.contents = s; pt.textRange.characterAttributes.textFont = font; pt.textRange.characterAttributes.size = SPEC.size;
            // 本番のセルと同じく括弧を詰めてから測る（詰めないと括弧の多い列が広くなりすぎる）
            var pch = pt.textRange.characters;
            for (var pc = 0; pc < pch.length; pc++) {
                if (YAKUMONO.indexOf(pch[pc].contents) >= 0) { try { pch[pc].characterAttributes.Tsume = SPEC.tsume; } catch (e) {} }
            }
            var gb = pt.geometricBounds; if (gb[2] - gb[0] > mw) mw = gb[2] - gb[0];
            pt.remove();
        }
        x += mw + (i === 0 ? SPEC.edgeH : SPEC.padH) + SPEC.padH + 1;
        xs.push(x);
    }
    xs.push(W);

    var y = 0; // 上端罫線の位置（下方向へ負）
    hline(doc, 0, W, y, SPEC.ruleOuter);
    var rows = [null].concat(t.rows); // 0行目は見出し（hdr から作る）
    for (var r = 0; r < rows.length; r++) {
        var top = y - SPEC.padV - (r === 0 ? SPEC.ruleOuter / 2 : 0);
        var maxLines = 1; var made = [];
        var cellsHere = [];
        if (r === 0) { cellsHere = hdr; }
        else { for (var cc = 0; cc < cols.length; cc++) cellsHere.push({ text: rows[r][cc], c0: cc, c1: cc }); }
        for (var ci = 0; ci < cellsHere.length; ci++) {
            var txt = cellsHere[ci].text || "";
            if (txt === "") continue;
            var cA = cellsHere[ci].c0, cB = cellsHere[ci].c1;
            var l = xs[cA] + (cA === 0 ? SPEC.edgeH : SPEC.padH);
            var rgt = xs[cB + 1] - (cB === cols.length - 1 ? SPEC.edgeH : SPEC.padH);
            // ExtendScript は入れ子の三項演算子を誤評価するので if で書く
            var aName = cols[cA].align;
            if (r === 0) aName = SPEC.headAlign;
            var al = Justification.LEFT;
            if (aName === "center") al = Justification.CENTER;
            if (aName === "right") al = Justification.RIGHT;
            var m = cell(doc, font, txt, l, top, rgt - l, al);
            if (m.lines > maxLines) maxLines = m.lines;
            made.push(m);
        }
        var h = textBlockHeight(maxLines);
        for (var k = 0; k < made.length; k++) {
            made[k].tf.textPath.height = h + 2;
            if (DEBUG && r === 0) {
                var o = made[k].tf.duplicate().createOutline();
                log.push("  head frame " + made[k].tf.geometricBounds + " / glyphs " + o.geometricBounds + " / just " + made[k].tf.textRange.paragraphAttributes.justification);
                o.remove();
            }
        }
        y = top - h - SPEC.padV;
        if (r === 0) {
            y -= SPEC.ruleHead / 2; hline(doc, 0, W, y, SPEC.ruleHead);
            y -= SPEC.ruleHead + SPEC.ruleHeadGap; hline(doc, 0, W, y, SPEC.ruleHead);
            y -= SPEC.ruleHead / 2;
        }
    }
    hline(doc, 0, W, y - SPEC.ruleOuter / 2, SPEC.ruleOuter);

    // アートボードを表の外形にぴったり合わせる（罫線の太さ込み）
    var b = doc.visibleBounds; // [L, T, R, B]
    var L = 0, R = W, T = SPEC.ruleOuter / 2, B = y - SPEC.ruleOuter;
    doc.artboards[0].artboardRect = [Math.min(L, b[0]), Math.max(T, b[1]), Math.max(R, b[2]), Math.min(B, b[3])];

    var aiFile = File(OUT_DIR + "/" + t.name + ".ai");
    var so = new IllustratorSaveOptions(); so.pdfCompatible = true;
    doc.saveAs(aiFile, so);

    var png = new ExportOptionsPNG24();
    png.horizontalScale = png.verticalScale = 300 / 72 * 100;
    png.artBoardClipping = true; png.antiAliasing = true; png.transparency = false;
    doc.exportFile(File(OUT_DIR + "/" + t.name + ".png"), ExportType.PNG24, png);

    log.push(t.name + ": ok, height " + Math.round(-B * 100) / 100 + "pt");
    doc.close(SaveOptions.DONOTSAVECHANGES);
}

var BASE_SIZE = SPEC.size, BASE_LEADING = SPEC.leading;
for (var i = 0; i < TABLES.length; i++) {
    // 表ごとの文字サイズの例外（size を指定した表だけ。行送りは同じ比率で変える）
    SPEC.size = TABLES[i].size || BASE_SIZE;
    SPEC.leading = BASE_LEADING * SPEC.size / BASE_SIZE;
    try { build(TABLES[i]); } catch (e) { log.push(TABLES[i].name + ": ERROR " + e + " line " + e.line); }
}
var lf = File(OUT_DIR + "/log.txt"); lf.encoding = "UTF-8"; lf.open("w"); lf.write(log.join("\n")); lf.close();
