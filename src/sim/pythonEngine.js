import {
  DEFAULT_WIRING,
  clamp,
  computeAqi
} from "../data/scenario11.js";
import { F, FRAME_STRIDE } from "./frameLayout.js";

const ADC_MAX = 3.3;

function parsePortString(portStr = "") {
  const m = /^([A-Z]+)(?::(.*)|(\d+))?$/.exec(String(portStr).trim());
  if (!m) return { kind: "", index: 0, addr: null };
  return {
    kind: m[1],
    index: m[3] ? Number(m[3]) : 0,
    addr: m[2] || null
  };
}

function stripPythonComment(line) {
  let quote = null;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && quote) {
      escaped = true;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "#") {
      return line.slice(0, i);
    }
  }
  return line;
}

function splitTopLevelCommas(str) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let escaped = false;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && quote) {
      escaped = true;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "(" || ch === "[" || ch === "{") {
      depth++;
    } else if (ch === ")" || ch === "]" || ch === "}") {
      depth = Math.max(0, depth - 1);
    } else if (ch === "," && depth === 0) {
      parts.push(str.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(str.slice(start).trim());
  return parts;
}

function splitTopLevelColon(str) {
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && quote) {
      escaped = true;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "(" || ch === "[" || ch === "{") {
      depth++;
    } else if (ch === ")" || ch === "]" || ch === "}") {
      depth = Math.max(0, depth - 1);
    } else if (ch === ":" && depth === 0) {
      return [str.slice(0, i), str.slice(i + 1)];
    }
  }
  return [str, null];
}

function convertFStringBody(body, quoteChar) {
  let out = "`";
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === "\\" && i + 1 < body.length) {
      out += body[i] + body[i + 1];
      i += 2;
      continue;
    }
    if (ch === "{") {
      if (body[i + 1] === "{") {
        out += "{";
        i += 2;
        continue;
      }
      // Scan balanced { ... }
      let depth = 1;
      let j = i + 1;
      let innerQuote = null;
      let innerEsc = false;
      while (j < body.length && depth > 0) {
        const c = body[j];
        if (innerEsc) {
          innerEsc = false;
        } else if (c === "\\" && innerQuote) {
          innerEsc = true;
        } else if (innerQuote) {
          if (c === innerQuote) innerQuote = null;
        } else if (c === '"' || c === "'") {
          innerQuote = c;
        } else if (c === "{") {
          depth++;
        } else if (c === "}") {
          depth--;
          if (depth === 0) break;
        }
        j++;
      }
      const rawInner = body.slice(i + 1, j);
      const [exprPart, fmtSpec] = splitTopLevelColon(rawInner);
      const jsExpr = transformExpression(exprPart);
      if (fmtSpec) {
        out += `\${__pyFmt(${jsExpr}, ${JSON.stringify(fmtSpec.trim())})}`;
      } else {
        out += `\${String(${jsExpr})}`;
      }
      i = j + 1;
      continue;
    }
    if (ch === "}" && body[i + 1] === "}") {
      out += "}";
      i += 2;
      continue;
    }
    if (ch === "`" || ch === "$") {
      out += `\\${ch}`;
    } else {
      out += ch;
    }
    i++;
  }
  // Suppress unused warning for quoteChar
  void quoteChar;
  out += "`";
  return out;
}

function decodePythonStringEscapes(raw) {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === "\\" && i + 1 < raw.length) {
      const next = raw[++i];
      if (next === "n") out += "\n";
      else if (next === "r") out += "\r";
      else if (next === "t") out += "\t";
      else if (next === "\\") out += "\\";
      else if (next === '"') out += '"';
      else if (next === "'") out += "'";
      else if (next === "0") out += "\0";
      else out += `\\${next}`;
    } else {
      out += raw[i];
    }
  }
  return out;
}

function maskStrings(code) {
  const tokens = [];
  let out = "";
  let i = 0;

  while (i < code.length) {
    const ch = code[i];
    const isF = (ch === "f" || ch === "F") && (code[i + 1] === '"' || code[i + 1] === "'");
    if (isF || ch === '"' || ch === "'") {
      const quoteChar = isF ? code[i + 1] : ch;
      let j = isF ? i + 2 : i + 1;
      let raw = "";
      let esc = false;
      while (j < code.length) {
        const c = code[j];
        if (esc) {
          raw += c;
          esc = false;
          j++;
          continue;
        }
        if (c === "\\") {
          raw += c;
          esc = true;
          j++;
          continue;
        }
        if (c === quoteChar) {
          break;
        }
        raw += c;
        j++;
      }
      const jsLit = isF ? convertFStringBody(raw, quoteChar) : JSON.stringify(decodePythonStringEscapes(raw));
      const id = tokens.length;
      tokens.push(jsLit);
      out += `__STR_${id}__`;
      i = j + 1;
      continue;
    }
    out += ch;
    i++;
  }

  return { masked: out, tokens };
}

function rewriteFloorDiv(expr) {
  let s = expr;
  let guard = 0;
  while (guard++ < 32) {
    const idx = s.indexOf("//");
    if (idx === -1) break;

    // Scan left operand
    let l = idx - 1;
    while (l >= 0 && s[l] === " ") l--;
    let lhsStart = l;
    if (l >= 0 && (s[l] === ")" || s[l] === "]")) {
      const closeCh = s[l];
      const openCh = closeCh === ")" ? "(" : "[";
      let d = 1;
      l--;
      while (l >= 0 && d > 0) {
        if (s[l] === closeCh) d++;
        else if (s[l] === openCh) d--;
        l--;
      }
      while (l >= 0 && /[A-Za-z0-9_.]/.test(s[l])) l--;
      lhsStart = l + 1;
    } else {
      while (l >= 0 && /[A-Za-z0-9_.]/.test(s[l])) l--;
      lhsStart = l + 1;
    }
    // Include unary minus if preceded by start or operator/open paren
    let pre = lhsStart - 1;
    while (pre >= 0 && s[pre] === " ") pre--;
    if (pre >= 0 && (s[pre] === "-" || s[pre] === "+")) {
      let beforeUnary = pre - 1;
      while (beforeUnary >= 0 && s[beforeUnary] === " ") beforeUnary--;
      if (beforeUnary < 0 || /[([,=+\-*/<>!&|:]/.test(s[beforeUnary])) {
        lhsStart = pre;
      }
    }

    // Scan right operand
    let r = idx + 2;
    while (r < s.length && s[r] === " ") r++;
    if (r < s.length && (s[r] === "-" || s[r] === "+")) r++;
    while (r < s.length && s[r] === " ") r++;
    if (r < s.length && (s[r] === "(" || s[r] === "[")) {
      const openCh = s[r];
      const closeCh = openCh === "(" ? ")" : "]";
      let d = 1;
      r++;
      while (r < s.length && d > 0) {
        if (s[r] === openCh) d++;
        else if (s[r] === closeCh) d--;
        r++;
      }
    } else {
      while (r < s.length && /[A-Za-z0-9_.]/.test(s[r])) r++;
      if (r < s.length && s[r] === "(") {
        let d = 1;
        r++;
        while (r < s.length && d > 0) {
          if (s[r] === "(") d++;
          else if (s[r] === ")") d--;
          r++;
        }
      }
    }

    const lhs = s.slice(lhsStart, idx).trim();
    const rhs = s.slice(idx + 2, r).trim();
    if (!lhs || !rhs) break;
    s = `${s.slice(0, lhsStart)}Math.floor((${lhs}) / (${rhs}))${s.slice(r)}`;
  }
  return s;
}

function rewritePythonSlices(expr) {
  // Rewrites identifier/call slicing like greeting[:16] or arr[1:4] into __pySlice(target, start, end)
  let s = expr;
  let guard = 0;
  while (guard++ < 32) {
    let replaced = false;
    for (let i = 0; i < s.length; i++) {
      if (s[i] !== "[") continue;
      // Find matching ]
      let depth = 1;
      let j = i + 1;
      let hasTopColon = false;
      while (j < s.length && depth > 0) {
        if (s[j] === "[") depth++;
        else if (s[j] === "]") {
          depth--;
          if (depth === 0) break;
        } else if (s[j] === ":" && depth === 1) {
          hasTopColon = true;
        }
        j++;
      }
      if (!hasTopColon || depth !== 0) continue;

      // Scan backward for target expression
      let k = i - 1;
      while (k >= 0 && s[k] === " ") k--;
      if (k < 0) continue;

      let targetStart = k;
      if (s[k] === ")" || s[k] === "]") {
        const closeChar = s[k];
        const openChar = closeChar === ")" ? "(" : "[";
        let d = 1;
        k--;
        while (k >= 0 && d > 0) {
          if (s[k] === closeChar) d++;
          else if (s[k] === openChar) d--;
          k--;
        }
        while (k >= 0 && /[A-Za-z0-9_.]/.test(s[k])) k--;
        targetStart = k + 1;
      } else if (/[A-Za-z0-9_.]/.test(s[k])) {
        while (k >= 0 && /[A-Za-z0-9_.]/.test(s[k])) k--;
        targetStart = k + 1;
      } else {
        continue;
      }

      const target = s.slice(targetStart, i).trim();
      const sliceInner = s.slice(i + 1, j);
      const [startRaw, endRaw] = splitTopLevelColon(sliceInner);
      const startJs = startRaw.trim() ? startRaw.trim() : "undefined";
      const endJs = endRaw && endRaw.trim() ? endRaw.trim() : "undefined";
      const replacement = `__pySlice(${target}, ${startJs}, ${endJs})`;
      s = s.slice(0, targetStart) + replacement + s.slice(j + 1);
      replaced = true;
      break;
    }
    if (!replaced) break;
  }
  return s;
}

function transformExpression(rawExpr, userFuncs = new Set()) {
  const { masked, tokens } = maskStrings(rawExpr);
  let js = rewriteFloorDiv(rewritePythonSlices(masked));

  js = js
    .replace(/\bTrue\b/g, "true")
    .replace(/\bFalse\b/g, "false")
    .replace(/\bNone\b/g, "null")
    .replace(/\band\b/g, "&&")
    .replace(/\bor\b/g, "||")
    .replace(/\bnot\b/g, "!")
    .replace(/!=/g, "!==")
    .replace(/==/g, "===");

  // Async await on sleep/cho/wait/__trace and user-defined functions
  js = js.replace(/(?<!await\s)\b(cho|sleep|wait|__trace)\s*\(/g, "await $1(");
  for (const fn of userFuncs) {
    const rx = new RegExp(`(?<!await\\s)(?<!function\\s)\\b${fn}\\s*\\(`, "g");
    js = js.replace(rx, `await ${fn}(`);
  }

  js = js.replace(/__STR_(\d+)__/g, (_, idx) => tokens[Number(idx)]);
  return js.trim();
}

function createLineError(message, lineNo = null) {
  const err = new Error(message);
  if (Number.isInteger(lineNo) && lineNo > 0) {
    err.lineNo = lineNo;
  }
  return err;
}

/**
 * Compiles Scenario #11 Python code into an async JavaScript function body.
 */
export function compileStudentPython(source, { traceLines = false } = {}) {
  const lines = String(source ?? "").replace(/\r\n/g, "\n").split("\n");
  const parsed = [];

  for (let i = 0; i < lines.length; i++) {
    const clean = stripPythonComment(lines[i]);
    if (!clean.trim()) continue;
    const indentMatch = /^(\s*)/.exec(clean);
    const indent = indentMatch[1].replace(/\t/g, "    ").length;
    parsed.push({ lineNo: i + 1, indent, text: clean.trim() });
  }

  const userFuncs = new Set();
  for (const row of parsed) {
    const m = /^def\s+([A-Za-z_]\w*)\s*\(/.exec(row.text);
    if (m) userFuncs.add(m[1]);
  }

  const out = [];
  const indentStack = [0];
  const scopeStack = [new Set()];
  const blockKindStack = ["root"];
  let expectIndent = false;

  const lineHook = (pad, lineNo, { awaitTrace = true } = {}) =>
    traceLines && awaitTrace ? `${pad}await __traceLine(${lineNo});` : `${pad}__setLine(${lineNo});`;

  function closeBlocksTo(targetIndent) {
    while (indentStack.length > 1 && targetIndent < indentStack[indentStack.length - 1]) {
      indentStack.pop();
      const kind = blockKindStack.pop();
      if (kind === "def") {
        scopeStack.pop();
      }
      out.push("  ".repeat(indentStack.length - 1) + "}");
    }
  }

  for (const row of parsed) {
    const isElifOrElse = /^(elif\b|else\b)/.test(row.text);

    if (expectIndent) {
      if (row.indent <= indentStack[indentStack.length - 1]) {
        throw createLineError(
          `Dòng ${row.lineNo}: lỗi thụt lề (IndentationError) — mong đợi câu lệnh thụt lề vào bên trong.`,
          row.lineNo
        );
      }
      indentStack.push(row.indent);
      expectIndent = false;
    } else {
      if (row.indent > indentStack[indentStack.length - 1]) {
        throw createLineError(
          `Dòng ${row.lineNo}: lỗi thụt lề (IndentationError) — thừa khoảng trắng đầu dòng.`,
          row.lineNo
        );
      }
      closeBlocksTo(row.indent);
      if (row.indent !== indentStack[indentStack.length - 1]) {
        throw createLineError(
          `Dòng ${row.lineNo}: lỗi thụt lề (IndentationError) — các dòng cùng khối phải thẳng hàng.`,
          row.lineNo
        );
      }
    }

    const pad = "  ".repeat(indentStack.length - 1);
    const text = row.text;
    const currentScope = scopeStack[scopeStack.length - 1];

    // Explicit friendly check for missing trailing colon on control flow / function headers
    const missingColonKw = /^(if|elif|while|for|def)\b/.exec(text);
    if (missingColonKw && !text.endsWith(":")) {
      throw createLineError(
        `Dòng ${row.lineNo}: em quên dấu hai chấm (:) sau ${missingColonKw[1]}`,
        row.lineNo
      );
    }
    if (/^else\b/.test(text) && !/^else\s*:$/.test(text)) {
      throw createLineError(
        `Dòng ${row.lineNo}: em quên dấu hai chấm (:) sau else`,
        row.lineNo
      );
    }

    if (text === "pass") {
      continue;
    }
    if (text === "break" || text === "continue") {
      out.push(lineHook(pad, row.lineNo));
      out.push(`${pad}${text};`);
      continue;
    }

    // global var1, var2
    const globalMatch = /^global\s+(.+)$/.exec(text);
    if (globalMatch) {
      for (const name of globalMatch[1].split(",")) {
        const trimmed = name.trim();
        if (/^[A-Za-z_]\w*$/.test(trimmed)) currentScope.add(trimmed);
      }
      continue;
    }

    // return ...
    const retMatch = /^return(?:\s+(.*))?$/.exec(text);
    if (retMatch) {
      out.push(lineHook(pad, row.lineNo));
      const expr = retMatch[1] ? transformExpression(retMatch[1], userFuncs) : "";
      out.push(`${pad}return${expr ? ` ${expr}` : ""};`);
      continue;
    }

    // def name(args):
    const defMatch = /^def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*:$/.exec(text);
    if (defMatch) {
      const fnName = defMatch[1];
      const paramsRaw = defMatch[2]
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      const fnScope = new Set();
      for (const p of paramsRaw) {
        const paramName = p.split("=")[0].trim();
        if (paramName) fnScope.add(paramName);
      }
      scopeStack.push(fnScope);
      blockKindStack.push("def");
      expectIndent = true;
      out.push(`${pad}async function ${fnName}(${paramsRaw.join(", ")}) {`);
      continue;
    }

    // while cond:
    const whileMatch = /^while\s+(.+):$/.exec(text);
    if (whileMatch) {
      const cond = transformExpression(whileMatch[1], userFuncs);
      out.push(lineHook(pad, row.lineNo));
      out.push(`${pad}while ((__setLine(${row.lineNo}), ${cond})) {`);
      if (traceLines) out.push(lineHook(`${pad}  `, row.lineNo));
      out.push(`${pad}  if (__isAborted()) return;`);
      out.push(`${pad}  await __waitIfPaused();`);
      out.push(`${pad}  if (++__loopGuard > __maxLoopSteps) throw new Error("Chương trình lặp quá nhiều lần mà chưa nghỉ. Em hãy thêm khối 'chờ (0.5) giây' vào trong vòng lặp nhé!");`);
      out.push(`${pad}  if (__loopGuard % 50 === 0) await __yieldTick();`);
      blockKindStack.push("loop");
      expectIndent = true;
      continue;
    }

    // for var in iterable:
    const forMatch = /^for\s+([A-Za-z_]\w*)\s+in\s+(.+):$/.exec(text);
    if (forMatch) {
      const v = forMatch[1];
      const iter = transformExpression(forMatch[2], userFuncs);
      currentScope.add(v);
      out.push(lineHook(pad, row.lineNo));
      out.push(`${pad}for (const ${v} of ${iter}) {`);
      out.push(lineHook(`${pad}  `, row.lineNo));
      out.push(`${pad}  if (__isAborted()) return;`);
      out.push(`${pad}  await __waitIfPaused();`);
      out.push(`${pad}  if (++__loopGuard > __maxLoopSteps) throw new Error("Chương trình lặp quá nhiều lần mà chưa nghỉ. Em hãy thêm khối 'chờ (0.5) giây' vào trong vòng lặp nhé!");`);
      out.push(`${pad}  if (__loopGuard % 50 === 0) await __yieldTick();`);
      blockKindStack.push("loop");
      expectIndent = true;
      continue;
    }

    // if / elif / else (never emit anything between "}" and "else if" / "else"!)
    const ifMatch = /^if\s+(.+):$/.exec(text);
    if (ifMatch) {
      const cond = transformExpression(ifMatch[1], userFuncs);
      out.push(lineHook(pad, row.lineNo));
      out.push(`${pad}if (${cond}) {`);
      blockKindStack.push("if");
      expectIndent = true;
      continue;
    }

    const elifMatch = /^elif\s+(.+):$/.exec(text);
    if (elifMatch) {
      const cond = transformExpression(elifMatch[1], userFuncs);
      out.push(`${pad}else if ((__setLine(${row.lineNo}), ${cond})) {`);
      if (traceLines) out.push(lineHook(`${pad}  `, row.lineNo));
      blockKindStack.push("if");
      expectIndent = true;
      continue;
    }

    if (/^else\s*:$/.test(text)) {
      if (!isElifOrElse) throw createLineError(`Dòng ${row.lineNo}: lỗi cú pháp ở else`, row.lineNo);
      out.push(`${pad}else {`);
      out.push(lineHook(`${pad}  `, row.lineNo));
      blockKindStack.push("if");
      expectIndent = true;
      continue;
    }

    // Augmented assignment (+=, -=, *=, /=)
    const augMatch = /^([A-Za-z_]\w*)\s*(\+=|-=|\*=|\/=)\s*(.+)$/.exec(text);
    if (augMatch) {
      const [, name, op, rhs] = augMatch;
      out.push(lineHook(pad, row.lineNo));
      out.push(`${pad}${name} ${op} ${transformExpression(rhs, userFuncs)};`);
      continue;
    }

    // Multi/tuple assignment: a, b = expr1, expr2
    const tupleAssignMatch = /^([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)+)\s*=\s*(?!=)(.+)$/.exec(text);
    if (tupleAssignMatch) {
      out.push(lineHook(pad, row.lineNo));
      const lhsNames = tupleAssignMatch[1]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const unseen = lhsNames.filter((n) => !currentScope.has(n));
      if (unseen.length > 0) {
        for (const n of unseen) currentScope.add(n);
        out.push(`${pad}var ${unseen.join(", ")};`);
      }
      const rhsParts = splitTopLevelCommas(tupleAssignMatch[2].trim());
      if (rhsParts.length > 1) {
        const rhsJsList = rhsParts.map((p) => transformExpression(p, userFuncs)).join(", ");
        out.push(`${pad}[${lhsNames.join(", ")}] = [${rhsJsList}];`);
      } else {
        out.push(`${pad}[${lhsNames.join(", ")}] = ${transformExpression(tupleAssignMatch[2], userFuncs)};`);
      }
      continue;
    }

    // Assignment: var = expr
    const assignMatch = /^([A-Za-z_]\w*)\s*=\s*(?!=)(.+)$/.exec(text);
    if (assignMatch) {
      const [, name, rhs] = assignMatch;
      out.push(lineHook(pad, row.lineNo));
      const rhsJs = transformExpression(rhs, userFuncs);
      if (currentScope.has(name)) {
        out.push(`${pad}${name} = ${rhsJs};`);
      } else {
        currentScope.add(name);
        out.push(`${pad}var ${name} = ${rhsJs};`);
      }
      continue;
    }

    // Expression statement (skip double-await on instrumented __trace calls)
    const isBlockTrace = text.startsWith("__trace(");
    out.push(lineHook(pad, row.lineNo, { awaitTrace: !isBlockTrace }));
    out.push(`${pad}${transformExpression(text, userFuncs)};`);
  }

  if (expectIndent) {
    const lastRow = parsed[parsed.length - 1];
    const ln = lastRow?.lineNo ?? 1;
    throw createLineError(
      `Dòng ${ln}: lỗi thụt lề (IndentationError) — khối lệnh bị bỏ trống ở cuối chương trình.`,
      ln
    );
  }

  closeBlocksTo(0);
  return out.join("\n");
}

function __pySlice(val, start, end) {
  if (val == null) return "";
  const len = val.length;
  const s = start == null ? 0 : start < 0 ? Math.max(0, len + start) : start;
  const e = end == null ? len : end < 0 ? Math.max(0, len + end) : end;
  return val.slice(s, e);
}

function __pyFmt(val, spec) {
  const numMatch = /^\.?(\d+)f$/.exec(spec);
  if (numMatch) {
    return Number(val).toFixed(Number(numMatch[1]));
  }
  if (spec === "d") return String(Math.round(Number(val)));
  return String(val);
}

function __pyRange(a, b, c) {
  const start = b === undefined ? 0 : a;
  const stop = b === undefined ? a : b;
  const step = c === undefined ? 1 : c;
  const res = [];
  if (step > 0) {
    for (let i = start; i < stop; i += step) res.push(i);
  } else if (step < 0) {
    for (let i = start; i > stop; i += step) res.push(i);
  }
  return res;
}

/**
 * 100 Hz air-quality physics world + 60 Hz Float32Array frame emitter & Scenario #11 grader.
 */
export class AirMonitorWorld {
  constructor(cfg = {}) {
    this.cfg = cfg;
    this.wiring = { ...DEFAULT_WIRING, ...(cfg.wiring || {}) };
    this.lcdGreeting = cfg.lcdGreeting || "Tram Quan Trac";
    this.envMode = cfg.envMode === "manual" ? "manual" : "auto";
    this.manualScrub = cfg.manualScrub !== false;
    this.draggingKeys = new Set();

    const iv = cfg.initialValues || {};
    this.t = 0;
    this.pm25 = typeof iv.pm25 === "number" ? clamp(iv.pm25, 0, 500) : 38.5;
    this.co2 = typeof iv.co2 === "number" ? clamp(iv.co2, 400, 5000) : 520;
    this.tempC = typeof iv.temp === "number" ? clamp(iv.temp, 0, 50) : 27.8;
    this.humPct = typeof iv.humidity === "number" ? clamp(iv.humidity, 20, 100) : 64.0;
    this.diBits = [0, 0, 0, 0, 0, 0, 0, 0];
    this.doBits = [0, 0, 0, 0, 0, 0, 0, 0];
    this.lcdLines = [
      this.lcdGreeting.slice(0, 16).padEnd(16, " "),
      `PM:${Math.round(this.pm25)} CO2:${Math.round(this.co2)}`.slice(0, 16).padEnd(16, " ")
    ];

    this.overrides = {};
    this.frameAcc = 0;
    this.pendingFrames = [];

    // Objective & KPI tracking
    this.readCounts = { pm25: 0, co2: 0, temp: 0, hum: 0 };
    this.lcdUpdates = 0;
    this.o1 = false;
    this.o2 = false;
    this.o3 = false;
    this.o4 = false;
    this.sawHazard = false;

    this.peakPm25 = this.pm25;
    this.peakCo2 = this.co2;
    this.maxAqi = computeAqi(this.pm25, this.co2).score;
    this.fanOnTime = 0;
    this.totalTicks = 0;
    this.fanOnTicks = 0;
  }

  getPort(slotKey) {
    return parsePortString(this.wiring[slotKey] || DEFAULT_WIRING[slotKey]);
  }

  injectStimuli(data = {}) {
    if (data.envMode === "manual" || data.envMode === "auto") {
      this.envMode = data.envMode;
      if (this.envMode === "auto" && data.clearOverrides !== false) {
        this.overrides = {};
      }
    }
    if (data.draggingKey) {
      if (data.dragging) this.draggingKeys.add(data.draggingKey);
      else this.draggingKeys.delete(data.draggingKey);
    } else if (typeof data.dragging === "boolean" && !data.dragging) {
      this.draggingKeys.clear();
    }
    if (typeof data.manualScrub === "boolean") {
      this.manualScrub = data.manualScrub;
    }
    if (typeof data.pm25 === "number") {
      const v = clamp(data.pm25, 0, 500);
      this.overrides.pm25 = v;
      if (this.envMode === "manual") this.pm25 = v;
    }
    if (typeof data.co2 === "number") {
      const v = clamp(data.co2, 400, 5000);
      this.overrides.co2 = v;
      if (this.envMode === "manual") this.co2 = v;
    }
    if (typeof data.temp === "number") {
      const v = clamp(data.temp, 0, 50);
      this.overrides.temp = v;
      if (this.envMode === "manual") this.tempC = v;
    }
    if (typeof data.humidity === "number") {
      const v = clamp(data.humidity, 20, 100);
      this.overrides.humidity = v;
      if (this.envMode === "manual") this.humPct = v;
    }
    if (data.buttonPress) {
      this.diBits[this.getPort("button").index - 1 || 0] = 1;
      this.buttonPulseTimer = 0.6;
    }
    if (data.clearOverrides) {
      this.overrides = {};
    }
  }

  isFanOn() {
    const p = this.getPort("fan");
    return p.kind === "DO" && Boolean(this.doBits[p.index - 1]);
  }

  isLedOn() {
    const p = this.getPort("led");
    return p.kind === "DO" && Boolean(this.doBits[p.index - 1]);
  }

  isBuzzerOn() {
    const p = this.getPort("buzzer");
    return p.kind === "DO" && Boolean(this.doBits[p.index - 1]);
  }

  setDo(pin1Based, val) {
    if (pin1Based >= 1 && pin1Based <= 8) {
      this.doBits[pin1Based - 1] = val ? 1 : 0;
    }
  }

  getAiVolts() {
    const ai = [0, 0, 0, 0];
    const pmV = clamp((this.pm25 / 500) * ADC_MAX, 0, ADC_MAX);
    const co2V = clamp(((this.co2 - 400) / 4600) * ADC_MAX, 0, ADC_MAX);
    const tempV = clamp((this.tempC / 50) * ADC_MAX, 0, ADC_MAX);

    const pPm = this.getPort("pm25");
    const pCo2 = this.getPort("co2");
    const pTemp = this.getPort("temp");
    if (pPm.kind === "AI" && pPm.index >= 1 && pPm.index <= 4) ai[pPm.index - 1] = pmV;
    if (pCo2.kind === "AI" && pCo2.index >= 1 && pCo2.index <= 4) ai[pCo2.index - 1] = co2V;
    if (pTemp.kind === "AI" && pTemp.index >= 1 && pTemp.index <= 4) ai[pTemp.index - 1] = tempV;
    return ai;
  }

  getMask(bits) {
    return bits.reduce((m, b, i) => (b ? m | (1 << i) : m), 0);
  }

  objectivesMask() {
    let m = 0;
    if (this.o1) m |= 1 << 0;
    if (this.o2) m |= 1 << 1;
    if (this.o3) m |= 1 << 2;
    if (this.o4) m |= 1 << 3;
    return m;
  }

  #ambientTarget(t) {
    if (t < 10) return { pm: 38.5, co2: 520, temp: 27.8, hum: 64, kIn: 0.45 };
    if (t < 18) return { pm: 128, co2: 1120, temp: 29.8, hum: 66, kIn: 0.5 };
    if (t < 30) return { pm: 215, co2: 1850, temp: 33.5, hum: 71, kIn: 0.65 };
    return { pm: 38.5, co2: 520, temp: 27.5, hum: 64, kIn: 0.45 };
  }

  step(dt = 0.01) {
    this.t += dt;
    const fanOn = this.isFanOn();
    const ledOn = this.isLedOn();
    const buzzerOn = this.isBuzzerOn();

    if (this.envMode === "manual") {
      if (this.overrides.pm25 !== undefined) {
        this.pm25 = this.overrides.pm25;
        delete this.overrides.pm25;
      }
      if (this.overrides.co2 !== undefined) {
        this.co2 = this.overrides.co2;
        delete this.overrides.co2;
      }
      if (this.overrides.temp !== undefined) {
        this.tempC = this.overrides.temp;
        delete this.overrides.temp;
      }
      if (this.overrides.humidity !== undefined) {
        this.humPct = this.overrides.humidity;
        delete this.overrides.humidity;
      }
      if (fanOn && this.manualScrub) {
        if (!this.draggingKeys.has("pm25") && this.pm25 > 35) {
          this.pm25 = clamp(this.pm25 + (35 - this.pm25) * 0.16 * dt, 35, 500);
        }
        if (!this.draggingKeys.has("co2") && this.co2 > 480) {
          this.co2 = clamp(this.co2 + (480 - this.co2) * 0.14 * dt, 480, 5000);
        }
        if (!this.draggingKeys.has("temp") && this.tempC > 27.0) {
          this.tempC = clamp(this.tempC + (27.0 - this.tempC) * 0.11 * dt, 27.0, 50);
        }
      }
    } else {
      const tgt = this.#ambientTarget(this.t);

      if (this.overrides.pm25 !== undefined) {
        this.pm25 = this.overrides.pm25;
      } else {
        const scrubPm = fanOn ? Math.max(0, this.pm25 - 35) * (this.t < 30 ? 0.14 : 0.55) : 0;
        const kIn = !fanOn && this.t >= 30 ? 0.2 : tgt.kIn;
        this.pm25 = clamp(this.pm25 + ((tgt.pm - this.pm25) * kIn - scrubPm) * dt, 0, 500);
      }

      if (this.overrides.co2 !== undefined) {
        this.co2 = this.overrides.co2;
      } else {
        const scrubCo2 = fanOn ? Math.max(0, this.co2 - 480) * (this.t < 30 ? 0.12 : 0.55) : 0;
        const kIn = !fanOn && this.t >= 30 ? 0.2 : tgt.kIn;
        this.co2 = clamp(this.co2 + ((tgt.co2 - this.co2) * kIn - scrubCo2) * dt, 400, 5000);
      }

      if (this.overrides.temp !== undefined) {
        this.tempC = this.overrides.temp;
      } else {
        const cool = fanOn ? Math.max(0, this.tempC - 27) * 0.25 : 0;
        this.tempC = clamp(this.tempC + ((tgt.temp - this.tempC) * 0.4 - cool) * dt, 0, 50);
      }

      if (this.overrides.humidity !== undefined) {
        this.humPct = this.overrides.humidity;
      } else {
        this.humPct = clamp(this.humPct + (tgt.hum - this.humPct) * 0.35 * dt, 20, 100);
      }
    }

    if (this.buttonPulseTimer > 0) {
      this.buttonPulseTimer -= dt;
      if (this.buttonPulseTimer <= 0) {
        this.diBits[this.getPort("button").index - 1 || 0] = 0;
      }
    }

    const aqi = computeAqi(this.pm25, this.co2).score;
    this.peakPm25 = Math.max(this.peakPm25, this.pm25);
    this.peakCo2 = Math.max(this.peakCo2, this.co2);
    this.maxAqi = Math.max(this.maxAqi, aqi);
    this.totalTicks++;
    if (fanOn) {
      this.fanOnTicks++;
      this.fanOnTime += dt;
    }

    // Track Scenario #11 4 grading objectives
    if (
      this.lcdUpdates >= 1 &&
      this.readCounts.pm25 >= 1 &&
      this.readCounts.co2 >= 1 &&
      this.readCounts.temp >= 1 &&
      this.readCounts.hum >= 1
    ) {
      this.o1 = true;
    }

    const inWarnBand = (this.pm25 > 100 || this.co2 > 1000) && this.pm25 <= 150 && this.co2 <= 1500;
    if (inWarnBand && fanOn && ledOn && !buzzerOn) {
      this.o2 = true;
      this.sawHazard = true;
    }

    if ((this.pm25 > 150 || this.co2 > 1500) && buzzerOn) {
      this.o3 = true;
      this.sawHazard = true;
    }

    if (this.sawHazard && this.pm25 < 85 && this.co2 < 900 && this.tempC < 30 && !fanOn && !ledOn && !buzzerOn) {
      this.o4 = true;
    }

    // 60 Hz frame sampling
    this.frameAcc += dt;
    const frameInterval = 1 / 60;
    while (this.frameAcc >= frameInterval) {
      this.frameAcc -= frameInterval;
      this.pendingFrames.push(this.captureFrame());
    }
  }

  captureFrame() {
    const aqi = computeAqi(this.pm25, this.co2).score;
    const ai = this.getAiVolts();
    const fanOn = this.isFanOn();
    const ledOn = this.isLedOn();
    const buzzerOn = this.isBuzzerOn();
    const powerW = 0.8 + (fanOn ? 3.6 : 0) + (ledOn ? 0.45 : 0) + (buzzerOn ? 0.35 : 0);

    const frame = new Float32Array(FRAME_STRIDE);
    frame[F.T] = this.t;
    frame[F.PM25] = this.pm25;
    frame[F.CO2] = this.co2;
    frame[F.TEMP_C] = this.tempC;
    frame[F.HUM_PCT] = this.humPct;
    frame[F.AQI] = aqi;
    frame[F.DI_MASK] = this.getMask(this.diBits);
    frame[F.DO_MASK] = this.getMask(this.doBits);
    frame[F.AI1_V] = ai[0];
    frame[F.AI2_V] = ai[1];
    frame[F.AI3_V] = ai[2];
    frame[F.FAN_SPEED] = fanOn ? 1 : 0;
    frame[F.LED_ON] = ledOn ? 1 : 0;
    frame[F.BUZZER_ON] = buzzerOn ? 1 : 0;
    frame[F.FAN_POWER_W] = powerW;
    frame[F.OBJECTIVES_MASK] = this.objectivesMask();
    return frame;
  }

  drainBatch() {
    if (this.pendingFrames.length === 0) return null;
    const count = this.pendingFrames.length;
    const buf = new Float32Array(count * FRAME_STRIDE);
    for (let i = 0; i < count; i++) {
      buf.set(this.pendingFrames[i], i * FRAME_STRIDE);
    }
    this.pendingFrames.length = 0;
    return { buffer: buf.buffer, count };
  }

  buildSummary() {
    const results = [
      { id: "o1", passed: this.o1, detail: { lcdUpdates: this.lcdUpdates, reads: { ...this.readCounts } } },
      { id: "o2", passed: this.o2, detail: { peakPm25: Math.round(this.peakPm25) } },
      { id: "o3", passed: this.o3, detail: { peakCo2: Math.round(this.peakCo2) } },
      { id: "o4", passed: this.o4, detail: { finalPm25: Math.round(this.pm25), finalCo2: Math.round(this.co2) } }
    ];
    const passedCount = results.filter((r) => r.passed).length;
    return {
      passed: passedCount === results.length,
      score: Math.round((passedCount / results.length) * 100),
      results,
      lcdLines: [...this.lcdLines],
      kpis: {
        durationS: Math.round(this.t * 10) / 10,
        peakPm25: Math.round(this.peakPm25 * 10) / 10,
        peakCo2: Math.round(this.peakCo2),
        maxAqi: this.maxAqi,
        fanDutyPct: this.totalTicks > 0 ? Math.round((this.fanOnTicks / this.totalTicks) * 100) : 0,
        lcdUpdates: this.lcdUpdates
      }
    };
  }
}

export function formatFriendlyPythonError(err, fallbackLineNo = null) {
  const raw = String(err?.message ?? err ?? "").trim();
  const explicitLine = Number.isInteger(err?.lineNo) && err.lineNo > 0
    ? err.lineNo
    : Number.isInteger(fallbackLineNo) && fallbackLineNo > 0
      ? fallbackLineNo
      : null;

  let msg = "";
  if (!raw) {
    msg = "Chương trình gặp sự cố nhỏ khi chạy. Em hãy kiểm tra lại các khối lệnh nhé.";
  } else if (/^Dòng\s+\d+:/.test(raw)) {
    return raw;
  } else if (raw.includes("Chương trình lặp quá") || raw.includes("Em hãy")) {
    msg = raw;
  } else if (raw.includes("IndentationError")) {
    msg = "Cách thụt đầu dòng trong mã Python chưa đều hoặc có khối điều kiện bị bỏ trống. Em kiểm tra lại nhé!";
  } else {
    const notDef = /^([A-Za-z_]\w*) is not defined$/.exec(raw);
    if (notDef) {
      msg = `chưa có tên '${notDef[1]}' trong chương trình. Nếu dùng biến hoặc cảm biến, em nhớ khai báo ở dòng trên nhé.`;
    } else if (/Unexpected token|Unexpected end|Unexpected identifier|missing \)/.test(raw)) {
      msg = "có câu lệnh bị viết thiếu dấu ngoặc, dấu hai chấm (:) hoặc chưa đủ biểu thức.";
    } else if (/Cannot read properties/.test(raw)) {
      msg = "một khối lệnh đang thiếu dữ liệu đầu vào. Em hãy kiểm tra lại các tham số nhé.";
    } else {
      msg = raw;
    }
  }

  if (explicitLine != null) {
    return `Dòng ${explicitLine}: ${msg}`;
  }
  return msg;
}

/**
 * Executes compiled student Python code inside AirMonitorWorld and streams 60 Hz Float32Array batches.
 */
export async function runStudentProgram({
  source,
  cfg = {},
  traceLines = false,
  onFrames = () => {},
  onSerial = () => {},
  onEvent = () => {},
  onLine = () => {},
  onTrace = () => {},
  onDone = () => {},
  onError = () => {},
  getSpeed = () => 1,
  isAborted = () => false,
  isPaused = () => false,
  maxLoopSteps = 40000,
  worldRef = null
}) {
  const world = new AirMonitorWorld(cfg);
  if (typeof worldRef === "function") worldRef(world);

  let curLine = 1;
  let curBlockId = null;

  let jsBody;
  try {
    jsBody = compileStudentPython(source, { traceLines });
  } catch (err) {
    const errLine = Number.isInteger(err?.lineNo) ? err.lineNo : null;
    onError(formatFriendlyPythonError(err, errLine), { lineNo: errLine, blockId: null });
    return null;
  }

  function flushFrames() {
    const batch = world.drainBatch();
    if (batch) {
      onFrames(batch.buffer, batch.count, [...world.lcdLines]);
    }
  }

  async function waitIfPaused() {
    while (isPaused() && !isAborted()) {
      await new Promise((r) => setTimeout(r, 40));
    }
  }

  // Track device state transitions & rapid Fan chatter for Console + grading observation
  const prevState = {
    fan: world.isFanOn(),
    led: world.isLedOn(),
    buzzer: world.isBuzzerOn(),
    lcdPatternKey: "",
    lcdPage: -1
  };
  const fanToggleTimes = [];
  let lastChatterWarnT = -999;

  function emitDeviceChanges() {
    const fanOn = world.isFanOn();
    if (fanOn !== prevState.fan) {
      prevState.fan = fanOn;
      onEvent({
        t: world.t,
        kind: "device",
        device: "fan",
        on: fanOn,
        text: `Quạt ${fanOn ? "BẬT" : "TẮT"} (PM2.5 = ${world.pm25.toFixed(1)}, CO₂ = ${Math.round(world.co2)})`
      });
      fanToggleTimes.push(world.t);
      while (fanToggleTimes.length > 0 && world.t - fanToggleTimes[0] > 10) {
        fanToggleTimes.shift();
      }
      if (fanToggleTimes.length >= 6 && world.t - lastChatterWarnT >= 10) {
        lastChatterWarnT = world.t;
        onEvent({
          t: world.t,
          kind: "warn",
          device: "fan",
          text: `Quạt bật/tắt ${fanToggleTimes.length} lần trong 10 giây — em nên tạo khoảng đệm ngưỡng để tránh bật/tắt liên tục.`
        });
      }
    }

    const ledOn = world.isLedOn();
    if (ledOn !== prevState.led) {
      prevState.led = ledOn;
      onEvent({
        t: world.t,
        kind: "device",
        device: "led",
        on: ledOn,
        text: `Đèn cảnh báo ${ledOn ? "BẬT" : "TẮT"} (PM2.5 = ${world.pm25.toFixed(1)}, CO₂ = ${Math.round(world.co2)})`
      });
    }

    const buzzerOn = world.isBuzzerOn();
    if (buzzerOn !== prevState.buzzer) {
      prevState.buzzer = buzzerOn;
      onEvent({
        t: world.t,
        kind: "device",
        device: "buzzer",
        on: buzzerOn,
        text: `Còi báo động ${buzzerOn ? "BẬT" : "TẮT"} (PM2.5 = ${world.pm25.toFixed(1)}, CO₂ = ${Math.round(world.co2)})`
      });
    }
  }

  async function advanceSeconds(sec) {
    const totalSteps = Math.max(1, Math.round(Math.max(0, sec) / 0.01));
    let wallAccMs = 0;

    for (let s = 0; s < totalSteps; s++) {
      if (isAborted()) return;
      await waitIfPaused();
      if (isAborted()) return;
      world.step(0.01);

      if (world.pendingFrames.length >= 6) {
        flushFrames();
      }

      const spd = Number(getSpeed());
      if (spd > 0) {
        wallAccMs += 10 / spd;
        if (wallAccMs >= 16) {
          const wait = Math.min(80, wallAccMs);
          wallAccMs = 0;
          await new Promise((r) => setTimeout(r, wait));
        }
      }
    }
    flushFrames();
  }

  const api = {
    __setLine: (lineNo) => {
      curLine = Number(lineNo) || curLine;
    },
    __traceLine: async (lineNo) => {
      curLine = Number(lineNo) || curLine;
      if (isAborted()) return;
      onLine(curLine, world.t);
      await waitIfPaused();
    },
    __trace: async (blockId) => {
      curBlockId = blockId ? String(blockId) : null;
      if (isAborted()) return;
      onTrace(String(blockId ?? ""), world.t);
      await waitIfPaused();
    },
    get_config: (key, fallback = "") => (key in cfg && cfg[key] !== undefined ? cfg[key] : fallback),
    get_time: () => world.t,
    doc_pm25: () => {
      world.readCounts.pm25++;
      return Math.round(world.pm25 * 10) / 10;
    },
    get_pm25: () => api.doc_pm25(),
    doc_co2: () => {
      world.readCounts.co2++;
      return Math.round(world.co2);
    },
    get_co2: () => api.doc_co2(),
    nhiet_do: () => {
      world.readCounts.temp++;
      return Math.round(world.tempC * 10) / 10;
    },
    get_temp: () => api.nhiet_do(),
    do_am: () => {
      world.readCounts.hum++;
      return Math.round(world.humPct * 10) / 10;
    },
    get_humidity: () => api.do_am(),
    doc_di: (pin = 1) => world.diBits[Math.max(0, Math.min(7, Number(pin) - 1))] ?? 0,
    read_di: (pin = 1) => api.doc_di(pin),
    doc_ai: (pin = 1) => {
      const idx = Math.max(0, Math.min(3, Number(pin) - 1));
      return Math.round(world.getAiVolts()[idx] * 100) / 100;
    },
    read_ai: (pin = 1) => api.doc_ai(pin),
    bat_do: (pin, val) => {
      world.setDo(Number(pin), Boolean(val));
      emitDeviceChanges();
    },
    write_do: (pin, val) => api.bat_do(pin, val),
    quat: (on) => {
      const p = world.getPort("fan");
      world.setDo(p.index || 1, Boolean(on));
      emitDeviceChanges();
    },
    set_fan: (on) => api.quat(on),
    den_canh_bao: (on) => {
      const p = world.getPort("led");
      world.setDo(p.index || 2, Boolean(on));
      emitDeviceChanges();
    },
    set_alert_led: (on) => api.den_canh_bao(on),
    coi: (on) => {
      const p = world.getPort("buzzer");
      world.setDo(p.index || 3, Boolean(on));
      emitDeviceChanges();
    },
    set_buzzer: (on) => api.coi(on),
    man_hinh: (d1 = "", d2 = "") => {
      world.lcdUpdates++;
      const raw1 = String(d1).slice(0, 16);
      const raw2 = String(d2).slice(0, 16);
      world.lcdLines = [raw1.padEnd(16, " "), raw2.padEnd(16, " ")];
      // Log first LCD update & meaningful text/mode changes (avoid spamming numeric tick noise)
      const patternKey = `${raw1.trim()}|${raw2.trim().replace(/\d+/g, "#")}`;
      if (patternKey !== prevState.lcdPatternKey) {
        prevState.lcdPatternKey = patternKey;
        onEvent({
          t: world.t,
          kind: "device",
          device: "lcd",
          text: `LCD: "${raw1.trim()}" | "${raw2.trim()}"`
        });
      }
    },
    lcd_print: (d1, d2) => api.man_hinh(d1, d2),
    tinh_aqi: (pm = world.pm25, co2 = world.co2) => computeAqi(Number(pm), Number(co2)),
    calc_aqi: (pm, co2) => api.tinh_aqi(pm, co2),
    cho: (sec = 0.5) => advanceSeconds(Number(sec)),
    sleep: (sec = 0.5) => advanceSeconds(Number(sec)),
    wait: (sec = 0.5) => advanceSeconds(Number(sec)),
    print: (...args) => {
      onSerial(world.t, args.map((a) => (typeof a === "object" ? JSON.stringify(a) : String(a))).join(" "));
    },
    int: (v) => Math.trunc(Number(v) || 0),
    float: (v) => Number(v) || 0,
    bool: (v) => Boolean(v),
    round: (v, d = 0) => {
      const f = 10 ** Number(d);
      return Math.round(Number(v) * f) / f;
    },
    abs: Math.abs,
    min: Math.min,
    max: Math.max,
    len: (v) => (v == null ? 0 : v.length ?? Object.keys(v).length),
    str: (v) => String(v),
    range: __pyRange
  };

  const paramNames = [
    ...Object.keys(api),
    "__pySlice",
    "__pyFmt",
    "__isAborted",
    "__waitIfPaused",
    "__maxLoopSteps",
    "__yieldTick"
  ];
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

  let fn;
  try {
    fn = new AsyncFunction(
      ...paramNames,
      `"use strict";\nlet __loopGuard = 0;\n${jsBody}`
    );
  } catch (err) {
    onError(formatFriendlyPythonError(err, curLine), { lineNo: curLine, blockId: curBlockId });
    return null;
  }

  try {
    await fn(
      ...Object.values(api),
      __pySlice,
      __pyFmt,
      isAborted,
      waitIfPaused,
      Math.max(100, Number(maxLoopSteps) || 40000),
      () => advanceSeconds(0.05)
    );
    if (world.totalTicks === 0 && !isAborted()) {
      world.step(0.01);
      world.step(0.01);
    }
    flushFrames();
    const summary = world.buildSummary();
    onDone(summary);
    return summary;
  } catch (err) {
    onError(formatFriendlyPythonError(err, curLine), { lineNo: curLine, blockId: curBlockId });
    return null;
  }
}
