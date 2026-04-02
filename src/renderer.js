const TOKEN_RE = /\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/g;
const MAX_RENDER_DEPTH = 24;

const FILTERS = {
  safe(value) {
    return value;
  },
  escape(value) {
    return escapeHtml(value);
  },
  e(value) {
    return escapeHtml(value);
  },
  lower(value) {
    return String(value ?? "").toLowerCase();
  },
  upper(value) {
    return String(value ?? "").toUpperCase();
  },
  default(value, fallback = "") {
    return value == null || value === "" ? fallback : value;
  },
  length(value) {
    if (value == null) return 0;
    if (typeof value === "string" || Array.isArray(value)) return value.length;
    if (value && typeof value === "object") return Object.keys(value).length;
    return 0;
  }
};

const CONTEXT_HELPERS = {
  contains(container, value) {
    if (container == null) return false;
    if (typeof container === "string") {
      return container.includes(String(value));
    }
    if (Array.isArray(container)) {
      return container.includes(value);
    }
    if (container instanceof Set) {
      return container.has(value);
    }
    if (typeof container === "object") {
      return Object.prototype.hasOwnProperty.call(container, value);
    }
    return false;
  },
  length(value) {
    if (value == null) return 0;
    if (typeof value === "string" || Array.isArray(value)) return value.length;
    if (value && typeof value === "object") return Object.keys(value).length;
    return 0;
  }
};

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isObject(value) {
  return value !== null && typeof value === "object";
}

function resolveTemplateName(name, templates) {
  if (templates[name]) {
    return name;
  }

  const canonical = name.endsWith(".j2") ? name : `${name}.j2`;
  if (templates[canonical]) {
    return canonical;
  }

  const fallback = name.replace(/\.j2$/, "");
  if (templates[fallback]) {
    return fallback;
  }

  throw new Error(`Template not found: ${name}`);
}

function tokenize(template) {
  const tokens = [];
  let last = 0;
  let match;
  while ((match = TOKEN_RE.exec(template)) !== null) {
    if (match.index > last) {
      tokens.push({ type: "text", value: template.slice(last, match.index) });
    }
    const token = match[0];
    if (token.startsWith("{{")) {
      tokens.push({ type: "variable", value: token.slice(2, -2).trim() });
    } else {
      tokens.push({ type: "tag", value: token.slice(2, -2).trim() });
    }
    last = match.index + token.length;
  }
  if (last < template.length) {
    tokens.push({ type: "text", value: template.slice(last) });
  }
  return tokens;
}

function parseTag(rawTag) {
  const trimmed = rawTag.trim();
  if (!trimmed) {
    return { tag: "", expression: "" };
  }
  const parts = trimmed.split(/\s+/);
  return {
    tag: parts[0],
    expression: trimmed.slice(parts[0].length).trim()
  };
}

function splitTopLevel(value, separator = ",") {
  const out = [];
  let current = "";
  let quote = "";
  let depth = 0;

  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    const isEscaped = value[i - 1] === "\\";

    if (quote) {
      current += char;
      if (!isEscaped && char === quote) {
        quote = "";
      }
      continue;
    }

    if (char === "'" || char === '"') {
      quote = char;
      current += char;
      continue;
    }

    if (char === "[" || char === "{" || char === "(") {
      depth += 1;
      current += char;
      continue;
    }

    if (char === "]" || char === "}" || char === ")") {
      if (depth > 0) {
        depth -= 1;
      }
      current += char;
      continue;
    }

    if (char === separator && depth === 0) {
      out.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  if (current.trim()) {
    out.push(current.trim());
  }
  return out;
}

function evaluateExpression(expression, context) {
  if (!expression) return "";

  const mergedContext = { ...CONTEXT_HELPERS, ...context };
  const tokens = tokenizeTemplateExpression(expression);
  const parser = new ExpressionParser(tokens, mergedContext);

  try {
    return parser.parse();
  } catch (error) {
    console.error(`Failed to evaluate expression: ${expression}`, error.message);
    return "";
  }
}

function evaluateTemplateExpression(rawExpression, context, asVariable = false) {
  const parts = splitTopLevel(rawExpression, "|");
  let expression = (parts.shift() || "").trim();
  if (!expression) {
    return asVariable ? { value: "", safe: false } : "";
  }
  let value = evaluateExpression(expression, context);
  let safe = false;

  for (const rawFilter of parts) {
    const filter = rawFilter.trim();
    const filterMatch = filter.match(/^([a-zA-Z_][a-zA-Z0-9_]*)(?:\(([\s\S]*)\))?\s*(.*)$/);
    if (!filterMatch) {
      continue;
    }

    const name = filterMatch[1];
    if (asVariable && name === "safe") {
      safe = true;
      continue;
    }

    const filterFn = FILTERS[name];
    if (!filterFn) {
      continue;
    }

    const rawArgs = filterMatch[2]
      ? splitTopLevel(filterMatch[2]).map((arg) => evaluateExpression(arg, context))
      : [];
    value = filterFn(value, ...rawArgs);

    const suffix = filterMatch[3].trim();
    if (suffix) {
      value = evaluateExpression(`__pipe ${suffix}`, { ...context, __pipe: value });
    }
  }

  return asVariable ? { value, safe } : value;
}

function tokenizeTemplateExpression(expression) {
  const tokens = [];
  let i = 0;

  const operators = [
    "==",
    "!=",
    ">=",
    "<=",
    "&&",
    "||"
  ];
  const singleCharTokens = new Set(["(", ")", "[", "]", ".", ",", "+", "-", "*", "/", "%", ">", "<", "!", "="]);

  while (i < expression.length) {
    const char = expression[i];
    if (/\s/.test(char)) {
      i += 1;
      continue;
    }

    if (char === "'" || char === "\"") {
      const quote = char;
      let j = i + 1;
      let text = "";
      while (j < expression.length) {
        const current = expression[j];
        if (current === "\\") {
          if (j + 1 < expression.length) {
            const escaped = expression[j + 1];
            text += escaped;
            j += 2;
            continue;
          }
          text += "\\";
          j += 1;
          continue;
        }
        if (current === quote) {
          break;
        }
        text += current;
        j += 1;
      }
      tokens.push({ type: "string", value: text });
      i = j + 1;
      continue;
    }

    if (/[0-9]/.test(char) || (char === "." && /[0-9]/.test(expression[i + 1] || ""))) {
      let j = i;
      while (j < expression.length && /[0-9.]/.test(expression[j])) {
        j += 1;
      }
      tokens.push({ type: "number", value: Number(expression.slice(i, j)) });
      i = j;
      continue;
    }

    if (char === "$" || /[A-Za-z_]/.test(char)) {
      let j = i + 1;
      while (j < expression.length && /[A-Za-z0-9_]/.test(expression[j])) {
        j += 1;
      }
      const word = expression.slice(i, j);
      if (word === "and" || word === "or" || word === "not" || word === "in") {
        tokens.push({ type: "operator", value: word });
      } else {
        tokens.push({ type: "identifier", value: word });
      }
      i = j;
      continue;
    }

    const matchedOperator = operators.find((operator) => expression.startsWith(operator, i));
    if (matchedOperator) {
      tokens.push({ type: "operator", value: matchedOperator });
      i += matchedOperator.length;
      continue;
    }

    if (singleCharTokens.has(char)) {
      tokens.push({ type: char === "." || char === "," || char === "(" || char === ")" || char === "[" || char === "]" ? "punct" : "operator", value: char });
      i += 1;
      continue;
    }

    if (expression.startsWith("in", i) && /\s|$|[)\],]/.test(expression[i + 2] || "")) {
      tokens.push({ type: "operator", value: "in" });
      i += 2;
      continue;
    }

    i += 1;
  }

  tokens.push({ type: "eof", value: "eof" });
  return tokens;
}

class ExpressionParser {
  #tokens;
  #pos;
  #context;

  constructor(tokens, context) {
    this.#tokens = tokens;
    this.#context = new Proxy(context, {
      get: (target, key) => {
        if (key in target) {
          return target[key];
        }
        return undefined;
      }
    });
    this.#pos = 0;
  }

  parse() {
    const value = this.#parseLogicalOr();
    return value;
  }

  #peek() {
    return this.#tokens[this.#pos] || { type: "eof", value: "eof" };
  }

  #next() {
    return this.#tokens[this.#pos++] || { type: "eof", value: "eof" };
  }

  #consume(type, value) {
    const token = this.#peek();
    if (token.type === type && token.value === value) {
      this.#pos += 1;
      return true;
    }
    return false;
  }

  #parseLogicalOr() {
    let left = this.#parseLogicalAnd();
    while (this.#matchOperator("||") || this.#matchOperator("or")) {
      this.#next();
      const right = this.#parseLogicalAnd();
      left = Boolean(left) || Boolean(right);
    }
    return left;
  }

  #parseLogicalAnd() {
    let left = this.#parseComparison();
    while (this.#matchOperator("&&") || this.#matchOperator("and")) {
      this.#next();
      const right = this.#parseComparison();
      left = Boolean(left) && Boolean(right);
    }
    return left;
  }

  #parseComparison() {
    let left = this.#parseAdditive();
    while (true) {
      if (this.#matchOperator("in")) {
        this.#next();
        const right = this.#parseAdditive();
        left = this.#contains(right, left);
        continue;
      }
      if (this.#matchOperator("not") && this.#peekAhead(1)?.type === "operator" && this.#peekAhead(1)?.value === "in") {
        this.#next();
        this.#next();
        const right = this.#parseAdditive();
        left = !this.#contains(right, left);
        continue;
      }
      if (this.#matchOperator("==")) {
        this.#next();
        const right = this.#parseAdditive();
        left = left == right;
        continue;
      }
      if (this.#matchOperator("!=")) {
        this.#next();
        const right = this.#parseAdditive();
        left = left != right;
        continue;
      }
      if (this.#matchOperator(">=")) {
        this.#next();
        const right = this.#parseAdditive();
        left = left >= right;
        continue;
      }
      if (this.#matchOperator("<=")) {
        this.#next();
        const right = this.#parseAdditive();
        left = left <= right;
        continue;
      }
      if (this.#matchOperator(">")) {
        this.#next();
        const right = this.#parseAdditive();
        left = left > right;
        continue;
      }
      if (this.#matchOperator("<")) {
        this.#next();
        const right = this.#parseAdditive();
        left = left < right;
        continue;
      }
      break;
    }
    return left;
  }

  #parseAdditive() {
    let left = this.#parseMultiplicative();
    while (this.#matchOperator("+") || this.#matchOperator("-")) {
      const operator = this.#next().value;
      const right = this.#parseMultiplicative();
      left = operator === "+" ? left + right : left - right;
    }
    return left;
  }

  #parseMultiplicative() {
    let left = this.#parseUnary();
    while (this.#matchOperator("*") || this.#matchOperator("/") || this.#matchOperator("%")) {
      const operator = this.#next().value;
      const right = this.#parseUnary();
      if (operator === "*") {
        left = left * right;
      } else if (operator === "/") {
        left = left / right;
      } else {
        left = left % right;
      }
    }
    return left;
  }

  #parseUnary() {
    if (this.#matchOperator("!")) {
      this.#next();
      return !this.#parseUnary();
    }
    if (this.#matchOperator("not")) {
      this.#next();
      return !this.#parseUnary();
    }
    if (this.#matchOperator("-")) {
      this.#next();
      return -this.#parseUnary();
    }
    return this.#parsePrimary();
  }

  #parsePrimary() {
    const token = this.#next();
    if (!token || token.type === "eof") {
      return "";
    }

    if (token.type === "identifier") {
      if (token.value === "true") {
        return true;
      }
      if (token.value === "false") {
        return false;
      }
      if (token.value === "null") {
        return null;
      }
      if (token.value === "undefined") {
        return undefined;
      }
      let value = this.#context[token.value];
      while (this.#matchPunct(".") || this.#matchPunct("[")) {
        if (this.#consume("punct", ".")) {
          const property = this.#next();
          if (!property || property.type !== "identifier") {
            break;
          }
          value = value?.[property.value];
          continue;
        }

        if (this.#consume("punct", "[")) {
          const index = this.#parseLogicalOr();
          this.#consume("punct", "]");
          value = value?.[index];
        }
      }
      return value;
    }

    if (token.type === "number" || token.type === "string") {
      return token.value;
    }

    if (token.type === "punct" && token.value === "(") {
      const value = this.#parseLogicalOr();
      this.#consume("punct", ")");
      return value;
    }

    if (token.type === "punct" && token.value === "[") {
      const values = [];
      while (!this.#matchPunct("]")) {
        const item = this.#parseLogicalOr();
        values.push(item);
        if (this.#matchPunct(",")) {
          this.#next();
        }
      }
      this.#consume("punct", "]");
      return values;
    }

    if (token.type === "string" && token.value === "") {
      return "";
    }

    return "";
  }

  #contains(container, value) {
    return !!CONTEXT_HELPERS.contains(container, value);
  }

  #matchIdentifier(name) {
    return this.#peek().type === "identifier" && this.#peek().value === name;
  }

  #matchOperator(operator) {
    return this.#peek().type === "operator" && this.#peek().value === operator;
  }

  #matchPunct(punct) {
    return this.#peek().type === "punct" && this.#peek().value === punct;
  }

  #peekAhead(step) {
    return this.#tokens[this.#pos + step];
  }
}

function renderVariable(rawVariable, context) {
  const evaluated = evaluateTemplateExpression(rawVariable, context, true);
  const text = evaluated.value == null ? "" : String(evaluated.value);
  return evaluated.safe ? text : escapeHtml(text);
}

function parseIf(tokens, startIndex, context, templates, depth) {
  const firstTag = parseTag(tokens[startIndex].value);
  let condition = firstTag.expression;
  let index = startIndex + 1;
  const branches = [];
  const elseNode = { type: "else", nodes: null };

  while (index < tokens.length) {
    const body = parseSection(tokens, index, new Set(["elif", "else", "endif"]), context, templates, depth + 1);
    branches.push({ condition, nodes: body.nodes });
    index = body.next;

    const next = tokens[index];
    if (!next || next.type !== "tag") {
      break;
    }

    const nextTag = parseTag(next.value);
    if (nextTag.tag === "elif") {
      condition = nextTag.expression;
      index += 1;
      continue;
    }

    if (nextTag.tag === "else") {
      const elseBody = parseSection(tokens, index + 1, new Set(["endif"]), context, templates, depth + 1);
      elseNode.nodes = elseBody.nodes;
      return { nodes: { type: "if", branches, elseNodes: elseNode.nodes }, next: elseBody.next };
    }

    if (nextTag.tag === "endif") {
      return { nodes: { type: "if", branches, elseNodes: null }, next: index + 1 };
    }

    break;
  }

  return { nodes: { type: "if", branches, elseNodes: elseNode.nodes }, next: index };
}

function parseFor(tokens, startIndex, context, templates, depth) {
  const forTag = parseTag(tokens[startIndex].value);
  const match = forTag.expression.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+in\s+(.+)$/i);
  if (!match) {
    return { node: { type: "text", value: "" }, next: startIndex + 1 };
  }

  const varName = match[1];
  const iterableExpression = match[2];
  const body = parseSection(tokens, startIndex + 1, new Set(["endfor"]), context, templates, depth + 1);
  const next = body.next < tokens.length ? body.next + 1 : body.next;

  return {
    node: {
      type: "for",
      varName,
      iterableExpression,
      nodes: body.nodes
    },
    next
  };
}

function parseSection(tokens, startIndex, stopTags, context, templates, depth) {
  const localDepth = depth || 0;
  if (localDepth > MAX_RENDER_DEPTH) {
    return { nodes: [], next: startIndex };
  }

  const nodes = [];
  for (let i = startIndex; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === "text" || token.type === "variable") {
      nodes.push(token);
      continue;
    }

    const tag = parseTag(token.value);
    if (stopTags && stopTags.has(tag.tag)) {
      return { nodes, next: i };
    }

    if (tag.tag === "include") {
      nodes.push({
        type: "include",
        expression: tag.expression
      });
      continue;
    }

    if (tag.tag === "if") {
      const parsedIf = parseIf(tokens, i, context, templates, localDepth);
      nodes.push(parsedIf.nodes);
      i = parsedIf.next - 1;
      continue;
    }

    if (tag.tag === "for") {
      const parsedFor = parseFor(tokens, i, context, templates, localDepth);
      nodes.push(parsedFor.node);
      i = parsedFor.next - 1;
      continue;
    }
  }

  return { nodes, next: tokens.length };
}

function normalizeIterable(value) {
  if (value == null) return [];
  if (Array.isArray(value)) return value;
  if (value && typeof value[Symbol.iterator] === "function" && typeof value !== "string") {
    return Array.from(value);
  }
  if (isObject(value)) {
    return Object.values(value);
  }
  return [value];
}

function renderSection(nodes, context, templates, depth) {
  if (depth > MAX_RENDER_DEPTH) {
    return "";
  }

  let output = "";
  for (const node of nodes) {
    if (node.type === "text") {
      output += node.value;
      continue;
    }
    if (node.type === "variable") {
      output += renderVariable(node.value, context);
      continue;
    }
    if (node.type === "include") {
      const includeName = evaluateExpression(node.expression, context);
      if (!includeName) {
        continue;
      }
      const resolvedName = resolveTemplateName(String(includeName), templates);
      output += renderTemplate(resolvedName, context, templates, depth + 1);
      continue;
    }
    if (node.type === "if") {
      let rendered = "";
      let matched = false;
      for (const branch of node.branches) {
        if (evaluateTemplateExpression(branch.condition, context)) {
          matched = true;
          rendered = renderSection(branch.nodes, context, templates, depth + 1);
          break;
        }
      }
      if (!matched && node.elseNodes) {
        rendered = renderSection(node.elseNodes, context, templates, depth + 1);
      }
      output += rendered;
      continue;
    }
    if (node.type === "for") {
      const iterable = evaluateExpression(node.iterableExpression, context);
      const items = normalizeIterable(iterable);
      if (!items.length) {
        continue;
      }
      const loopLength = items.length;
      for (let i = 0; i < loopLength; i++) {
        const value = items[i];
        const loopContext = {
          ...context,
          [node.varName]: value,
          loop: {
            index: i + 1,
            index0: i,
            first: i === 0,
            last: i === loopLength - 1,
            length: loopLength,
            revindex: loopLength - i,
            revindex0: loopLength - i - 1
          }
        };
        output += renderSection(node.nodes, loopContext, templates, depth + 1);
      }
      continue;
    }
  }
  return output;
}

function renderTemplate(name, context = {}, templates, depth = 0) {
  if (depth > MAX_RENDER_DEPTH) {
    return "";
  }

  const resolvedName = resolveTemplateName(name, templates);
  const template = templates[resolvedName];
  if (template == null) {
    return "";
  }

  const templateContext = {
    ...context,
    ...(isObject(context) ? context : {}),
    ...CONTEXT_HELPERS
  };

  const tokens = tokenize(template);
  const section = parseSection(tokens, 0, null, templateContext, templates, depth + 1);
  return renderSection(section.nodes, templateContext, templates, depth + 1);
}

export { renderTemplate };
